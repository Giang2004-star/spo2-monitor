#include "alarm.h"
#include "config.h"
#include "pins.h"
#include "app_state.h"
#include <Preferences.h>

static Preferences prefs;
static uint32_t pendingSince = 0;
static uint32_t beepUntil = 0;
static bool buzzerOn = false;

static void buzzer(bool on) {
  if (on == buzzerOn) return;
  buzzerOn = on;
#if BUZZER_ACTIVE
  digitalWrite(PIN_BUZZER, on ? HIGH : LOW);
#else
  if (on) tone(PIN_BUZZER, BUZZER_TONE_HZ);
  else    noTone(PIN_BUZZER);
#endif
}

void alarm_begin() {
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_LED_ALERT, OUTPUT);
  digitalWrite(PIN_LED_ALERT, LOW);

  prefs.begin("spo2cfg", false);
  gCfg.bpmLo    = prefs.getInt("bpmLo", DEF_BPM_LOW);
  gCfg.bpmHi    = prefs.getInt("bpmHi", DEF_BPM_HIGH);
  gCfg.spo2Lo   = prefs.getInt("spo2Lo", DEF_SPO2_LOW);
  gCfg.beatBeep = prefs.getBool("beep", DEF_BEAT_BEEP);
  gCfg.spo2A    = prefs.getFloat("spo2A", SPO2_A);
  gCfg.spo2B    = prefs.getFloat("spo2B", SPO2_B);

  // tiếng bíp khởi động
  buzzer(true);
  digitalWrite(PIN_LED_ALERT, HIGH);
  delay(80);
  buzzer(false);
  digitalWrite(PIN_LED_ALERT, LOW);
}

void alarm_saveCfg() {
  prefs.putInt("bpmLo", gCfg.bpmLo);
  prefs.putInt("bpmHi", gCfg.bpmHi);
  prefs.putInt("spo2Lo", gCfg.spo2Lo);
  prefs.putBool("beep", gCfg.beatBeep);
  prefs.putFloat("spo2A", gCfg.spo2A);
  prefs.putFloat("spo2B", gCfg.spo2B);
}

void alarm_beat() {
  if (gCfg.beatBeep) beepUntil = millis() + 25;
}

const char* alarm_text() {
  uint8_t f = g.alarmFlags;
  if (f & AL_SENSOR)   return "LOI CAM BIEN MAX30102";
  if (f & AL_SPO2_LOW) return "CANH BAO: SpO2 THAP";
  if (f & AL_BPM_LOW)  return "CANH BAO: NHIP MACH CHAM";
  if (f & AL_BPM_HIGH) return "CANH BAO: NHIP MACH NHANH";
  if (f & AL_BAT_LOW)  return "PIN YEU";
  return "";
}

void alarm_update() {
  uint32_t now = millis();

  // ---- xét ngưỡng (phải vượt liên tục ALARM_DELAY_MS mới báo) ----
  uint8_t cond = 0;
  if (g.finger && g.bpm > 0) {
    if (g.bpm < gCfg.bpmLo) cond |= AL_BPM_LOW;
    if (g.bpm > gCfg.bpmHi) cond |= AL_BPM_HIGH;
  }
  if (g.finger && g.spo2 > 0 && g.spo2 < gCfg.spo2Lo) cond |= AL_SPO2_LOW;

  uint8_t active = 0;
  if (cond) {
    if (pendingSince == 0) pendingSince = now;
    if (now - pendingSince >= ALARM_DELAY_MS) active = cond;
  } else {
    pendingSince = 0;
  }
  if (!g.sensorOk) active |= AL_SENSOR;
  if (g.batLow)    active |= AL_BAT_LOW;

  bool vital = active & (AL_BPM_LOW | AL_BPM_HIGH | AL_SPO2_LOW);
  if (!vital) g.mute = false;      // hết cảnh báo -> tự bỏ tắt tiếng
  g.alarmFlags = active;

  // ---- còi ----
  bool on = false;
  if (vital && !g.mute) {
    uint32_t t = now % 1000;       // bíp-bíp ... nghỉ
    on = (t < 150) || (t >= 250 && t < 400);
  } else if (active & AL_BAT_LOW) {
    uint32_t t = now % BAT_LOW_BEEP_MS;   // pin yếu: bíp-bíp ngắn mỗi 30 s
    on = (t < 80) || (t >= 160 && t < 240);
    if (!on && now < beepUntil && g.finger) on = true;
  } else if (now < beepUntil && g.finger) {
    on = true;                     // tít theo nhịp mạch
  }
  buzzer(on);

  // ---- LED cảnh báo ----
  bool led = false;
  if (vital)                       led = (now % 250) < 125;   // nháy nhanh
  else if (active & AL_SENSOR)     led = (now % 1000) < 500;  // nháy chậm
  else if (active & AL_BAT_LOW)    led = (now % 2000) < 100;  // chớp ngắn
  digitalWrite(PIN_LED_ALERT, led ? HIGH : LOW);
}
