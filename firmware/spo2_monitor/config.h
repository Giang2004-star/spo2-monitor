#pragma once
// =====================================================================
//  CẤU HÌNH NGƯỜI DÙNG – sửa ở đây trước khi nạp
// =====================================================================

// ---------- WiFi nhà / điện thoại phát (để trống "" nếu chỉ dùng AP) ----------
// Tên + mật khẩu WiFi thật để trong secrets.h (file này KHÔNG đưa lên GitHub).
// Lần đầu: copy secrets.example.h thành secrets.h rồi điền.
#if __has_include("secrets.h")
#include "secrets.h"
#else
#define WIFI_SSID   ""
#define WIFI_PASS   ""
#endif

// ESP32 LUÔN phát thêm 1 WiFi riêng (AP) để mang đi đâu cũng xem được:
//   tên: SPO2MON-xxxx   mật khẩu: AP_PASS   web: http://192.168.4.1
#define AP_SSID_PREFIX "SPO2MON"
#define AP_PASS        "12345678"     // tối thiểu 8 ký tự
#define AP_ALWAYS_ON   0              // 0 = chỉ phát AP dự phòng khi KHÔNG vào được WiFi nhà
#define MDNS_NAME      "spo2monitor"  // http://spo2monitor.local (máy tính / Android mới)

// ---------- Server Node.js trung gian (thư mục server/) ----------
#define SERVER_ENABLE  1
#define SERVER_HOST    "192.168.1.85" // IP laptop chạy "npm start" (server in ra khi khởi động)
#define SERVER_PORT    3000
#define SERVER_PATH    "/esp"
#define SERVER_USE_SSL 0              // 1 nếu đưa server lên cloud có https (cổng 443)

// ---------- LCD (shield TFT 2.4", chip ILI9341 hoặc HX8347G) ----------
#define LCD_DRIVER_AUTO    0
#define LCD_DRIVER_ILI9341 1
#define LCD_DRIVER_ST7789  2
#define LCD_DRIVER_HX8347G 3
#define LCD_DRIVER     LCD_DRIVER_AUTO   // tự đọc mã chip qua LCD_RD; sai thì ép cứng 1 loại
#define LCD_INVERT     false   // màu bị âm bản -> đổi true
#define LCD_RGB_ORDER  false   // đỏ <-> xanh dương bị đảo -> đổi true
#define LCD_ROTATION   1       // 1 hoặc 3 = nằm ngang 320x240 (ngược chiều thì đổi số kia)
#define LCD_BUS_FREQ   16000000 // hình nhiễu/sọc -> giảm 10000000 hoặc 8000000

// ---------- MAX30102 ----------
#define MAX_LED_POWER        60      // 0..255 (60 ≈ 12 mA)
#define FINGER_IR_THRESHOLD  50000   // IR > ngưỡng => có ngón tay
#define BPM_FROM_MAXIM       0       // 0: PR theo dò sườn lên + tự tương quan (khuyên dùng); 1: theo thuật toán Maxim (hay đếm thừa nhịp)

// ---------- Hiệu chuẩn SpO2 bằng hồi quy tuyến tính: SpO2 = A + B·R ----------
// R = (AC/DC)đỏ / (AC/DC)hồng ngoại. Lấy cột R trong file CSV (desktop_app/ hoặc server/logs)
// đo song song với máy SpO2 chuẩn, chạy hồi quy rồi điền A, B vào đây.
#define SPO2_USE_LINEAR  1           // 1: dùng A + B·R; 0: dùng bảng tra của thuật toán Maxim
#define SPO2_A           110.0f      // giá trị khởi đầu phổ biến trong tài liệu, CẦN hiệu chuẩn lại
#define SPO2_B           -25.0f

// ---------- Cảnh báo (giá trị mặc định, sửa được trên web, lưu vào flash) ----------
#define DEF_BPM_LOW     50
#define DEF_BPM_HIGH    120
#define DEF_SPO2_LOW    92
#define DEF_BEAT_BEEP   true   // kêu "tít" theo nhịp tim
#define ALARM_DELAY_MS  3000   // vượt ngưỡng liên tục bao lâu mới báo
#define BUZZER_ACTIVE   1      // LS1 là còi chíp active (cấp điện là kêu); còi thụ động -> 0
#define BUZZER_TONE_HZ  2700

// ---------- Pin 2×18650 (2S, 6.0–8.4 V) ----------
// Cầu chia: R1 = 100k (VBAT -> BAT_ADC), R2 = 33k (BAT_ADC -> GND), C2 = 100 nF
#define BAT_R1_OHM      100000.0f
#define BAT_R2_OHM      33000.0f
#define BAT_CAL         1.00f   // hiệu chỉnh: (V đo bằng đồng hồ) / (V hiển thị)
#define BAT_CELLS       2
#define BAT_LOW_VOLT    6.40f   // cảnh báo pin yếu (3.2 V/cell): LED chớp + còi bíp
#define BAT_LOW_BEEP_MS 30000   // chu kỳ bíp nhắc pin yếu

// ---------- Gửi dữ liệu ----------
#define NET_SEND_INTERVAL_MS 5000   // gửi số đo lên server (web từ xa + ghi log) mỗi 5 s
// (trình duyệt nối thẳng ESP32 vẫn nhận số đo mỗi 1 s và sóng PPG liên tục)

// ---------- Serial ----------
#define SERIAL_BAUD     115200
#define SERIAL_STREAM   1       // 1: gửi dữ liệu dạng "W,..." / "M,..." cho app máy tính
