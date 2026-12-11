# Ghi chú phần cứng

Thông số chuẩn lấy theo **`hardware_specification.docx`** (có trong thư mục này). Firmware đã đặt sẵn đúng các giá trị đó trong `config.h`.

## 1. Cập nhật giá trị linh kiện trong file Altium

Ảnh schematic `schematic.png` vẫn ghi giá trị cũ. Cần sửa lại cho khớp tài liệu trước khi xuất BOM hoặc làm PCB:

| Ký hiệu | Đang ghi trên schematic | Đúng theo tài liệu |
|---|---|---|
| D1, D2 | 1N5408 | **1N5819** (Schottky) |
| R2 | 1K | **33 kΩ** |
| C1 | Cap 100 pF | **Tụ hoá 100 µF / 16 V** |
| C2 | Cap 100 pF | **Tụ gốm 100 nF** |
| R3 | 1K | **330 Ω** |
| Q1 | 2N3904 | **S8050** |
| F1 | Fuse 2 | **5×20 mm T1A** |

> Q1 là S8050, có thể sắp chân E-B-C khác 2N3904 tuỳ hãng. Kiểm tra footprint TO-92 trên PCB khớp với linh kiện mua về.

## 2. Pin yếu và điện áp nguồn

Ngưỡng cảnh báo pin yếu là `BAT_LOW_VOLT 6.40` (3.2 V/cell). Khi xuống dưới ngưỡng, LED chớp ngắn và còi bíp 2 tiếng mỗi 30 s.

Ở mức pin 6.4 V, LM2596 chỉ nhận được khoảng 6.0 V (sau khi qua D1). Mạch buck cần chênh áp vào–ra khoảng 1–1.5 V, nên đường +5V sẽ bắt đầu tụt và ESP32 có thể reset khi phát WiFi. Vì vậy khi thấy cảnh báo pin yếu thì nên sạc ngay.

Firmware tính % pin theo đường cong xả Li-ion. Nếu số đo lệch so với đồng hồ, chỉnh `BAT_CAL` = V đo bằng đồng hồ / V hiển thị.

Khi công tắc tắt và chỉ cắm USB, cầu chia không có điện, nên LCD hiện chữ **USB** thay cho % pin.

## 3. Màn hình: ILI9341 hoặc HX8347G

- Mặc định `LCD_DRIVER_AUTO`: lúc khởi động firmware đọc mã chip qua chân LCD_RD rồi tự chọn driver. Kết quả in ra Serial, ví dụ `# LCD 0xD3: ... -> ILI9341`.
- LovyanGFX không hỗ trợ sẵn **HX8347G**, nên `lgfx_config.h` có thêm driver `Panel_HX8347G`. Chuỗi khởi tạo và cách đặt cửa sổ/hướng xoay lấy theo thư viện MCUFRIEND_kbv. Driver này chưa được thử trên màn thật. Nếu màn HX8347G bị ngược chiều thì đổi `LCD_ROTATION` sang 3; nếu sai màu thì thử `LCD_INVERT` / `LCD_RGB_ORDER`.
- Nếu tự nhận sai loại chip, ép cứng loại đúng bằng `LCD_DRIVER_ILI9341` hoặc `LCD_DRIVER_HX8347G`.
- LCD_CS nối GND và LCD_RST nối EN là cách nối dùng được: firmware đặt `PIN_LCD_CS -1`, `PIN_LCD_RST -1`.
- Phần cảm ứng của shield không dùng được (cần ADC2 trên GPIO26/27, mà ADC2 bị WiFi chiếm). Mọi thao tác được làm qua web.

## 4. MAX30102

Theo mục 9 của tài liệu: đo điện áp chân SDA. Nếu chỉ khoảng **1.8 V** thì module đang kéo pull-up lên 1.8 V, ESP32 sẽ không đọc được. Khi đó hàn lại jumper trên module sang 3.3 V, hoặc gắn thêm 2 trở 4.7k từ SDA/SCL lên +3V3.
Lúc khởi động, Serial in dòng `# I2C tim thay: 0x57` nếu thấy cảm biến.

## 5. Hiệu chuẩn SpO2 (hồi quy tuyến tính)

Firmware tính SpO2 = `A + B · R` (`SPO2_USE_LINEAR 1`). Giá trị mặc định A = 110, B = −25 (`SPO2_A`, `SPO2_B`) chỉ là số khởi đầu thường gặp trong tài liệu. **Cần hiệu chuẩn lại** bằng tab **Hiệu chuẩn SpO2** trên web:

1. Kẹp máy SpO2 thị trường ở một ngón tay, ngón tay khác đặt lên MAX30102, ngồi yên.
2. Khi số ổn định, nhập SpO2 (và PR) của máy thị trường rồi bấm **Lưu điểm đo**. Web tự lấy R trung bình trong 15 s (30 s nếu đi qua server).
3. Đo nhiều người, nhiều lần. Đủ điểm thì bấm **Gửi A, B xuống ESP32**: giá trị được lưu vào flash và dùng ngay, không cần nạp lại code.

Người khoẻ thường có SpO2 khoảng 95–99 %, nên dải dữ liệu sẽ hẹp và hệ số B kém chính xác. Web sẽ cảnh báo khi dải SpO2 chuẩn hẹp hơn 5 %. Đây là giới hạn chung khi hiệu chuẩn bằng người khoẻ; nên ghi rõ điều này trong báo cáo.

Đặt `SPO2_USE_LINEAR 0` sẽ quay về bảng tra có sẵn của thuật toán Maxim.

## 6. Chân ESP32

Thiết kế tránh các chân strapping (0, 2, 5, 12, 15) và dùng GPIO34 (ADC1) để đo pin, đúng như tài liệu. GPIO16/17 dùng được với **ESP32-WROOM-32**. Nếu đổi sang module WROVER (có PSRAM) thì hai chân này bị chiếm.
