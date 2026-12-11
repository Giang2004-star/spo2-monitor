# SpO2 Monitor – Giám sát SpO2 & nhịp mạch (ESP32 + MAX30102 + LCD TFT 2.4")

Dự án gồm phần mềm cho mạch trong `D:\Altium Project\Y_sinh\y_s_sch.SchDoc`. Thông số phần cứng chuẩn nằm trong `docs/hardware_specification.docx`.

- **ESP32 DevKit V1** đọc **MAX30102**, tính **nhịp mạch PR** (thuật toán Maxim) và **SpO2 = A + B·R** (hiệu chuẩn bằng hồi quy tuyến tính).
- **LCD TFT 2.4"** (shield UNO, bus 8-bit, chip ILI9341 hoặc HX8347G, tự nhận) hiển thị số đo, sóng PPG, WiFi và pin.
- **Còi + LED** cảnh báo khi PR hoặc SpO2 vượt ngưỡng, hoặc pin 2S xuống dưới 6.4 V. Còi kêu "tít" theo nhịp mạch.
- **Web**: ESP32 tự phát WiFi và tự phục vụ trang web, nên mang đi đâu cũng xem được. Ngoài ra ESP32 gửi số đo lên **server Node.js** trên laptop **mỗi 5 s** (`NET_SEND_INTERVAL_MS`).
- **App máy tính (Python)**: vẽ sóng, ghi CSV (dùng cho bài hồi quy SpO2 = a + b·R).

## Dùng nhanh hằng ngày

1. Nháy đúp **`start_server.bat`**. File này tự cài thư viện ở lần đầu, chạy server và mở trình duyệt `http://localhost:3000`.
2. Bật nguồn thiết bị. ESP32 **tự tìm laptop trong mạng WiFi** (server phát tín hiệu UDP cổng 41234), nên khi IP laptop đổi không cần sửa `config.h` hay nạp lại code. Trên LCD có chấm xanh là đã nối.
3. Xem trên điện thoại: mở địa chỉ `http://192.168.x.x:3000` mà cửa sổ server in ra.
4. Tắt: đóng cửa sổ server, hoặc bấm Ctrl + C.

`start_simulator.bat` giả lập ESP32 để thử web khi không có phần cứng.
Muốn server tự chạy khi bật máy: chuột phải `start_server.bat` → *Create shortcut*, rồi chép shortcut vào thư mục mở bằng `Win + R` → `shell:startup`.

```
Y_sinh_Project/                (nên đổi tên thư mục gốc thành SpO2_Monitor)
├── spo2_monitor.code-workspace ← MỞ FILE NÀY BẰNG VS CODE
├── start_server.bat           chạy server + mở web (nháy đúp)
├── start_simulator.bat        giả lập ESP32
├── .vscode/                   ← tasks (Ctrl+Shift+P → "Run Task"), extension gợi ý
├── firmware/
│   ├── platformio.ini         ← cấu hình PlatformIO (VS Code)
│   └── spo2_monitor/          ← sketch Arduino (Arduino IDE mở spo2_monitor.ino)
│       ├── spo2_monitor.ino   chương trình chính
│       ├── config.h           ★ WiFi, IP server, loại LCD, ngưỡng, pin
│       ├── pins.h             ★ sơ đồ chân theo schematic
│       ├── lgfx_config.h      cấu hình LCD 8-bit (LovyanGFX)
│       ├── ppg_sensor.*       MAX30102 + lọc + thuật toán Maxim + R
│       ├── display_ui.*       giao diện LCD
│       ├── alarm.*            còi, LED, ngưỡng (lưu flash)
│       ├── battery.*          đo pin
│       ├── net.*              WiFi AP+STA, web, WebSocket, nối server
│       └── web_page.h         web nhúng (TỰ TẠO từ thư mục web/)
├── web/                       giao diện web (index.html, style.css, app.js)
├── server/                    server Node.js trung gian + giả lập ESP32
├── desktop_app/               app máy tính Python (Serial / WiFi)
├── enclosure/                 hộp in 3D: enclosure.scad (tham số) + STL
├── tools/embed_web.py         gộp web/ → firmware/spo2_monitor/web_page.h
├── tools/draw_enclosure.py    vẽ bản vẽ hộp docs/enclosure_drawing.png
└── docs/                      sơ đồ chân, ghi chú phần cứng, ảnh schematic
```

---

## 1. Nạp firmware

### Cách A – Arduino IDE

1. Cài board **esp32 by Espressif** (Boards Manager).
2. Cài 4 thư viện bằng Library Manager:
   - **LovyanGFX** (lovyan03)
   - **SparkFun MAX3010x Pulse and Proximity Sensor Library**
   - **WebSockets** (Markus Sattler)
   - **ArduinoJson** (Benoit Blanchon, bản 7.x)
