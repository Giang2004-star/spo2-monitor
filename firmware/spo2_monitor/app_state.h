#pragma once
#include <Arduino.h>

// Cờ cảnh báo (bit)
enum : uint8_t {
  AL_BPM_LOW  = 1,
  AL_BPM_HIGH = 2,
  AL_SPO2_LOW = 4,
  AL_SENSOR   = 8,    // không thấy MAX30102
  AL_BAT_LOW  = 16
};

// Trạng thái chung của thiết bị (đọc bởi LCD, web, serial)
struct AppState {
  // đo
  volatile bool sensorOk = false;
  volatile bool finger   = false;
  volatile int  bpm      = 0;      // 0 = chưa có
  volatile int  spo2     = 0;      // 0 = chưa có
  volatile float ratioR  = 0;      // R = (AC/DC)red / (AC/DC)ir
  volatile uint32_t beatCount = 0;
  // pin
  volatile float vbat    = 0;
  volatile int  batPct   = -1;     // -1 = không tính
  volatile bool batLow   = false;
  // cảnh báo
  volatile uint8_t alarmFlags = 0;
  volatile bool mute     = false;
  // mạng
  volatile bool wifiSta  = false;
  volatile bool serverConn = false;
  volatile int  wsClients = 0;
  char ip[16]     = "";
  char apIp[16]   = "";
  char apSsid[24] = "";
};

struct AlarmCfg {
  int  bpmLo;
  int  bpmHi;
  int  spo2Lo;
  bool beatBeep;
  float spo2A;      // hiệu chuẩn SpO2 = A + B·R (nhận từ tab Hiệu chuẩn trên web)
  float spo2B;
};

extern AppState g;
extern AlarmCfg gCfg;
