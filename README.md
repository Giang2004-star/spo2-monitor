# SpO2 Monitor – Thiết bị giám sát SpO₂ và nhịp mạch qua WiFi

Bài tập lớn môn **Điện tử y sinh** – Nhóm 8, Trường Đại học Giao thông Vận tải.

Thiết bị đo **độ bão hòa oxy trong máu (SpO₂)** và **nhịp mạch (PR)** bằng cảm biến quang MAX30102 đặt ở đầu ngón tay. ESP32 xử lý tín hiệu, hiển thị trên màn TFT 2.4", cảnh báo bằng còi + LED và gửi dữ liệu qua WiFi tới giao diện web trên máy tính / điện thoại trong cùng mạng.

<p align="center">
  <img src="docs/tft_screen.png" width="300" alt="Màn hình thiết bị khi đang đo">
  &nbsp;
  <img src="enclosure/print_package/preview_final.png" width="480" alt="Vỏ hộp in 3D">
</p>

## Tính năng

- Đo **PR** và **SpO₂**, hiển thị số đo, dạng sóng PPG, trạng thái pin và WiFi trên màn TFT 2.4" (240×320).
- **Cảnh báo** bằng còi + LED khi PR ngoài 50–120 BPM hoặc SpO₂ < 92 % liên tục quá 3 s (ngưỡng chỉnh được trên web), và khi pin yếu (< 6,4 V).
- **Giao diện web 4 tab**, dùng được trên máy tính và điện thoại:
  - *Giám sát* – số đo, sóng PPG thời gian thực, xu hướng 5 phút, chỉnh ngưỡng;
  - *Hiệu chuẩn SpO₂* – nhập số đo của máy SpO₂ thương mại, tính **hồi quy tuyến tính SpO₂ = A + B·R** (kèm R², RMSE) rồi gửi hệ số xuống thiết bị;
  - *Đánh giá sai số* – sau khi hiệu chuẩn, đo so sánh với máy tham chiếu; tự tính sai số TB, SD, MAE, RMSE, kết luận Đạt / Chưa đạt và vẽ biểu đồ **Bland–Altman**;
  - *Phiếu kết quả* – lập phiếu theo mẫu phiếu khám bệnh, in hoặc lưu PDF.
- **Không cần SQL**: dữ liệu lưu dạng file JSON trên laptop (khi chạy server) hoặc ngay trong bộ nhớ flash của ESP32 (LittleFS), nên điện thoại và máy tính thấy cùng dữ liệu.
- **Server Node.js** trên laptop: nhiều người xem cùng lúc, ghi log CSV; ESP32 **tự tìm IP laptop** qua UDP.
- **WiFi dự phòng**: khi không có WiFi nhà, ESP32 tự phát mạng riêng `SPO2MON-xxxx` để điện thoại kết nối trực tiếp.
- **App Python** đọc dữ liệu qua cáp USB.
- **Vỏ hộp in 3D có tham số** (OpenSCAD / CadQuery), có cửa sổ màn hình và hốc đặt ngón tay.

## Phần cứng

| Khối | Linh kiện |
|---|---|
| Vi điều khiển | ESP32 DevKit V1 (ESP32-WROOM-32) |
| Cảm biến | Module MAX30102 (I2C 0x57) |
| Hiển thị | Shield TFT 2.4" chân kiểu Arduino UNO, bus song song 8 bit, chip ILI9341 hoặc HX8347G |
| Nguồn | Pin 2×18650 (7,4 V) → cầu chì T1A → công tắc → 1N5819 → LM2596S (5,4 V) → 1N5819 → +5 V |
| Đo pin | Cầu chia 100 kΩ / 33 kΩ vào GPIO34 |
| Cảnh báo | Còi active qua S8050 (GPIO25), LED đỏ (GPIO33) |

Sơ đồ chân chi tiết: [`docs/PINOUT.md`](docs/PINOUT.md) · Ghi chú phần cứng: [`docs/HARDWARE_NOTES.md`](docs/HARDWARE_NOTES.md)

