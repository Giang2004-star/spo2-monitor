#!/usr/bin/env python3
"""
SpO2 Monitor – app máy tính (Python)
=======================================
Vẽ sóng PPG + BPM/SpO2 theo thời gian thực và ghi CSV, nhận dữ liệu qua:
  * cổng USB (Serial)            : python spo2_monitor.py            (tự tìm cổng)
                                   python spo2_monitor.py --port COM5
  * WiFi (WebSocket của ESP32)   : python spo2_monitor.py --ws ws://192.168.4.1:81/

File CSV lưu trong desktop_app/data/ :
  spo2_<thời gian>_measure.csv : mỗi giây 1 dòng (bpm, spo2, R, ...) -> dùng cho bài hồi quy SpO2 = a + b·R
  spo2_<thời gian>_raw.csv     : sóng thô 100 mẫu/s (chỉ khi --raw, chỉ có qua Serial)
"""
import argparse
import collections
import csv
import json
import os
import sys
import threading
import time
from datetime import datetime

import matplotlib.pyplot as plt
from matplotlib.animation import FuncAnimation

WAVE_N = 600          # 6 s ở 100 Hz
TREND_N = 300         # 5 phút
FLAG_TEXT = {1: "NHỊP MẠCH CHẬM", 2: "NHỊP MẠCH NHANH", 4: "SpO2 THẤP", 8: "LỖI CẢM BIẾN", 16: "PIN YẾU"}

wave = collections.deque([0.0] * WAVE_N, maxlen=WAVE_N)
trend_bpm = collections.deque(maxlen=TREND_N)
trend_spo2 = collections.deque(maxlen=TREND_N)
latest = {}
status = {"text": "Đang kết nối…", "ok": False}
lock = threading.Lock()
stop = threading.Event()


