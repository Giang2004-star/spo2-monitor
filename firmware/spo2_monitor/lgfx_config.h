#pragma once
// =====================================================================
//  Cấu hình LovyanGFX cho shield TFT 2.4" bus 8-bit song song
//  - Hỗ trợ chip ILI9341, HX8347G (tự viết thêm, LovyanGFX không có sẵn), ST7789
//  - LCD_DRIVER_AUTO: đọc mã chip qua chân LCD_RD rồi tự chọn driver
//  Cấu hình hoàn toàn trong code -> không phải sửa file thư viện.
// =====================================================================
#define LGFX_USE_V1
#include <LovyanGFX.hpp>
#include "pins.h"
#include "config.h"

// ---------------------------------------------------------------------
//  Driver HX8347-G (ID 0x75). Chip dùng thanh ghi 8-bit đánh chỉ số:
//  mỗi byte dữ liệu ghi vào 1 thanh ghi riêng. Chuỗi khởi tạo lấy theo
//  thư viện MCUFRIEND_kbv (HX8347G_2_regValues).
// ---------------------------------------------------------------------
struct Panel_HX8347G : public lgfx::Panel_LCD {
  Panel_HX8347G() {
    _cfg.memory_width  = _cfg.panel_width  = 240;
    _cfg.memory_height = _cfg.panel_height = 320;
  }

  void setInvert(bool invert) override {
    _invert = invert;
    startWrite();
    reg(0x01, (invert ^ _cfg.invert) ? 0x0A : 0x08);   // R01: SCROLLON, INVON
    endWrite();
  }

  void setWindow(uint_fast16_t xs, uint_fast16_t ys, uint_fast16_t xe, uint_fast16_t ye) override {
    xs += _colstart; xe += _colstart;
    ys += _rowstart; ye += _rowstart;
    reg(0x02, xs >> 8); reg(0x03, xs & 0xFF);   // cột bắt đầu
    reg(0x04, xe >> 8); reg(0x05, xe & 0xFF);   // cột kết thúc
    reg(0x06, ys >> 8); reg(0x07, ys & 0xFF);   // hàng bắt đầu
    reg(0x08, ye >> 8); reg(0x09, ye & 0xFF);   // hàng kết thúc
    _bus->writeCommand(0x22, 8);                // ghi GRAM
  }

protected:
  void reg(uint8_t r, uint8_t v) {
    _bus->writeCommand(r, 8);
    _bus->writeData(v, 8);
  }

  void update_madctl(void) override {
    if (_bus == nullptr) return;
    // Giá trị R16h (MY MX MV ML BGR) theo MCUFRIEND_kbv cho 4 hướng xoay
    static constexpr uint8_t tbl[4] = {0x48, 0x28, 0x98, 0xF8};
    uint8_t v = tbl[_internal_rotation & 3];
    if (_cfg.rgb_order) v &= ~0x08;
    startWrite();
    reg(0x17, 0x05);      // 65k màu (RGB565)
    reg(0x16, v);         // hướng quét
    endWrite();
  }

  const uint8_t* getInitCommands(uint8_t listno) const override {
    static constexpr uint8_t D = CMD_INIT_DELAY;
    static constexpr uint8_t list0[] = {
      0xEA, 1, 0x00,  0xEB, 1, 0x20,           // PTBA
      0xEC, 1, 0x0C,  0xED, 1, 0xC4,           // STBA
      0xE8, 1, 0x38,  0xE9, 1, 0x10,           // OPON
      0xF1, 1, 0x01,  0xF2, 1, 0x10,
      // Gamma 2.2
      0x40, 1, 0x01,  0x41, 1, 0x00,  0x42, 1, 0x00,  0x43, 1, 0x10,  0x44, 1, 0x0E,
      0x45, 1, 0x24,  0x46, 1, 0x04,  0x47, 1, 0x50,  0x48, 1, 0x02,  0x49, 1, 0x13,
      0x4A, 1, 0x19,  0x4B, 1, 0x19,  0x4C, 1, 0x16,
      0x50, 1, 0x1B,  0x51, 1, 0x31,  0x52, 1, 0x2F,  0x53, 1, 0x3F,  0x54, 1, 0x3F,
      0x55, 1, 0x3E,  0x56, 1, 0x2F,  0x57, 1, 0x7B,  0x58, 1, 0x09,  0x59, 1, 0x06,
      0x5A, 1, 0x06,  0x5B, 1, 0x0C,  0x5C, 1, 0x1D,  0x5D, 1, 0xCC,
      // Nguồn
      0x1B, 1, 0x1B,  0x1A, 1, 0x01,  0x24, 1, 0x2F,  0x25, 1, 0x57,  0x23, 1, 0x88,
      0x18, 1, 0x34,  0x19, 1, 0x01,  0x01, 1, 0x00,
      0x1F, 1 + D, 0x88, 5,
      0x1F, 1 + D, 0x80, 3,
      0x1F, 1 + D, 0x90, 5,
      0x1F, 1 + D, 0xD0, 5,
      0x17, 1, 0x05,                           // 65k màu
      0x36, 1, 0x00,                           // SET PANEL
      0x28, 1 + D, 0x38, 40,                   // bật hiển thị
      0x28, 1, 0x3F,
      0x01, 1, 0x08,                           // chế độ thường
      0xFF, 0xFF,
    };
    return listno == 0 ? list0 : nullptr;
  }
};