<p align="center">
  <img src="docs/schematic.png" width="49%" alt="Sơ đồ nguyên lý">
  <img src="docs/pcb_layout.png" width="44%" alt="Mạch in PCB">
</p>

## Cấu trúc thư mục

```
├── firmware/
│   ├── platformio.ini          cấu hình PlatformIO (VS Code)
│   └── spo2_monitor/           sketch Arduino – mở spo2_monitor.ino
│       ├── config.h            ★ cấu hình: server, LCD, ngưỡng, pin, hệ số SpO2
│       ├── secrets.example.h   ★ mẫu WiFi – copy thành secrets.h rồi điền
│       ├── pins.h              sơ đồ chân theo schematic
│       ├── ppg_sensor.*        đọc MAX30102, lọc, tính PR, R, SpO2
│       ├── display_ui.*        giao diện màn TFT (LovyanGFX)
│       ├── alarm.*  battery.*  cảnh báo, đo pin
│       ├── net.*               WiFi, web server, WebSocket, nối server laptop
│       └── web_page.h          trang web nhúng (sinh tự động từ web/)
├── web/                        giao diện web (HTML / CSS / JS)
├── server/                     server Node.js + chương trình giả lập ESP32
├── desktop_app/                app Python đọc qua cổng USB
├── enclosure/                  vỏ hộp in 3D (enclosure.scad, STL, STEP, build.py)
├── tools/                      nhúng web vào firmware, vẽ bản vẽ hộp
├── docs/                       báo cáo, sơ đồ nguyên lý, PCB, sơ đồ chân
├── start_server.bat            chạy server + mở web (nháy đúp)
└── start_simulator.bat         giả lập ESP32 để thử web khi chưa có mạch
```

## Bắt đầu nhanh

