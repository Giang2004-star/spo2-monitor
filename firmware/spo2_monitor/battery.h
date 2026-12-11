#pragma once
#include <Arduino.h>

void  battery_begin();
void  battery_update();          // gọi ~2 s/lần, cập nhật g.vbat, g.batPct, g.batLow
float battery_readVolt();        // điện áp pin (V) sau cầu phân áp
