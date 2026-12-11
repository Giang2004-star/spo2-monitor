#include "display_ui.h"
#include "lgfx_config.h"
#include "app_state.h"
#include "alarm.h"
#include "config.h"

static LGFX lcd;
static LGFX_Sprite valSpr(&lcd);   // sprite vẽ số lớn -> không nhấp nháy

// Màu RGB565
static constexpr uint16_t C_BG     = 0x0000;
static constexpr uint16_t C_BAR    = 0x18E3;  // xám đậm
static constexpr uint16_t C_LINE   = 0x39E7;
static constexpr uint16_t C_TEXT   = 0xFFFF;
static constexpr uint16_t C_DIM    = 0x8410;
static constexpr uint16_t C_RED    = 0xF800;
static constexpr uint16_t C_PINK   = 0xFB2C;
static constexpr uint16_t C_GREEN  = 0x07E0;
static constexpr uint16_t C_CYAN   = 0x07FF;
static constexpr uint16_t C_YELLOW = 0xFFE0;
static constexpr uint16_t C_ORANGE = 0xFD20;
static constexpr uint16_t C_DKRED  = 0x7800;
static constexpr uint16_t C_DKGRN  = 0x0320;

// Bố cục 320 x 240 (nằm ngang)
static const int BAR_H = 22;
static const int VAL_Y = 54;
static const int ST_Y = 124, ST_H = 19;
static const int WX = 0, WY = 145, WW = 320, WH = 95;

static int splashY = 64;

// ---------------------------------------------------------------------
void ui_begin() {
  // Đọc mã chip LCD, tự chọn driver ILI9341 / HX8347G / ST7789 rồi khởi tạo
  const char* guess = lcd.beginAuto();
  lcd.setRotation(LCD_ROTATION);
  lcd.fillScreen(C_BG);
  Serial.printf("# LCD 0xD3: %02X %02X %02X %02X %02X | 0x04: %02X %02X %02X %02X %02X | 0x00: %02X %02X %02X %02X %02X -> %s\n",
                lcd.idD3[0], lcd.idD3[1], lcd.idD3[2], lcd.idD3[3], lcd.idD3[4],
                lcd.id04[0], lcd.id04[1], lcd.id04[2], lcd.id04[3], lcd.id04[4],
                lcd.id00[0], lcd.id00[1], lcd.id00[2], lcd.id00[3], lcd.id00[4], guess);

  valSpr.setColorDepth(16);
  valSpr.createSprite(150, 52);

  // màn hình khởi động
  lcd.setFont(&fonts::Font4);
  lcd.setTextColor(C_CYAN, C_BG);
  const char* t = "SpO2 MONITOR";
  lcd.drawString(t, (lcd.width() - lcd.textWidth(t)) / 2, 14);
  lcd.setFont(&fonts::Font2);
  lcd.setTextColor(C_DIM, C_BG);
  const char* s = "ESP32 + MAX30102  |  SpO2 & nhip mach";
  lcd.drawString(s, (lcd.width() - lcd.textWidth(s)) / 2, 42);
  char buf[48];
  snprintf(buf, sizeof buf, "LCD: %s", guess);
  ui_splash(buf);
}

void ui_splash(const char* line) {
  lcd.setFont(&fonts::Font2);
  lcd.setTextColor(C_TEXT, C_BG);
  if (splashY > 220) { lcd.fillRect(0, 64, 320, 176, C_BG); splashY = 64; }
  lcd.drawString(line, 10, splashY);
  splashY += 18;
}

// ---------------------------------------------------------------------
static int  cBpm = -2, cSpo2 = -2, cBat = -2;
static uint16_t cBpmCol = 0, cSpo2Col = 0;
static float cV = -1, cR = -1;
static char cStatus[64] = "#", cNet[64] = "#";
static uint16_t cStatusBg = 1;
static int cSrv = -1;
static bool heartOn = false;
static uint32_t heartMs = 0, lastDraw = 0;

static void drawHeart(bool on) {
  lcd.fillCircle(146, 34, 6, on ? C_RED : C_BG);
  if (!on) lcd.drawCircle(146, 34, 6, C_LINE);
}

