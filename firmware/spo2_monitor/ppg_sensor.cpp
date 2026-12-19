#include "ppg_sensor.h"
#include "config.h"
#include "pins.h"
#include "app_state.h"
#include <Wire.h>
#include "MAX30105.h"        // SparkFun MAX3010x (dùng cho MAX30102)
#include "spo2_algorithm.h"  // maxim_heart_rate_and_oxygen_saturation()

PpgSensor ppg;

static MAX30105 sensor;
static const uint8_t MAX_ADDR = 0x57;

// Thuật toán Maxim chạy ở 25 Hz, cửa sổ 100 mẫu (4 s), tính lại mỗi 25 mẫu mới (1 s)
static const int MAXIM_LEN  = 100;
static const int MAXIM_STEP = 25;
static uint32_t irBuf[MAXIM_LEN];
static uint32_t redBuf[MAXIM_LEN];

static uint32_t lastSampleMs = 0;

// Hệ số lọc (100 Hz)
static const float DC_ALPHA = 0.015f;  // bỏ thành phần DC (high-pass ~0.25 Hz)
static const float BP_HP_HZ = 0.5f;    // lọc thông dải 0.5–4 Hz (30–240 BPM) bằng 2 khâu Butterworth bậc 2
static const float BP_LP_HZ = 4.0f;

// Bộ dò nhịp (đơn vị: số mẫu ở 100 Hz)
static const int   WARMUP_N     = 150;  // bỏ qua 1.5 s đầu sau khi đặt ngón (bộ lọc chưa ổn định)
static const int   IBI_MIN      = 33;   // 180 BPM
static const int   IBI_MAX      = 200;  // 30 BPM
static const float SLOPE_DECAY  = 0.992f; // đường bao độ dốc giảm dần (~0.9 s giảm một nửa)
static const float SLOPE_THRESH = 0.45f;  // nhịp = sườn lên dốc hơn 45% đường bao

// Tự tương quan: cửa sổ 8 s ở 25 Hz trên tín hiệu đã lọc
static const int   AC_LEN = 200;
static float acBuf[AC_LEN];
static int   acCnt = 0, acHead = 0;

static float medianOf(const uint16_t* v, int n) {
  uint16_t t[8];
  for (int i = 0; i < n; i++) t[i] = v[i];
  for (int i = 1; i < n; i++) {               // insertion sort (n ≤ 8)
    uint16_t k = t[i]; int j = i - 1;
    while (j >= 0 && t[j] > k) { t[j + 1] = t[j]; j--; }
    t[j + 1] = k;
  }
  return (n & 1) ? t[n / 2] : 0.5f * (t[n / 2 - 1] + t[n / 2]);
}

void Biquad::setLowPass(float fc, float fs) {
  float K = tanf(PI * fc / fs), Q = 0.7071f, nrm = 1.0f / (1 + K / Q + K * K);
  b0 = K * K * nrm; b1 = 2 * b0; b2 = b0;
  a1 = 2 * (K * K - 1) * nrm; a2 = (1 - K / Q + K * K) * nrm;
  z1 = z2 = 0;
}
void Biquad::setHighPass(float fc, float fs) {
  float K = tanf(PI * fc / fs), Q = 0.7071f, nrm = 1.0f / (1 + K / Q + K * K);
  b0 = nrm; b1 = -2 * nrm; b2 = nrm;
  a1 = 2 * (K * K - 1) * nrm; a2 = (1 - K / Q + K * K) * nrm;
  z1 = z2 = 0;
}

static uint8_t rd8(uint8_t reg) {
  Wire.beginTransmission(MAX_ADDR);
  Wire.write(reg);
  Wire.endTransmission(false);
  if (Wire.requestFrom((uint16_t)MAX_ADDR, (size_t)1, true) != 1) return 0;
  return Wire.read();
}

