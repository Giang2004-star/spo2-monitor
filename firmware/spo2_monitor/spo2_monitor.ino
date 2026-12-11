/*
 * =====================================================================
 *  SpO2 Monitor – Máy đo SpO2 & nhịp mạch cầm tay
 *  ESP32 DevKit V1 + MAX30102 + LCD TFT 2.4" (8-bit) + còi + LED + pin
 * =====================================================================
 *  Arduino IDE : mở file này, chọn board "ESP32 Dev Module", nạp.
 *  VS Code     : mở thư mục firmware/ bằng PlatformIO (platformio.ini).
 *
 *  Thư viện (Library Manager):
 *    - LovyanGFX                                    (lovyan03)
 *    - SparkFun MAX3010x Pulse and Proximity Sensor (SparkFun)
 *    - WebSockets                                   (Markus Sattler)
 *    - ArduinoJson  v7                              (Benoit Blanchon)
 *
 *  Sửa WiFi, ngưỡng, loại LCD... trong config.h; chân trong pins.h.
 * =====================================================================
 */
#include "config.h"
#include "pins.h"
#include "app_state.h"
#include "ppg_sensor.h"
#include "display_ui.h"
#include "battery.h"
#include "alarm.h"
#include "net.h"

AppState g;
AlarmCfg gCfg;

// Mỗi mẫu PPG (100 Hz): vẽ LCD, đẩy lên web, in Serial cho app máy tính
static void onSample(int32_t wave, uint32_t ir, uint32_t red) {
  ui_pushSample(wave);
  net_pushWave((int16_t)constrain(wave, -32000, 32000));
#if SERIAL_STREAM
  Serial.printf("W,%ld,%lu,%lu\n", (long)wave, (unsigned long)ir, (unsigned long)red);
#endif
}

static void onBeat() {
  g.beatCount = g.beatCount + 1;
  alarm_beat();
  ui_beat();
}

void setup() {
  Serial.begin(SERIAL_BAUD);
  delay(300);
  Serial.println();
  Serial.println("# ===== SpO2 Monitor khoi dong =====");

  alarm_begin();          // còi + LED + đọc ngưỡng từ flash
  battery_begin();
  ui_begin();             // LCD (in ID chip LCD ra Serial)

  ui_splash("Khoi tao MAX30102...");
  ppg.onSample(onSample);
  ppg.onBeat(onBeat);
  g.sensorOk = ppg.begin();
  ui_splash(g.sensorOk ? "MAX30102: OK" : "MAX30102: KHONG TIM THAY!");
  Serial.println(g.sensorOk ? "# MAX30102 OK" : "# KHONG tim thay MAX30102 (kiem tra SDA=21, SCL=22, nguon 3V3)");

  battery_update();
  char b[48];
  snprintf(b, sizeof b, "Nguon vao: %.2f V", (float)g.vbat);
  ui_splash(b);

  ui_splash("Khoi dong WiFi...");
  net_begin();
  snprintf(b, sizeof b, "WiFi rieng: %s", g.apSsid);
  ui_splash(b);
  snprintf(b, sizeof b, "Web: http://%s", g.apIp);
  ui_splash(b);
  delay(1500);

  ui_drawMain();
}

void loop() {
  static uint32_t tState = 0, tBat = 0, tMeas = 0, tRetry = 0;
  uint32_t now = millis();

  ppg.update();

  // thử lại khi mất cảm biến
  if (!ppg.ok() && now - tRetry > 3000) {
    tRetry = now;
    ppg.begin();
  }

  if (now - tState >= 100) {
    tState = now;
    g.sensorOk = ppg.ok();
    g.finger   = ppg.finger();
    g.bpm      = ppg.bpm();
    g.spo2     = ppg.spo2();
    g.ratioR   = ppg.ratioR();
  }

  if (now - tBat >= 2000) {
    tBat = now;
    battery_update();
  }

  alarm_update();
  ui_update();

#if SERIAL_STREAM
  if (now - tMeas >= 1000) {
    tMeas = now;
    // M,bpm,spo2,finger,R,vbat,pin%,alarmFlags
    Serial.printf("M,%d,%d,%d,%.3f,%.2f,%d,%u\n", (int)g.bpm, (int)g.spo2, g.finger ? 1 : 0,
                  (double)g.ratioR, (double)g.vbat, (int)g.batPct, (unsigned)g.alarmFlags);
  }
#else
  (void)tMeas;
#endif
}