void ui_drawMain() {
  lcd.fillScreen(C_BG);
  lcd.fillRect(0, 0, 320, BAR_H, C_BAR);
  lcd.setFont(&fonts::Font2);
  lcd.setTextColor(C_TEXT, C_BAR);
  lcd.drawString("SpO2", 4, 3);

  lcd.drawFastVLine(160, BAR_H + 2, ST_Y - BAR_H - 4, C_LINE);
  lcd.drawFastHLine(0, ST_Y - 2, 320, C_LINE);
  lcd.drawFastHLine(0, WY - 1, 320, C_LINE);

  lcd.setTextColor(C_PINK, C_BG);
  lcd.drawString("NHIP MACH PR (BPM)", 8, 27);
  lcd.setTextColor(C_CYAN, C_BG);
  lcd.drawString("SpO2  (%)", 168, 27);
  drawHeart(false);

  // bắt buộc vẽ lại toàn bộ ở lần update tới
  cBpm = cSpo2 = cBat = -2;
  cV = cR = -1;
  cStatus[0] = cNet[0] = '#';
  cSrv = -1;
}

static void drawValue(int x, int val, uint16_t color) {
  valSpr.fillScreen(C_BG);
  valSpr.setFont(&fonts::Font7);
  valSpr.setTextColor(color, C_BG);
  char s[8];
  if (val > 0) snprintf(s, sizeof s, "%d", val);
  else strcpy(s, "--");
  valSpr.drawString(s, (150 - valSpr.textWidth(s)) / 2, 2);
  valSpr.pushSprite(x, VAL_Y);
}

static void drawBattery() {
  const int x = 290, y = 5, w = 24, h = 12;
  lcd.fillRect(220, 0, 100, BAR_H, C_BAR);
  lcd.drawRect(x, y, w, h, C_TEXT);
  lcd.fillRect(x + w, y + 3, 3, h - 6, C_TEXT);
  char s[16];
  if (g.batPct >= 0) {
    int pct = g.batPct;
    uint16_t col = g.batLow ? C_RED : (pct < 40 ? C_YELLOW : C_GREEN);
    lcd.fillRect(x + 2, y + 2, (w - 4) * pct / 100, h - 4, col);
    snprintf(s, sizeof s, "%d%%", pct);
  } else if (g.vbat < 1.0f) {
    strcpy(s, "USB");              // công tắc tắt, chạy bằng cáp USB
  } else {
    snprintf(s, sizeof s, "%.1fV", (float)g.vbat);
  }
  lcd.setFont(&fonts::Font2);
  lcd.setTextColor(C_TEXT, C_BAR);
  lcd.drawString(s, x - 4 - lcd.textWidth(s), 3);
}