// Giải phóng bus I2C khi bị treo (cảm biến giữ SDA ở mức 0 sau khi ESP32 reset giữa chừng)
// đồng thời in mức logic SDA/SCL để chẩn đoán: cả hai = 0 thường là module mất nguồn hoặc chập.
static bool wireStarted = false;
static void i2cBusRecover() {
  if (wireStarted) { Wire.end(); wireStarted = false; }
  pinMode(PIN_I2C_SDA, INPUT_PULLUP);
  pinMode(PIN_I2C_SCL, INPUT_PULLUP);
  delayMicroseconds(20);
  int sda = digitalRead(PIN_I2C_SDA), scl = digitalRead(PIN_I2C_SCL);
  if (sda == HIGH && scl == HIGH) return;            // bus rảnh – bình thường
  Serial.printf("# I2C bat thuong: SDA=%d SCL=%d -> thu giai phong bus\n", sda, scl);
  pinMode(PIN_I2C_SCL, OUTPUT_OPEN_DRAIN);
  for (int i = 0; i < 16 && digitalRead(PIN_I2C_SDA) == LOW; i++) {
    digitalWrite(PIN_I2C_SCL, LOW);  delayMicroseconds(5);
    digitalWrite(PIN_I2C_SCL, HIGH); delayMicroseconds(5);
  }
  pinMode(PIN_I2C_SDA, OUTPUT_OPEN_DRAIN);           // tạo điều kiện STOP
  digitalWrite(PIN_I2C_SDA, LOW);  delayMicroseconds(5);
  digitalWrite(PIN_I2C_SCL, HIGH); delayMicroseconds(5);
  digitalWrite(PIN_I2C_SDA, HIGH); delayMicroseconds(5);
  pinMode(PIN_I2C_SDA, INPUT_PULLUP);
  pinMode(PIN_I2C_SCL, INPUT_PULLUP);
}

bool PpgSensor::begin() {
  i2cBusRecover();
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  wireStarted = true;
  Wire.setClock(100000);

  // quét I2C mỗi lần khởi tạo (lúc khởi động và mỗi lần thử lại 3 s) để dễ debug
  Serial.print("# I2C tim thay:");
  for (uint8_t a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) Serial.printf(" 0x%02X", a);
  }
  Serial.println("  (MAX30102 = 0x57)");

  if (!sensor.begin(Wire, I2C_SPEED_STANDARD)) {
    Serial.println("# begin(): MAX30102 khong tra loi");
    ok_ = false;
    return false;
  }
  // ledPower, sampleAverage, ledMode(2 = Red+IR), sampleRate, pulseWidth, adcRange
  // 400 sps / trung bình 4  => 100 mẫu/s ra FIFO
  sensor.setup(MAX_LED_POWER, 4, 2, 400, 411, 4096);

  hp_.setHighPass(BP_HP_HZ, SAMPLE_HZ);
  lp2_.setLowPass(BP_LP_HZ, SAMPLE_HZ);
  ok_ = true;
  Serial.println("# begin(): MAX30102 OK");
  finger_ = false;
  dcInit_ = false;
  resetMeasure();
  lastSampleMs = millis();
  return true;
}

// Đọc thẳng FIFO của MAX30102 (32 mẫu ≈ 320 ms đệm) -> không mất mẫu khi LCD/WiFi bận
int PpgSensor::readFifo() {
  uint8_t wr = rd8(0x04) & 0x1F;   // FIFO_WR_PTR
  uint8_t rp = rd8(0x06) & 0x1F;   // FIFO_RD_PTR
  int n = (wr - rp) & 0x1F;
  if (n == 0) {
    if (rd8(0x05) == 0) return 0;  // OVF_COUNTER = 0 -> FIFO rỗng
    n = 32;                        // FIFO đầy / đã tràn
  }

  int done = 0;
  while (n > 0) {
    int chunk = n > 8 ? 8 : n;     // 8 mẫu x 6 byte = 48 byte / lần đọc
    size_t bytes = (size_t)chunk * 6;
    Wire.beginTransmission(MAX_ADDR);
    Wire.write(0x07);              // FIFO_DATA
    Wire.endTransmission(false);
    if (Wire.requestFrom((uint16_t)MAX_ADDR, bytes, true) != bytes) return done;
    for (int i = 0; i < chunk; i++) {
      uint8_t b[6];
      for (int j = 0; j < 6; j++) b[j] = (uint8_t)Wire.read();
      uint32_t red = (((uint32_t)b[0] << 16) | ((uint32_t)b[1] << 8) | b[2]) & 0x3FFFF;
      uint32_t ir  = (((uint32_t)b[3] << 16) | ((uint32_t)b[4] << 8) | b[5]) & 0x3FFFF;
      processSample(ir, red);
    }
    n -= chunk;
    done += chunk;
  }
  return done;
}