3. Mở `firmware/spo2_monitor/spo2_monitor.ino`, sửa `config.h` (tên/mật khẩu WiFi, `SERVER_HOST`).
4. Board: **ESP32 Dev Module**, **Tools → Partition Scheme → Huge APP (3MB No OTA)**, chọn cổng COM, bấm **Upload**.
5. Mở Serial Monitor ở 115200 baud để xem log (các dòng bắt đầu bằng `#`).

### Cách B – VS Code + PlatformIO

1. Cài extension **PlatformIO IDE** (VS Code sẽ tự gợi ý khi mở workspace).
2. `File → Open Workspace from File…` → chọn `spo2_monitor.code-workspace`.
3. Sửa `firmware/spo2_monitor/config.h`.
4. `Ctrl+Shift+P → Tasks: Run Task → Firmware: upload` (thư viện tự tải). Có thể dùng nút ✓ / → trên thanh PlatformIO.

> Nếu dùng cả hai IDE, chỉ cần sửa code ở **một nơi** vì cùng dùng thư mục `firmware/spo2_monitor/`.

### Lần chạy đầu: kiểm tra LCD

Mặc định `LCD_DRIVER_AUTO`: firmware đọc mã chip qua LCD_RD, tự chọn driver và in ra Serial, ví dụ:

```
# LCD 0xD3: 00 00 93 41 00 | 0x04: ... | 0x00: ... -> ILI9341
```

| Hiện tượng | Cách xử lý trong `config.h` |
|---|---|
| Nhận sai chip | ép cứng `LCD_DRIVER LCD_DRIVER_ILI9341` hoặc `LCD_DRIVER_HX8347G` |
| Màn ngược chiều | `LCD_ROTATION 3` (hoặc 1) |
| Màn trắng / sọc | giảm `LCD_BUS_FREQ` xuống `8000000`, kiểm tra dây D0–D7 |
| Màu âm bản / đỏ–xanh đảo | `LCD_INVERT` / `LCD_RGB_ORDER` |

Driver **HX8347G** do mình viết thêm (LovyanGFX không có sẵn) và chưa được chạy thử trên màn thật. Nếu màn của bạn là HX8347G mà hiển thị lỗi, gửi dòng log ở trên để chỉnh tiếp.

### Hiệu chuẩn SpO2

Thiết bị tính `SpO2 = A + B · R`. A, B mặc định (110 và −25) nằm trong `config.h`, nhưng nên hiệu chuẩn lại bằng tab **Hiệu chuẩn SpO2** trên web (xem mục 2).

---

## 2. Xem trên web – 3 cách

| Cách | Khi nào | Mở |
|---|---|---|
| **WiFi riêng của ESP32** (luôn có) | mang đi lớp, không có WiFi | kết nối WiFi `SPO2MON-xxxx` (mật khẩu `12345678`) → `http://192.168.4.1` |
| **ESP32 trong WiFi nhà** | cùng mạng với laptop/điện thoại | `http://<IP trên LCD>` hoặc `http://spo2monitor.local` |
| **Server Node.js** | nhiều người xem, lưu log CSV trên laptop | `http://<IP laptop>:3000` |

Trên web có 3 tab:

- **Giám sát**: số đo, sóng PPG, xu hướng 5 phút, banner cảnh báo + nút **Tắt còi**, chỉnh **ngưỡng** (lưu vào flash ESP32), tải **CSV**.
- **Hiệu chuẩn SpO2**: nhập số của máy đo SpO2 thị trường. Web tự ghép với R trung bình của thiết bị, tính hồi quy tuyến tính **SpO2 = A + B·R** (kèm R², RMSE và đồ thị), rồi gửi A, B xuống ESP32 (lưu flash). Có thể bỏ tick các điểm lệch và nhập/xuất CSV.

- **Phiếu kết quả**: nhập thông tin người được đo, đo 30 hoặc 60 s. Web tính SpO₂ từ R theo **công thức hồi quy** (hoặc công thức đang lưu trong ESP32) và lập **phiếu kết quả kiểu phiếu khám bệnh**: số phiếu, thông tin hành chính, bảng chỉ số kèm khoảng tham chiếu và đánh giá, dạng sóng PPG, phương pháp tính (A, B, R², RMSE), kết luận tự động, chỗ ký. Bấm **In / Lưu PDF** để in khổ A4 hoặc lưu PDF (chọn máy in "Save as PDF"). Có lưu và xem lại các phiếu cũ.

**Không cần SQL.** Dữ liệu hiệu chuẩn và phiếu kết quả được lưu như sau:
- mở web qua **server Node.js** → file `server/data/calibration.json` và `server/data/reports.json`; mọi máy mở web đều thấy chung;
- mở web thẳng từ **ESP32** (hoặc mở file `web/index.html`) → lưu trong trình duyệt (localStorage). Bấm **Xuất CSV** để giữ lại hoặc chuyển sang máy khác (**Nhập CSV**).

Trên điện thoại: menu trình duyệt → **Thêm vào màn hình chính** để dùng như một app.