1. **Tải code:** `Code → Download ZIP` hoặc `git clone https://github.com/Giang2004-star/spo2-monitor.git`
2. **Điền WiFi:** trong `firmware/spo2_monitor/`, copy `secrets.example.h` thành **`secrets.h`** rồi điền tên + mật khẩu WiFi. File `secrets.h` nằm trong `.gitignore` nên không bị đưa lên GitHub. Bỏ qua bước này nếu chỉ dùng WiFi riêng của ESP32.
3. **Nạp firmware** cho ESP32 (mục bên dưới).
4. **Chạy server trên laptop:** nháy đúp `start_server.bat` (cần [Node.js](https://nodejs.org) ≥ 18). Lần đầu file tự cài thư viện, sau đó mở `http://localhost:3000`.
5. **Bật thiết bị, đặt ngón tay** nhẹ lên cảm biến, giữ yên khoảng 10 s.

## Nạp firmware

### Arduino IDE

1. Boards Manager → cài **esp32 by Espressif** phiên bản **2.0.17**.
   > Không dùng bản 3.x: thư viện LovyanGFX sẽ báo lỗi `dac_ll_...` khi biên dịch.
2. Library Manager → cài: **LovyanGFX**, **SparkFun MAX3010x Pulse and Proximity Sensor Library**, **WebSockets** (Markus Sattler), **ArduinoJson** 7.x.
3. Mở `firmware/spo2_monitor/spo2_monitor.ino`.
4. Tools → Board: **ESP32 Dev Module**; Partition Scheme: **Huge APP (3MB No OTA)**; chọn cổng COM.
5. Bấm **Upload**. Nếu báo `Wrong boot mode`, **giữ nút BOOT** trên ESP32 cho đến khi thấy `Writing at ...`.
6. Serial Monitor 115200 baud để xem log (các dòng bắt đầu bằng `#`).

### VS Code + PlatformIO

Mở `spo2_monitor.code-workspace`, cài extension **PlatformIO IDE**, sau đó `Ctrl+Shift+P → Tasks: Run Task → Firmware: upload`. Thư viện được tải tự động theo `platformio.ini`.

### Màn hình hiển thị sai

Firmware tự đọc mã chip qua chân LCD_RD và chọn driver (`LCD_DRIVER_AUTO`). Nếu cần, chỉnh trong `config.h`:

| Hiện tượng | Cách xử lý |
|---|---|
| Nhận sai chip | ép `LCD_DRIVER` = `LCD_DRIVER_ILI9341` hoặc `LCD_DRIVER_HX8347G` |
| Màn ngược chiều | `LCD_ROTATION` 1 ↔ 3 |
| Màn trắng / sọc | giảm `LCD_BUS_FREQ` xuống `8000000`, kiểm tra dây D0–D7 |
| Màu âm bản / đỏ–xanh đảo | `LCD_INVERT` / `LCD_RGB_ORDER` |

## Xem trên web

| Cách | Khi nào | Địa chỉ |
|---|---|---|
| **Server trên laptop** | laptop và thiết bị cùng mạng WiFi | `http://<IP laptop>:3000` (server in ra khi khởi động) |
| **ESP32 trong WiFi nhà** | không chạy server | `http://<IP hiện trên màn TFT>` |
| **WiFi riêng của ESP32** | không có WiFi nhà (mang lên lớp) | kết nối `SPO2MON-xxxx`, mật khẩu `12345678` → `http://192.168.4.1` |

WiFi riêng chỉ bật khi thiết bị **không vào được WiFi nhà**. Sau 20 s không thấy mạng nhà, ESP32 ngừng dò để WiFi riêng phát ổn định, cứ 60 s thử lại một lần khi không có điện thoại nào đang kết nối. Tên WiFi riêng hiện trên thanh trạng thái của màn TFT.

Dữ liệu hiệu chuẩn, đánh giá sai số và phiếu kết quả được lưu ở `server/data/*.json` (`calibration.json`, `validation.json`, `reports.json`) khi mở web qua server, hoặc trong **bộ nhớ flash của ESP32** (LittleFS, `/api/store`) khi mở thẳng từ ESP32 – mọi máy mở web đều thấy cùng dữ liệu; trình duyệt giữ thêm một bản sao để không mất dữ liệu khi WiFi chập chờn (có nút Xuất / Nhập CSV).

**Thử khi chưa có mạch:** nháy đúp `start_server.bat`, rồi `start_simulator.bat`, mở `http://localhost:3000`.

**Sửa giao diện web:** chỉnh trong `web/`, chạy `python tools/embed_web.py` để cập nhật `web_page.h`, rồi nạp lại firmware.

## Thuật toán

**Lọc tín hiệu (100 Hz):** bỏ thành phần DC, sau đó lọc thông dải **0,5–4 Hz** (2 khâu Butterworth bậc 2), đảo dấu để đỉnh tâm thu hướng lên.

**Nhịp mạch (PR):**
- Mỗi nhịp được bắt tại **sườn lên của sóng tâm thu** (đoạn dốc nhất của chu kỳ), nên sóng phụ sau khấc dicrotic không bị đếm thêm. Thời gian giữa hai nhịp tính theo số mẫu (10 ms/mẫu).
- PR = trung vị 8 chu kỳ gần nhất; chu kỳ lệch > 30 % bị loại.
- Mỗi giây kiểm tra chéo bằng **hàm tự tương quan** trên 8 s tín hiệu; nếu hai cách lệch > 20 % thì dùng kết quả tự tương quan.

> Bản đầu dùng thuật toán mẫu của Maxim nhưng hay đếm thừa nhịp (hiển thị ~140–150 BPM khi nhịp thật ~75). Có thể bật lại để so sánh bằng `BPM_FROM_MAXIM 1` trong `config.h`.

**SpO₂:** trên cửa sổ 4 s, tính tỉ số

```
R = (AC_đỏ / DC_đỏ) / (AC_hồng ngoại / DC_hồng ngoại)
SpO2 = A + B · R
```

A, B mặc định là 110 và −25, được thay bằng kết quả hồi quy ở tab *Hiệu chuẩn SpO₂* và lưu trong bộ nhớ flash (NVS) của ESP32.

**Đánh giá độ chính xác:** dùng bộ đo riêng (không dùng lại điểm hiệu chuẩn), sai số d = thiết bị − máy tham chiếu. Tiêu chí đạt: RMSE (Arms) ≤ ±3 BPM với PR, ≤ ±2 % với SpO₂. Biểu đồ Bland–Altman vẽ d theo trung bình hai máy, kèm giới hạn phù hợp d̄ ± 1,96·SD.

## Vỏ hộp in 3D

Kích thước ngoài **142 × 122 × 54 mm**, gồm đế + nắp, ghép bằng 4 vít M3×30.

- `enclosure/enclosure.scad` – mô hình tham số, mở bằng [OpenSCAD](https://openscad.org) (Window → Customizer để chỉnh kích thước).
- `enclosure/print_package/` – gói gửi đơn vị in: `STEP/`, `STL/`, `build.py` (CadQuery, sinh lại STEP/STL từ thông số), `preview_final.png`.
- In PLA hoặc PETG, lớp 0,2 mm, infill 20–30 %; nắp in úp mặt xuống, không cần support.

## App Python

```bash
pip install -r desktop_app/requirements.txt
python desktop_app/spo2_monitor.py                 # qua cáp USB, tự tìm cổng COM
python desktop_app/spo2_monitor.py --port COM5 --raw
python desktop_app/spo2_monitor.py --ws ws://192.168.4.1:81/   # qua WiFi
```

Nhớ đóng Serial Monitor của Arduino IDE trước khi dùng cổng USB.

## Giao thức dữ liệu

**WebSocket** (ESP32 cổng 81, hoặc server `/ui`), gói JSON:

| Gói | Ý nghĩa |
|---|---|
| `{"t":"w","v":[...]}` | sóng PPG đã lọc, 100 mẫu/s, 10 mẫu/gói |
| `{"t":"b"}` | vừa có một nhịp |
| `{"t":"m","bpm":75,"spo2":98,"finger":1,"R":0.52,"vbat":7.9,"batp":80,"alarm":0,...}` | số đo (1 s/lần khi nối thẳng ESP32, 5 s/lần qua server) |
| `{"t":"cfg",...}` | ngưỡng và hệ số A, B hiện tại |

Lệnh từ web: `{"cmd":"cfg",...}`, `{"cmd":"mute","v":true}`, `{"cmd":"cal","a":108.3,"b":-23.8}`, `{"cmd":"cal","reset":true}`.

`alarm` là cờ bit: 1 = PR chậm, 2 = PR nhanh, 4 = SpO₂ thấp, 8 = lỗi cảm biến, 16 = pin yếu.

**Serial 115200:** `W,<sóng>,<IR>,<RED>` (100 lần/s) · `M,bpm,spo2,finger,R,vbat,pin%,alarm` (1 lần/s).

## Lỗi thường gặp

| Hiện tượng | Kiểm tra |
|---|---|
| Báo "KHONG TIM THAY MAX30102" | SDA = GPIO21, SCL = GPIO22, nguồn 3V3; Serial phải có `0x57`. Module kéo SDA/SCL lên 1,8 V → xem `docs/HARDWARE_NOTES.md` |
| PR / SpO₂ luôn `--` hoặc nhảy lung tung | đặt ngón nhẹ, che kín cảm biến, giữ yên; tránh đèn chiếu thẳng; thử chỉnh `MAX_LED_POWER`, `FINGER_IR_THRESHOLD` |
| Không thấy WiFi `SPO2MON-xxxx` | nếu màn ghi "WiFi 192.168.x.x" thì thiết bị đang ở WiFi nhà (WiFi riêng tắt) – mở web theo IP đó |
| Upload báo `Wrong boot mode` | giữ nút BOOT trong lúc nạp |
| ESP32 tự reset khi bật WiFi | chỉnh LM2596 để +5 V (sau D2) đạt 5,0–5,1 V; sạc pin nếu < 6,4 V |
| % pin lệch | chỉnh `BAT_CAL` trong `config.h` |

## Nhóm thực hiện

Nhóm 8 – Bài tập lớn Điện tử y sinh, Khoa Điện – Điện tử, Trường ĐH Giao thông Vận tải

- Ngô Trường Giang
- Đào Thị Xinh

---

> ⚠️ Thiết bị phục vụ học tập, chưa được kiểm định y tế, **không dùng để chẩn đoán**.
