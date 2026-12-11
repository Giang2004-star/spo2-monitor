#pragma once
#include <Arduino.h>

void alarm_begin();        // cấu hình chân còi/LED, nạp ngưỡng từ flash
void alarm_update();       // gọi liên tục: xét ngưỡng, điều khiển còi + LED
void alarm_beat();         // gọi mỗi nhịp tim (tiếng "tít")
void alarm_saveCfg();      // lưu gCfg vào flash (NVS)
const char* alarm_text();  // mô tả cảnh báo hiện tại (không dấu, cho LCD)
