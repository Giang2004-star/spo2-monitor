#include "battery.h"
#include "config.h"
#include "pins.h"
#include "app_state.h"

static const float DIV = (BAT_R1_OHM + BAT_R2_OHM) / BAT_R2_OHM;   // hệ số phân áp
static float vFilt = 0;

// Đường cong xả Li-ion 1 cell: điện áp -> %
static const float CELL_V[]   = {3.00f, 3.30f, 3.50f, 3.60f, 3.70f, 3.80f, 3.90f, 4.00f, 4.10f, 4.20f};
static const float CELL_PCT[] = {0,     5,     10,    20,    40,    60,    75,    85,    95,    100};

void battery_begin() {
  pinMode(PIN_BAT_ADC, INPUT);
  analogReadResolution(12);
  // Chọn thang ADC theo điện áp lớn nhất có thể vào chân ADC
  float vAdcMax = (BAT_CELLS > 0 ? BAT_CELLS * 4.25f : 15.0f) / DIV;
  analogSetPinAttenuation(PIN_BAT_ADC, vAdcMax < 0.9f ? ADC_0db : ADC_11db);
}

float battery_readVolt() {
  uint32_t sum = 0;
  for (int i = 0; i < 16; i++) sum += analogReadMilliVolts(PIN_BAT_ADC);
  return (sum / 16.0f) / 1000.0f * DIV * BAT_CAL;
}

static int cellPercent(float v) {
  if (v <= CELL_V[0]) return 0;
  const int n = sizeof(CELL_V) / sizeof(CELL_V[0]);
  if (v >= CELL_V[n - 1]) return 100;
  for (int i = 1; i < n; i++) {
    if (v < CELL_V[i]) {
      float k = (v - CELL_V[i - 1]) / (CELL_V[i] - CELL_V[i - 1]);
      return (int)(CELL_PCT[i - 1] + k * (CELL_PCT[i] - CELL_PCT[i - 1]));
    }
  }
  return 100;
}

void battery_update() {
  float v = battery_readVolt();
  vFilt = (vFilt <= 0.01f) ? v : (0.8f * vFilt + 0.2f * v);
  g.vbat = vFilt;
  if (BAT_CELLS > 0 && vFilt > 1.0f) {
    g.batPct = cellPercent(vFilt / BAT_CELLS);
    // pin yếu khi < 6.4 V, có trễ 0.15 V để không bật/tắt liên tục
    if (vFilt < BAT_LOW_VOLT) g.batLow = true;
    else if (vFilt > BAT_LOW_VOLT + 0.15f) g.batLow = false;
  } else {
    g.batPct = -1;           // không có pin / chỉ đo điện áp
    g.batLow = false;
  }
}
