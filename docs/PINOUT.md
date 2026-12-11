# Sơ đồ chân (theo schematic `Y_sinh.SchDoc` và `hardware_specification.docx`)

![schematic](schematic.png)

## LCD TFT 2.4" (shield kiểu Arduino UNO, bus song song 8-bit, chip ILI9341 hoặc HX8347G)

Trên schematic, LCD được vẽ bằng symbol Arduino vì shield có chân y hệt Arduino UNO.

| Chân shield | Tín hiệu | Chân ESP32 | GPIO | Ghi chú |
|---|---|---|---|---|
| D8 | LCD_D0 | D4 | 4 | |
| D9 | LCD_D1 | D13 | 13 | |
| D2 | LCD_D2 | D14 | 14 | |
| D3 | LCD_D3 | RX2 | 16 | |
| D4 | LCD_D4 | TX2 | 17 | |
| D5 | LCD_D5 | D18 | 18 | |
| D6 | LCD_D6 | D19 | 19 | |
| D7 | LCD_D7 | D23 | 23 | |
| A0 | LCD_RD | D32 | 32 | đọc ID chip LCD |
| A1 | LCD_WR | D27 | 27 | |
| A2 | LCD_RS (D/C) | D26 | 26 | |
| A3 | LCD_CS | GND | – | luôn chọn chip |
| A4 | LCD_RST | EN | – | reset cùng ESP32 |
| 5V / 3.3V / GND | nguồn | 5V / 3V3 / GND | | |
| SD_SS, SD_DI, SD_DO, SD_SCK | thẻ nhớ | – | | không nối |

## Cảm biến MAX30102 (header P1)

| P1 | Tín hiệu | ESP32 |
|---|---|---|
| 1 | Vin | 3V3 |
| 2 | GND | GND |
| 3 | SCL | D22 (GPIO22) |
| 4 | SDA | D21 (GPIO21) |
| 5 | INT | không nối (firmware đọc FIFO kiểu polling) |

Địa chỉ I2C: `0x57`.

## Ngoại vi

| Tín hiệu | ESP32 | Mạch |
|---|---|---|
| BUZZER | D25 (GPIO25) | R4 1k → Q1 S8050 → còi active LS1 (mức 1 = kêu), D3 1N4148 dập điện áp cảm ứng |
| LED_ALERT | D33 (GPIO33) | R3 330 Ω → LED1 (mức 1 = sáng, ~4 mA) |
| BAT_ADC | D34 (GPIO34, ADC1_CH6) | cầu chia R1 100k / R2 33k, C2 100 nF → V_ADC ≈ 0.248·VBAT (1.49–2.08 V) |

## Chân ESP32 còn trống

D2 (GPIO2), D5, D12, D15 (các chân strapping, nên tránh), D35 (chỉ input – hợp để nối INT của MAX30102), VP (GPIO36), VN (GPIO39), RX0/TX0 (dùng cho USB nạp code).
