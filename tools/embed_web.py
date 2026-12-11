#!/usr/bin/env python3
"""
Gộp web/index.html + style.css + app.js (+ logo nếu có) thành 1 trang duy nhất
và ghi vào firmware/spo2_monitor/web_page.h để ESP32 tự phục vụ giao diện web.

Chạy lại script này MỖI KHI sửa file trong thư mục web/, rồi nạp lại firmware.
    python tools/embed_web.py
"""
import base64
import gzip
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
OUT = os.path.join(ROOT, "firmware", "spo2_monitor", "web_page.h")
MAX_LOGO_KB = 40   # logo lớn hơn sẽ không nhúng (tốn flash)


def read(name):
    with open(os.path.join(WEB, name), encoding="utf-8") as f:
        return f.read()


def main():
    html = read("index.html")
    css = read("style.css")
    js = read("app.js")

    html = html.replace('<link rel="stylesheet" href="style.css">', "<style>\n" + css + "\n</style>")
    html = html.replace('<script src="app.js"></script>', "<script>\n" + js + "\n</script>")

    logo = os.path.join(WEB, "assets", "logo-utc.png")
    if os.path.exists(logo) and os.path.getsize(logo) <= MAX_LOGO_KB * 1024:
        b64 = base64.b64encode(open(logo, "rb").read()).decode()
        html = html.replace('src="assets/logo-utc.png"', f'src="data:image/png;base64,{b64}"')
        print(f"Đã nhúng logo ({os.path.getsize(logo) // 1024} KB)")
    elif os.path.exists(logo):
        print(f"Logo > {MAX_LOGO_KB} KB nên không nhúng vào ESP32 (vẫn hiện khi chạy qua server Node.js)")

    # bỏ bớt khoảng trắng đầu dòng cho nhẹ
    html = re.sub(r"\n[ \t]+", "\n", html)

    data = gzip.compress(html.encode("utf-8"), compresslevel=9, mtime=0)   # nén gzip -> nhẹ flash ~4 lần
    lines = []
    for i in range(0, len(data), 20):
        lines.append("  " + ",".join(f"0x{b:02X}" for b in data[i:i + 20]) + ",")
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("#pragma once\n")
        f.write("// FILE TỰ ĐỘNG TẠO bởi tools/embed_web.py – KHÔNG sửa tay, hãy sửa trong thư mục web/\n")
        f.write("// Trang web đã nén gzip; ESP32 gửi kèm header Content-Encoding: gzip\n")
        f.write("#include <Arduino.h>\n\n")
        f.write(f"static const size_t WEB_PAGE_GZ_LEN = {len(data)};\n")
        f.write("static const uint8_t WEB_PAGE_GZ[] PROGMEM = {\n")
        f.write("\n".join(lines))
        f.write("\n};\n")
    print(f"Đã ghi {os.path.relpath(OUT, ROOT)}  (web {len(html.encode('utf-8')) / 1024:.1f} KB -> gzip {len(data) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
