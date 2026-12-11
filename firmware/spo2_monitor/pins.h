#pragma once
// =====================================================================
//  SƠ ĐỒ CHÂN – theo schematic Altium "Y_sinh" và docs/hardware_specification.docx
//  Nếu sau này sửa mạch, CHỈ cần sửa file này.
// =====================================================================

// ---------- LCD TFT 2.4" (shield kiểu Arduino UNO, bus song song 8-bit) ----------
// Trên schematic symbol vẽ là "Arduino" nhưng thực chất là chân của shield LCD.
#define PIN_LCD_D0   4    // shield D8  -> ESP32 D4
#define PIN_LCD_D1  13    // shield D9  -> ESP32 D13
#define PIN_LCD_D2  14    // shield D2  -> ESP32 D14
#define PIN_LCD_D3  16    // shield D3  -> ESP32 RX2 (GPIO16)
#define PIN_LCD_D4  17    // shield D4  -> ESP32 TX2 (GPIO17)
#define PIN_LCD_D5  18    // shield D5  -> ESP32 D18
#define PIN_LCD_D6  19    // shield D6  -> ESP32 D19
#define PIN_LCD_D7  23    // shield D7  -> ESP32 D23
#define PIN_LCD_RD  32    // shield A0  -> ESP32 D32
#define PIN_LCD_WR  27    // shield A1  -> ESP32 D27
#define PIN_LCD_RS  26    // shield A2 (RS/DC) -> ESP32 D26
#define PIN_LCD_CS  -1    // shield A3 nối thẳng GND (luôn chọn chip)
#define PIN_LCD_RST -1    // shield A4 nối vào chân EN của ESP32 -> reset cùng ESP32, dùng soft-reset

// ---------- Cảm biến MAX30102 (header P1: Vin, GND, SCL, SDA, INT) ----------
#define PIN_I2C_SDA 21
#define PIN_I2C_SCL 22
#define PIN_MAX_INT -1    // INT chưa nối vào ESP32 (đọc FIFO bằng polling). Gợi ý: nối vào D35.

// ---------- Ngoại vi khác ----------
#define PIN_BUZZER    25  // BUZZER -> R4 1k -> Q1 S8050 -> còi active LS1 (mức 1 = kêu)
#define PIN_LED_ALERT 33  // LED_ALERT -> R3 330R -> LED1 (mức 1 = sáng)
#define PIN_BAT_ADC   34  // BAT_ADC: cầu chia R1 100k / R2 33k, C2 100nF (ADC1_CH6, chỉ input)