void PpgSensor::update() {
  if (!ok_) return;
  if (readFifo() > 0) {
    lastSampleMs = millis();
  } else if (millis() - lastSampleMs > 1500) {
    // ---- in chẩn đoán trước khi báo mất cảm biến ----
    Serial.printf("# MAT DU LIEU: PART=0x%02X MODE=0x%02X SPO2CFG=0x%02X "
                  "LED=0x%02X/0x%02X WR=%u RD=%u OVF=%u INT1=0x%02X\n",
                  rd8(0xFF), rd8(0x09), rd8(0x0A), rd8(0x0C), rd8(0x0D),
                  rd8(0x04), rd8(0x06), rd8(0x05), rd8(0x00));
    ok_ = false;                   // mất cảm biến (lỏng dây...) -> loop() sẽ thử begin() lại
    finger_ = false;
    resetMeasure();
  }
}

void PpgSensor::resetMeasure() {
  cnt_ = 0;
  decIr_ = decRed_ = 0;
  decN_ = 0;
  maximHr_ = 0;  maximHrMs_ = 0;
  spo2_ = 0;     spo2Ms_ = 0;
  ratioR_ = 0;
  ibiN_ = ibiIdx_ = 0;
  rejectRun_ = 0;
  beatBpm_ = 0;
  lastBeatN_ = 0;
  sinceFinger_ = 0;
  slopeEnv_ = 0;
  armed_ = true;
  prevY_ = 0;
  acHr_ = 0; acQ_ = 0;
  hp_.z1 = hp_.z2 = lp2_.z1 = lp2_.z2 = 0;
  acCnt = acHead = 0;
  acDec_ = 0; acDecN_ = 0;
}

void PpgSensor::processSample(uint32_t ir, uint32_t red) {
  lastIr_ = ir;
  lastRed_ = red;

  // --- phát hiện ngón tay (có trễ để không nhấp nháy) ---
  bool f = finger_ ? (ir > (uint32_t)(FINGER_IR_THRESHOLD * 0.8f)) : (ir > FINGER_IR_THRESHOLD);
  if (f != finger_) {
    finger_ = f;
    resetMeasure();
    dc_ = (float)ir;
    prevY_ = 0;
    dcInit_ = true;
  }

  // --- lọc: bỏ DC (EMA) rồi thông dải 0.5–4 Hz; đảo dấu để đỉnh tâm thu hướng lên ---
  if (!dcInit_) { dc_ = (float)ir; dcInit_ = true; }
  dc_ += DC_ALPHA * ((float)ir - dc_);
  float y = finger_ ? -lp2_.step(hp_.step((float)ir - dc_)) : 0.0f;
  int32_t wave = (int32_t)y;
  sampleN_++;

  if (finger_) {
    sinceFinger_++;
    detectBeat(y);
    // giảm tốc 100 -> 25 Hz cho tự tương quan
    acDec_ += y;
    if (++acDecN_ >= 4) {
      acBuf[acHead] = acDec_ * 0.25f;
      acHead = (acHead + 1) % AC_LEN;
      if (acCnt < AC_LEN) acCnt++;
      acDec_ = 0; acDecN_ = 0;
    }
  }
  prevY_ = y;

  // --- giảm tốc 100 Hz -> 25 Hz cho thuật toán Maxim ---
  if (finger_) {
    decIr_ += ir;
    decRed_ += red;
    if (++decN_ >= 4) {
      pushMaxim(decIr_ / 4, decRed_ / 4);
      decIr_ = decRed_ = 0;
      decN_ = 0;
    }
  }

  if (sampleCb_) sampleCb_(wave, ir, red);
}

