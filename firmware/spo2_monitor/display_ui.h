#pragma once
#include <Arduino.h>

void ui_begin();                   // khởi tạo LCD, in ID chip LCD ra Serial
void ui_splash(const char* line);  // in 1 dòng trên màn hình khởi động
void ui_drawMain();                // vẽ khung giao diện chính
void ui_update();                  // gọi liên tục: cập nhật số liệu khi thay đổi
void ui_pushSample(int32_t wave);  // thêm 1 mẫu sóng PPG (100 Hz)
void ui_beat();                    // nháy biểu tượng tim