// ---------------------------------------------------------------------
class LGFX : public lgfx::LGFX_Device {
  lgfx::Panel_ILI9341 _ili;
  lgfx::Panel_ST7789  _st;
  Panel_HX8347G       _hx;
  lgfx::Bus_Parallel8 _bus;   // ESP32 dùng I2S0 ở chế độ LCD

  template <class P>
  void setupPanel(P& p) {
    auto cfg = p.config();
    cfg.pin_cs   = PIN_LCD_CS;
    cfg.pin_rst  = PIN_LCD_RST;
    cfg.pin_busy = -1;
    cfg.memory_width  = 240;
    cfg.memory_height = 320;
    cfg.panel_width   = 240;
    cfg.panel_height  = 320;
    cfg.offset_x = 0;
    cfg.offset_y = 0;
    cfg.offset_rotation  = 0;
    cfg.dummy_read_pixel = 8;
    cfg.dummy_read_bits  = 1;
    cfg.readable   = true;
    cfg.invert     = LCD_INVERT;
    cfg.rgb_order  = LCD_RGB_ORDER;
    cfg.dlen_16bit = false;
    cfg.bus_shared = false;
    p.config(cfg);
    p.setBus(&_bus);
  }

  static bool hasPair(const uint8_t* b, uint8_t x, uint8_t y) {
    for (int i = 0; i < 4; i++) if (b[i] == x && b[i + 1] == y) return true;
    return false;
  }
  static bool hasByte(const uint8_t* b, uint8_t x) {
    for (int i = 0; i < 5; i++) if (b[i] == x) return true;
    return false;
  }

public:
  uint8_t idD3[5], id04[5], id00[5];   // byte đọc được từ chip (in ra Serial)

  LGFX() {
    auto cfg = _bus.config();
    cfg.freq_write = LCD_BUS_FREQ;
    cfg.pin_wr = PIN_LCD_WR;
    cfg.pin_rd = PIN_LCD_RD;
    cfg.pin_rs = PIN_LCD_RS;
    cfg.pin_d0 = PIN_LCD_D0;
    cfg.pin_d1 = PIN_LCD_D1;
    cfg.pin_d2 = PIN_LCD_D2;
    cfg.pin_d3 = PIN_LCD_D3;
    cfg.pin_d4 = PIN_LCD_D4;
    cfg.pin_d5 = PIN_LCD_D5;
    cfg.pin_d6 = PIN_LCD_D6;
    cfg.pin_d7 = PIN_LCD_D7;
    _bus.config(cfg);
    setupPanel(_ili);
    setupPanel(_st);
    setupPanel(_hx);
    setPanel(&_ili);
  }

  // Đọc mã chip, chọn driver (nếu LCD_DRIVER_AUTO) rồi khởi tạo màn.
  // Trả về tên driver đang dùng.
  const char* beginAuto() {
    setPanel(&_ili);
    initBus();
    for (int i = 0; i < 5; i++) {
      idD3[i] = (uint8_t)_ili.readCommand(0xD3, i, 1);   // ILI9341: .. 93 41
      id04[i] = (uint8_t)_ili.readCommand(0x04, i, 1);   // ST7789 : .. 85 52
      id00[i] = (uint8_t)_ili.readCommand(0x00, i, 1);   // HX8347G: 75
    }
    int drv = LCD_DRIVER;
    if (drv == LCD_DRIVER_AUTO) {
      if (hasPair(idD3, 0x93, 0x41))      drv = LCD_DRIVER_ILI9341;
      else if (hasPair(id04, 0x85, 0x52)) drv = LCD_DRIVER_ST7789;
      else if (hasByte(id00, 0x75))       drv = LCD_DRIVER_HX8347G;
      else                                drv = LCD_DRIVER_ILI9341;   // không đọc được -> mặc định
    }
    const char* name;
    switch (drv) {
      case LCD_DRIVER_HX8347G: setPanel(&_hx); name = "HX8347G"; break;
      case LCD_DRIVER_ST7789:  setPanel(&_st); name = "ST7789";  break;
      default:                 setPanel(&_ili); name = "ILI9341"; break;
    }
    init();
    return name;
  }
};