// Dò nhịp theo sườn lên của sóng tâm thu: sườn lên là đoạn dốc nhất của một nhịp,
// còn khấc dicrotic (sóng phụ) dốc ít hơn nhiều -> không bị đếm 2 lần.
// Thời gian tính bằng số mẫu (FIFO trả về theo lô nên không dùng millis()).
void PpgSensor::detectBeat(float y) {
  float d = y - prevY_;
  slopeEnv_ *= SLOPE_DECAY;
  if (d > slopeEnv_) slopeEnv_ = d;
  if (sinceFinger_ < WARMUP_N) return;

  if (!armed_) {                       // chờ sóng đi xuống (qua đỉnh) mới cho dò nhịp kế tiếp
    if (d < 0) armed_ = true;
    return;
  }
  int refractory = IBI_MIN;
  if (ibiN_ >= 3) {
    int r = (int)(0.6f * medianOf(ibi_, ibiN_));
    if (r > refractory) refractory = r;
  }
  if (d < SLOPE_THRESH * slopeEnv_ || slopeEnv_ < 1.0f) return;
  if (lastBeatN_ && (int)(sampleN_ - lastBeatN_) < refractory) return;

  armed_ = false;
  uint32_t ibi = lastBeatN_ ? sampleN_ - lastBeatN_ : 0;
  if (ibi == 0 || ibi > IBI_MAX * 2) {           // nhịp đầu tiên / mất tín hiệu lâu
    lastBeatN_ = sampleN_;
    return;
  }
  if (ibi >= IBI_MIN && ibi <= IBI_MAX) {
    float med = ibiN_ >= 3 ? medianOf(ibi_, ibiN_) : 0;
    bool ok = med == 0 || fabsf(ibi - med) < 0.3f * med;
    if (!ok && ibi < 0.7f * med) {               // nhịp giả (sóng phụ / nhiễu) -> bỏ, giữ mốc cũ
      if (++rejectRun_ >= 6) { ibiN_ = 0; rejectRun_ = 0; }
      return;
    }
    if (ok) {
      ibi_[ibiIdx_] = (uint16_t)ibi;
      ibiIdx_ = (ibiIdx_ + 1) % 8;
      if (ibiN_ < 8) ibiN_++;
      rejectRun_ = 0;
      if (ibiN_ >= 3) {
        float b = 60.0f * SAMPLE_HZ / medianOf(ibi_, ibiN_);
        beatBpm_ = beatBpm_ > 0 ? 0.7f * beatBpm_ + 0.3f * b : b;
      }
      if (beatCb_) beatCb_();
    } else if (++rejectRun_ >= 6) {               // nhịp thay đổi thật (vd. sau vận động) -> học lại
      ibiN_ = 0; rejectRun_ = 0;
    }
  }
  lastBeatN_ = sampleN_;
}

// Nhịp theo tự tương quan trên 8 s tín hiệu đã lọc (25 Hz). Chọn trễ nhỏ nhất có hệ số
// tương quan ≥ 85% đỉnh lớn nhất để không nhầm sang bội số (nửa nhịp).
void PpgSensor::computeAutocorr() {
  acHr_ = 0; acQ_ = 0;
  if (acCnt < 125) return;                        // cần ≥ 5 s
  const int n = acCnt;
  static float x[AC_LEN];
  float mean = 0;
  for (int i = 0; i < n; i++) { x[i] = acBuf[(acHead - n + i + AC_LEN) % AC_LEN]; mean += x[i]; }
  mean /= n;
  float e0 = 0;
  for (int i = 0; i < n; i++) { x[i] -= mean; e0 += x[i] * x[i]; }
  if (e0 <= 0) return;
  const int LMIN = 8, LMAX = 50;                  // 187 .. 30 BPM
  float r[LMAX + 2];
  float rmax = 0;
  for (int L = LMIN - 1; L <= LMAX + 1; L++) {
    float s = 0;
    for (int i = 0; i + L < n; i++) s += x[i] * x[i + L];
    r[L] = s / e0 * n / (n - L);
    if (L >= LMIN && L <= LMAX && r[L] > rmax) rmax = r[L];
  }
  if (rmax < 0.3f) return;
  for (int L = LMIN; L <= LMAX; L++) {
    if (r[L] >= 0.85f * rmax && r[L] >= r[L - 1] && r[L] >= r[L + 1]) {
      float den = r[L - 1] - 2 * r[L] + r[L + 1];   // nội suy parabol quanh đỉnh
      float off = den != 0 ? 0.5f * (r[L - 1] - r[L + 1]) / den : 0;
      acHr_ = 60.0f * 25.0f / (L + off);
      acQ_ = r[L];
      return;
    }
  }
}

void PpgSensor::pushMaxim(uint32_t ir, uint32_t red) {
  irBuf[cnt_]  = ir;
  redBuf[cnt_] = red;
  cnt_++;
  if (cnt_ >= MAXIM_LEN) {
    computeMaxim();
    // giữ lại 75 mẫu cuối, chờ 25 mẫu mới
    memmove(irBuf,  irBuf  + MAXIM_STEP, (MAXIM_LEN - MAXIM_STEP) * sizeof(uint32_t));
    memmove(redBuf, redBuf + MAXIM_STEP, (MAXIM_LEN - MAXIM_STEP) * sizeof(uint32_t));
    cnt_ = MAXIM_LEN - MAXIM_STEP;
  }
}