### Chạy server Node.js (cần Node.js ≥ 18)

```bash
cd server
npm install
npm start          # in ra IP laptop -> chép vào SERVER_HOST trong config.h
```

ESP32 tự nối vào `ws://SERVER_HOST:3000/esp`; trên LCD có chấm xanh cạnh địa chỉ IP khi đã nối. Log CSV lưu ở `server/logs/`.

**Thử khi chưa có mạch:** mở terminal thứ hai, chạy `npm run sim` (giả lập ESP32; cứ 60 s sẽ tụt SpO2 một lần để thử cảnh báo), rồi mở `http://localhost:3000`.

Sửa giao diện: chỉnh trong `web/`, xem trực tiếp qua server Node.js, sau đó chạy `python tools/embed_web.py` (hoặc task **Web: embed into firmware**) và nạp lại firmware để ESP32 có giao diện mới.

---

## 3. App máy tính (Python)

```bash
pip install -r desktop_app/requirements.txt
python desktop_app/spo2_monitor.py                 # qua cáp USB (tự tìm cổng COM)
python desktop_app/spo2_monitor.py --port COM5 --raw # chỉ định cổng, ghi cả sóng thô 100 Hz
python desktop_app/spo2_monitor.py --ws ws://192.168.4.1:81/  # qua WiFi
```

App vẽ sóng và BPM/SpO2, đồng thời ghi `desktop_app/data/spo2_*_measure.csv` (mỗi giây gồm bpm, spo2, **R**...). File này dùng làm dữ liệu cho bài hồi quy tuyến tính SpO2 = a + b·R.
Khi dùng cổng USB, nhớ **đóng Serial Monitor** của Arduino IDE/PlatformIO trước.

---

## 4. Giao thức dữ liệu

**WebSocket** (ESP32 cổng 81, hoặc server `/ui`). Các gói đều là JSON:

| Gói | Ý nghĩa |
|---|---|
| `{"t":"w","v":[...10 số]}` | sóng PPG đã lọc, 100 mẫu/s, gửi 10 mẫu/gói |
| `{"t":"b"}` | vừa có 1 nhịp mạch |
| `{"t":"m","bpm":75,"spo2":98,"finger":1,"sensor":1,"R":0.58,"vbat":7.9,"batp":80,"alarm":0,"mute":0,"up":123}` | số đo: 1 s/lần khi nối thẳng ESP32, 5 s/lần qua server |
| `{"t":"cfg","bpmLo":50,"bpmHi":120,"spo2Lo":92,"beep":true}` | ngưỡng hiện tại |
| `{"t":"hello",...}` / `{"t":"srv","esp":true}` | thông tin thiết bị / trạng thái server |

Lệnh gửi từ web về: `{"cmd":"cfg",...}`, `{"cmd":"mute","v":true}`, `{"cmd":"get"}`, `{"cmd":"cal","a":108.3,"b":-23.8}` / `{"cmd":"cal","reset":true}` (gói `cfg` trả về có thêm `a`, `b`).

API trên server Node.js: hiệu chuẩn `GET/POST/PUT/DELETE /api/cal`, `PATCH/DELETE /api/cal/:id`; phiếu kết quả `GET/POST /api/reports`, `DELETE /api/reports/:id`.

`alarm` là các cờ bit: 1 = nhịp mạch chậm, 2 = nhịp mạch nhanh, 4 = SpO2 thấp, 8 = lỗi cảm biến, 16 = pin yếu.

**Serial** (115200): `W,<sóng>,<IR>,<RED>` (100 lần/s) · `M,bpm,spo2,finger,R,vbat,pin%,alarm` (1 lần/s) · dòng bắt đầu bằng `#` là log.

HTTP trên ESP32: `/` (web), `/api/info`, `/api/data`.

---

## 5. Lỗi thường gặp

| Hiện tượng | Kiểm tra |
|---|---|
| LCD báo "KHONG TIM THAY MAX30102" | dây SDA = D21, SCL = D22, cấp 3V3; xem dòng `# I2C tim thay:` trên Serial (phải có 0x57); nếu SDA chỉ ~1.8 V: xem `docs/HARDWARE_NOTES.md` mục 4 |
| BPM / SpO2 luôn `--` | ngón tay phải che kín cảm biến và giữ yên khoảng 5 s; thử chỉnh `MAX_LED_POWER` hoặc `FINGER_IR_THRESHOLD` |
| ESP32 tự reset khi bật WiFi | chỉnh LM2596 cho +5V (đo sau D2) đạt 5.0–5.1 V; pin dưới 6.4 V thì sạc (`HARDWARE_NOTES.md` mục 2) |
| % pin lệch | chỉnh `BAT_CAL`; kiểm tra R2 = 33k, R1 = 100k |
| Web không cập nhật | phải mở bằng `http://` (không phải `https://`); bấm **Tự động** trong ô Kết nối |

> Thiết bị dùng cho học tập, không thay thế thiết bị y tế.
