#pragma once
#include <Arduino.h>

// Bộ lọc IIR bậc 2 (Butterworth)
struct Biquad {
  float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, z1 = 0, z2 = 0;
  void setLowPass(float fc, float fs);
  void setHighPass(float fc, float fs);
  inline float step(float x) {
    float y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    return y;
  }
};

// Đọc MAX30102, lọc sóng PPG, tính PR (dò sườn lên + tự tương quan), tỉ số R và SpO2
class PpgSensor {
public:
  typedef void (*SampleCb)(int32_t wave, uint32_t ir, uint32_t red);
  typedef void (*BeatCb)();

  bool begin();                 // true nếu thấy cảm biến
  void update();                // gọi liên tục trong loop()
  void onSample(SampleCb cb) { sampleCb_ = cb; }
  void onBeat(BeatCb cb)     { beatCb_ = cb; }

  bool ok() const      { return ok_; }
  bool finger() const  { return finger_; }
  int  bpm() const;             // 0 nếu chưa hợp lệ
  int  spo2() const;            // 0 nếu chưa hợp lệ
  float ratioR() const { return ratioR_; }
  uint32_t lastIr() const  { return lastIr_; }
  uint32_t lastRed() const { return lastRed_; }

  static const int SAMPLE_HZ = 100;   // tốc độ mẫu ra (400 sps, trung bình 4)

private:
  void processSample(uint32_t ir, uint32_t red);
  void pushMaxim(uint32_t ir, uint32_t red);
  void computeMaxim();
  void resetMeasure();
  int  readFifo();
  void detectBeat(float y);
  void computeAutocorr();

  bool ok_ = false;
  bool finger_ = false;
  uint32_t lastIr_ = 0, lastRed_ = 0;

  // lọc: EMA bỏ DC + thông dải 0.5–4 Hz
  bool  dcInit_ = false;
  float dc_ = 0;
  Biquad hp_, lp2_;
  float prevY_ = 0;

  // dò nhịp theo sườn lên (thời gian tính bằng số mẫu 100 Hz)
  uint32_t sampleN_ = 0, lastBeatN_ = 0, sinceFinger_ = 0;
  float    slopeEnv_ = 0;
  bool     armed_ = true;
  uint16_t ibi_[8] = {0};
  uint8_t  ibiN_ = 0, ibiIdx_ = 0, rejectRun_ = 0;
  float    beatBpm_ = 0;

  // tự tương quan (cửa sổ 8 s, 25 Hz)
  float    acDec_ = 0;  uint8_t acDecN_ = 0;
  float    acHr_ = 0, acQ_ = 0;

  // thuật toán Maxim (25 Hz, cửa sổ 100 mẫu = 4 s)
  uint32_t decIr_ = 0, decRed_ = 0;
  uint8_t  decN_ = 0;
  int      cnt_ = 0;
  float    maximHr_ = 0;   uint32_t maximHrMs_ = 0;
  float    spo2_ = 0;      uint32_t spo2Ms_ = 0;
  float    ratioR_ = 0;

  SampleCb sampleCb_ = nullptr;
  BeatCb   beatCb_ = nullptr;
};

extern PpgSensor ppg;
