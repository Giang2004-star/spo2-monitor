#pragma once
#include <Arduino.h>

// Toàn bộ WiFi / web / WebSocket chạy trong 1 task riêng trên core 0,
// nên việc kết nối mạng chậm không làm mất mẫu cảm biến hay đứng LCD.
void net_begin();
void net_pushWave(int16_t v);   // gọi từ callback mẫu (100 Hz), không chặn