# ---------------------------------------------------------------- ghi file
class Logger:
    def __init__(self, raw: bool):
        os.makedirs(os.path.join(os.path.dirname(os.path.abspath(__file__)), "data"), exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", f"spo2_{stamp}")
        self.mf = open(base + "_measure.csv", "w", newline="", encoding="utf-8")
        self.mw = csv.writer(self.mf)
        self.mw.writerow(["time", "bpm", "spo2", "finger", "R", "vbat", "bat_percent", "alarm_flags"])
        self.rf = self.rw = None
        if raw:
            self.rf = open(base + "_raw.csv", "w", newline="", encoding="utf-8")
            self.rw = csv.writer(self.rf)
            self.rw.writerow(["t_s", "wave", "ir", "red"])
        self.t0 = time.time()
        print("Ghi dữ liệu vào:", base + "_*.csv")

    def measure(self, m):
        self.mw.writerow([datetime.now().isoformat(timespec="seconds"), m.get("bpm"), m.get("spo2"),
                          m.get("finger"), m.get("R"), m.get("vbat"), m.get("batp"), m.get("alarm")])
        self.mf.flush()

    def raw(self, w, ir, red):
        if self.rw:
            self.rw.writerow([f"{time.time() - self.t0:.3f}", w, ir, red])

    def close(self):
        self.mf.close()
        if self.rf:
            self.rf.close()


def on_measure(m, log):
    with lock:
        latest.clear()
        latest.update(m)
        trend_bpm.append(m["bpm"] if m.get("bpm", 0) > 0 else float("nan"))
        trend_spo2.append(m["spo2"] if m.get("spo2", 0) > 0 else float("nan"))
    log.measure(m)


# ---------------------------------------------------------------- nguồn Serial
def find_port():
    from serial.tools import list_ports
    ports = list(list_ports.comports())
    for p in ports:
        d = f"{p.description} {p.manufacturer}".upper()
        if any(k in d for k in ("CP210", "CH340", "CH910", "USB SERIAL", "UART", "SILICON LABS")):
            return p.device
    return ports[0].device if ports else None


def serial_reader(port, baud, log):
    import serial
    while not stop.is_set():
        try:
            with serial.Serial(port, baud, timeout=1) as ser:
                status.update(text=f"Serial {port}", ok=True)
                while not stop.is_set():
                    line = ser.readline().decode("utf-8", "ignore").strip()
                    if not line:
                        continue
                    if line.startswith("#"):
                        print(line)                      # log của ESP32
                    elif line.startswith("W,"):
                        p = line.split(",")
                        if len(p) >= 4:
                            with lock:
                                wave.append(float(p[1]))
                            log.raw(p[1], p[2], p[3])
                    elif line.startswith("M,"):
                        p = line.split(",")
                        if len(p) >= 8:
                            on_measure({"bpm": int(p[1]), "spo2": int(p[2]), "finger": int(p[3]), "R": float(p[4]),
                                        "vbat": float(p[5]), "batp": int(p[6]), "alarm": int(p[7])}, log)
        except Exception as e:  # cổng bị rút / đang bị chiếm
            status.update(text=f"Lỗi Serial: {e}", ok=False)
            time.sleep(2)


# ---------------------------------------------------------------- nguồn WebSocket
def ws_reader(url, log):
    try:
        import websocket  # pip install websocket-client
    except ImportError:
        status.update(text="Thiếu thư viện: pip install websocket-client", ok=False)
        return
    while not stop.is_set():
        try:
            ws = websocket.create_connection(url, timeout=5)
            status.update(text=f"WiFi {url}", ok=True)
            ws.send(json.dumps({"cmd": "get"}))
            while not stop.is_set():
                m = json.loads(ws.recv())
                if m.get("t") == "w":
                    with lock:
                        wave.extend(float(v) for v in m["v"])
                elif m.get("t") == "m":
                    on_measure(m, log)
        except Exception as e:
            status.update(text=f"Mất kết nối WiFi ({e}) – thử lại…", ok=False)
            time.sleep(2)


# ---------------------------------------------------------------- giao diện
def main():
    ap = argparse.ArgumentParser(description="SpO2 Monitor – vẽ PPG/BPM/SpO2 và ghi CSV")
    ap.add_argument("--port", help="cổng Serial, vd COM5 hoặc /dev/ttyUSB0 (mặc định tự tìm)")
    ap.add_argument("--baud", type=int, default=115200)
    ap.add_argument("--ws", help="địa chỉ WebSocket, vd ws://192.168.4.1:81/")
    ap.add_argument("--raw", action="store_true", help="ghi thêm sóng thô 100 Hz (Serial)")
    args = ap.parse_args()

    log = Logger(args.raw)
    if args.ws:
        th = threading.Thread(target=ws_reader, args=(args.ws, log), daemon=True)
    else:
        port = args.port or find_port()
        if not port:
            sys.exit("Không thấy cổng COM nào. Cắm ESP32 hoặc dùng --ws ws://<ip>:81/")
        print("Dùng cổng", port, "(nhớ đóng Serial Monitor của Arduino IDE / PlatformIO)")
        th = threading.Thread(target=serial_reader, args=(port, args.baud, log), daemon=True)
    th.start()

    plt.style.use("dark_background")
    fig = plt.figure("SpO2 Monitor", figsize=(11, 7))
    gs = fig.add_gridspec(3, 2, height_ratios=[0.8, 2.2, 1.6])
    ax_txt = fig.add_subplot(gs[0, :]); ax_txt.axis("off")
    ax_w = fig.add_subplot(gs[1, :])
    ax_t = fig.add_subplot(gs[2, :])
    ax_t2 = ax_t.twinx()

    t_bpm = ax_txt.text(0.02, 0.5, "--", fontsize=34, color="#ff5a7a", va="center", fontweight="bold")
    t_spo2 = ax_txt.text(0.32, 0.5, "--", fontsize=34, color="#36c5f0", va="center", fontweight="bold")
    t_info = ax_txt.text(0.60, 0.5, "", fontsize=12, va="center")

    (l_wave,) = ax_w.plot(range(WAVE_N), list(wave), color="#3ee08f", lw=1.6)
    ax_w.set_title("Sóng PPG (hồng ngoại, đã lọc)", loc="left", fontsize=11)
    ax_w.set_xlim(0, WAVE_N - 1)
    ax_w.set_xticks([])
    (l_bpm,) = ax_t.plot([], [], color="#ff5a7a", lw=1.8, label="PR")
    (l_spo2,) = ax_t2.plot([], [], color="#36c5f0", lw=1.8, label="SpO2")
    ax_t.set_xlim(0, TREND_N - 1)
    ax_t.set_ylim(40, 160)
    ax_t2.set_ylim(80, 101)
    ax_t.set_ylabel("PR (BPM)", color="#ff5a7a")
    ax_t2.set_ylabel("SpO2 %", color="#36c5f0")
    ax_t.set_title("Xu hướng 5 phút", loc="left", fontsize=11)
    ax_t.set_xticks([])
    fig.tight_layout()

    def update(_):
        with lock:
            w = list(wave)
            b = list(trend_bpm)
            s = list(trend_spo2)
            m = dict(latest)
        l_wave.set_ydata(w)
        lo, hi = min(w), max(w)
        if hi - lo < 40:
            mid = (hi + lo) / 2
            lo, hi = mid - 20, mid + 20
        pad = (hi - lo) * 0.1
        ax_w.set_ylim(lo - pad, hi + pad)
        x0 = TREND_N - len(b)
        l_bpm.set_data(range(x0, TREND_N), b)
        l_spo2.set_data(range(x0, TREND_N), s)

        bpm, spo2 = m.get("bpm", 0), m.get("spo2", 0)
        t_bpm.set_text(f"PR {bpm if bpm > 0 else '--'} BPM")
        t_spo2.set_text(f"SpO2 {spo2 if spo2 > 0 else '--'} %")
        flags = m.get("alarm", 0) or 0
        alarm = " · ".join(v for k, v in FLAG_TEXT.items() if flags & k)
        finger = "có ngón tay" if m.get("finger") else "chưa đặt ngón tay"
        info = f"{status['text']}\n{finger} · R = {m.get('R', 0):.3f} · nguồn {m.get('vbat', 0):.2f} V"
        if alarm:
            info += f"\n⚠ {alarm}"
        t_info.set_text(info)
        t_info.set_color("#ff4d4f" if alarm else ("#e6edf7" if status["ok"] else "#f5b041"))
        return l_wave, l_bpm, l_spo2, t_bpm, t_spo2, t_info

    anim = FuncAnimation(fig, update, interval=50, cache_frame_data=False)  # noqa: F841
    try:
        plt.show()
    finally:
        stop.set()
        log.close()


if __name__ == "__main__":
    main()