// AC/DC của 1 kênh: bỏ xu hướng tuyến tính (trôi nền) rồi lấy biên độ đỉnh-đỉnh
static void acDc(const uint32_t* x, int n, float& ac, float& dc) {
  double sx = 0, si = 0, sii = 0, sxi = 0;
  for (int i = 0; i < n; i++) {
    sx += x[i];
    si += i;
    sii += (double)i * i;
    sxi += (double)i * x[i];
  }
  double den = n * sii - si * si;
  double b = den != 0 ? (n * sxi - si * sx) / den : 0;
  double a = (sx - b * si) / n;
  double mn = 1e30, mx = -1e30;
  for (int i = 0; i < n; i++) {
    double r = x[i] - (a + b * i);
    if (r < mn) mn = r;
    if (r > mx) mx = r;
  }
  ac = (float)(mx - mn);
  dc = (float)(sx / n);
}

void PpgSensor::computeMaxim() {
  computeAutocorr();
  int32_t spo2, hr;
  int8_t spo2Valid, hrValid;
  maxim_heart_rate_and_oxygen_saturation(irBuf, MAXIM_LEN, redBuf, &spo2, &spo2Valid, &hr, &hrValid);
  uint32_t now = millis();

  if (hrValid && hr >= 30 && hr <= 220) {
    maximHr_ = (maximHr_ > 0) ? (0.6f * maximHr_ + 0.4f * hr) : (float)hr;
    maximHrMs_ = now;
  }
#if !SPO2_USE_LINEAR
  if (spo2Valid && spo2 >= 70 && spo2 <= 100) {
    spo2_ = (spo2_ > 0) ? (0.7f * spo2_ + 0.3f * spo2) : (float)spo2;
    spo2Ms_ = now;
  }
#else
  (void)spo2; (void)spo2Valid;
#endif

  // Tỉ số R = (AC/DC)đỏ / (AC/DC)hồng ngoại trên cửa sổ 4 s
  float irAC, irDC, rAC, rDC;
  acDc(irBuf, MAXIM_LEN, irAC, irDC);
  acDc(redBuf, MAXIM_LEN, rAC, rDC);
  if (irAC <= 0 || irDC <= 0 || rDC <= 0) return;
  float pi = irAC / irDC;                  // chỉ số tưới máu (perfusion index)
  float r  = (rAC / rDC) / pi;
  if (pi < 0.001f || r < 0.2f || r > 3.0f) return;   // tín hiệu kém -> bỏ qua
  ratioR_ = (ratioR_ > 0) ? (0.7f * ratioR_ + 0.3f * r) : r;

#if SPO2_USE_LINEAR
  // SpO2 hiệu chuẩn bằng hồi quy tuyến tính: SpO2 = A + B·R
  // (A, B mặc định trong config.h, cập nhật từ tab "Hiệu chuẩn SpO2" trên web, lưu flash)
  float s = gCfg.spo2A + gCfg.spo2B * ratioR_;
  if (s > 100) s = 100;
  if (s >= 70) {
    spo2_ = s;
    spo2Ms_ = now;
  }
#endif
}

int PpgSensor::bpm() const {
  if (!finger_) return 0;
#if BPM_FROM_MAXIM
  uint32_t now = millis();
  if (maximHr_ > 0 && now - maximHrMs_ < 6000) return (int)lroundf(maximHr_);
  return 0;
#else
  bool beatOk = beatBpm_ > 0 && (sampleN_ - lastBeatN_) < 300;
  bool acOk = acHr_ > 0 && acQ_ >= 0.5f;
  if (beatOk && acOk && fabsf(beatBpm_ - acHr_) > 0.2f * acHr_) {
    return (int)lroundf(acHr_);     // 2 cách lệch nhau nhiều -> tin tự tương quan (thường do đếm thừa/thiếu nhịp)
  }
  if (beatOk) return (int)lroundf(beatBpm_);
  if (acOk) return (int)lroundf(acHr_);
  return 0;
#endif
}

int PpgSensor::spo2() const {
  if (!finger_) return 0;
  if (spo2_ > 0 && millis() - spo2Ms_ < 6000) return (int)lroundf(spo2_);
  return 0;
}