void ui_update() {
  uint32_t now = millis();
  if (heartOn && now - heartMs > 120) { drawHeart(false); heartOn = false; }
  if (now - lastDraw < 250) return;
  lastDraw = now;

  uint8_t af = g.alarmFlags;
  bool vital = af & (AL_BPM_LOW | AL_BPM_HIGH | AL_SPO2_LOW);

  // --- số BPM / SpO2 ---
  int bpm = g.bpm;
  uint16_t bc = (af & (AL_BPM_LOW | AL_BPM_HIGH)) ? C_RED : C_TEXT;
  if (bpm != cBpm || bc != cBpmCol) { drawValue(5, bpm, bc); cBpm = bpm; cBpmCol = bc; }

  int sp = g.spo2;
  uint16_t sc = (af & AL_SPO2_LOW) ? C_RED : C_TEXT;
  if (sp != cSpo2 || sc != cSpo2Col) { drawValue(165, sp, sc); cSpo2 = sp; cSpo2Col = sc; }

  float r = g.ratioR;
  if (fabsf(r - cR) > 0.005f) {
    cR = r;
    lcd.setFont(&fonts::Font2);
    lcd.setTextColor(C_DIM, C_BG);
    lcd.fillRect(250, 27, 66, 16, C_BG);
    if (r > 0) {
      char s[16];
      snprintf(s, sizeof s, "R=%.2f", r);
      lcd.drawString(s, 314 - lcd.textWidth(s), 27);
    }
  }

  // --- dòng trạng thái ---
  char st[64];
  uint16_t bg = C_BG, fg = C_TEXT;
  if (!g.sensorOk) {
    strcpy(st, "Khong thay MAX30102 - kiem tra day");
    bg = C_DKRED;
  } else if (vital) {
    snprintf(st, sizeof st, "%s%s", alarm_text(), g.mute ? " (da tat coi)" : "");
    bg = C_RED;
  } else if (!g.finger) {
    strcpy(st, "Dat ngon tay len cam bien");
    fg = C_YELLOW;
  } else if (g.bpm == 0 || g.spo2 == 0) {
    strcpy(st, "Dang do... giu yen ngon tay");
    fg = C_CYAN;
  } else {
    strcpy(st, "Binh thuong");
    bg = C_DKGRN;
  }
  if (strcmp(st, cStatus) != 0 || bg != cStatusBg) {
    strcpy(cStatus, st);
    cStatusBg = bg;
    lcd.fillRect(0, ST_Y, 320, ST_H, bg);
    lcd.setFont(&fonts::Font2);
    lcd.setTextColor(fg, bg);
    lcd.drawString(st, (320 - lcd.textWidth(st)) / 2, ST_Y + 2);
  }

  // --- mạng ---
  char net[64];
  if (g.wifiSta) snprintf(net, sizeof net, "WiFi %s", g.ip);
  else           snprintf(net, sizeof net, "AP %s", g.apSsid);   // tên WiFi riêng để điện thoại dò; web: 192.168.4.1
  if (g.wsClients > 0) {
    size_t l = strlen(net);
    snprintf(net + l, sizeof(net) - l, " [%d]", (int)g.wsClients);
  }
  if (strcmp(net, cNet) != 0) {
    strcpy(cNet, net);
    lcd.fillRect(56, 0, 152, BAR_H, C_BAR);
    lcd.setFont(&fonts::Font2);
    lcd.setTextColor(g.wifiSta ? C_GREEN : C_YELLOW, C_BAR);
    lcd.setClipRect(56, 0, 152, BAR_H);
    lcd.drawString(net, 58, 3);
    lcd.clearClipRect();
    cSrv = -1;
  }
#if SERVER_ENABLE
  int srv = g.serverConn ? 1 : 0;
  if (srv != cSrv) {
    cSrv = srv;
    lcd.fillCircle(213, 11, 4, srv ? C_GREEN : C_LINE);   // chấm xanh = đã nối server Node.js
  }
#endif

  // --- pin ---
  if (g.batPct != cBat || fabsf(g.vbat - cV) > 0.05f) {
    cBat = g.batPct;
    cV = g.vbat;
    drawBattery();
  }
}

void ui_beat() {
  drawHeart(true);
  heartOn = true;
  heartMs = millis();
}

// ---------------------------------------------------------------------
// Sóng PPG kiểu máy monitor: quét từ trái sang phải, xoá phía trước
static int wx = 0, prevY = -1;
static float wmin = -50, wmax = 50;
static uint8_t wdiv = 0;

void ui_pushSample(int32_t v) {
  if (++wdiv < 2) return;          // vẽ 50 điểm/s -> 320 px ≈ 6.4 s
  wdiv = 0;

  float fv = (float)v;
  if (fv > wmax) wmax = fv;
  if (fv < wmin) wmin = fv;
  float span = wmax - wmin;
  wmax -= span * 0.003f;           // tự co thang chậm
  wmin += span * 0.003f;
  if (wmax - wmin < 60) { float c = (wmax + wmin) / 2; wmax = c + 30; wmin = c - 30; }

  int y = WY + WH - 3 - (int)((fv - wmin) * (WH - 6) / (wmax - wmin));
  if (y < WY + 1) y = WY + 1;
  if (y > WY + WH - 2) y = WY + WH - 2;

  int ew = (WW - wx) < 8 ? (WW - wx) : 8;
  lcd.fillRect(WX + wx, WY, ew, WH, C_BG);
  if (ew < 8) lcd.fillRect(WX, WY, 8 - ew, WH, C_BG);

  uint16_t col = g.finger ? C_GREEN : C_LINE;
  if (prevY >= 0 && wx > 0) {
    lcd.drawLine(WX + wx - 1, prevY, WX + wx, y, col);
    lcd.drawLine(WX + wx - 1, prevY + 1, WX + wx, y + 1, col);   // nét dày 2px
  } else {
    lcd.drawFastVLine(WX + wx, y, 2, col);
  }
  prevY = y;
  if (++wx >= WW) wx = 0;
}
