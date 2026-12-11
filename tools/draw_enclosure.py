#!/usr/bin/env python3
"""
Vẽ bản vẽ ƯỚC LƯỢNG hộp in 3D cho máy đo SpO2 (ESP32 + MAX30102 + TFT 2.4").
Kích thước lấy từ ảnh PCB (thước tham chiếu: board ESP32 DevKit 55 x 28 mm, pin 18650 dài 65 mm).
Xuất: docs/enclosure_drawing.png  (mở bằng Paint được)
    python tools/draw_enclosure.py
"""
import os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Rectangle, Circle, Ellipse, Polygon
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "enclosure_drawing.png")

# ------------------------------------------------------------------ thông số (mm)
T = 2.5                      # thành hộp / mặt nắp / đáy
PCB_W, PCB_D = 124.0, 100.0  # PCB đo thật
CL_L, CL_R, CL_B, CL_F = 6.5, 6.5, 12.0, 5.0   # khe hở PCB -> thành (trái, phải, sau, trước)
W = round(T + CL_L + PCB_W + CL_R + T)          # 126
D = round(T + CL_B + PCB_D + CL_F + T)          # 112
H_BASE, H_LID = 28.5, 25.5
H = H_BASE + H_LID                               # 47
PX, PY = T + CL_L, T + CL_B                      # gốc PCB trong hệ toạ độ hộp
Z_PCB = 26.0                                     # mặt dưới PCB
Z_PCB_TOP = Z_PCB + 1.6
R_CORNER = 5.0
POST = [(5.5, 5.5), (W - 5.5, 5.5), (5.5, D - 5.5), (W - 5.5, D - 5.5)]   # trụ vít M3


def P(x, y):                 # toạ độ trên PCB -> toạ độ hộp
    return (PX + x, PY + y)


# Linh kiện (toạ độ PCB, ước lượng từ ảnh)
SCREEN_C = P(41.8, 69.35); SCREEN_WIN = (51, 39)
LCD_BOARD = (P(9.0, 42.7), (68.6, 53.3))
SENSOR = P(106.0, 4.0)
MAX_MOD = (P(99.0, -2.0), (14.0, 14.0))
POCKET_C = (SENSOR[0] - 3.0, SENSOR[1]); POCKET = (26, 16)
LED = P(15.2, 27.9)
BUZ = P(101.1, 25.3)
LM = (P(38.4, 0.0), (45.7, 25.3))
C1 = P(88.7, 9.5)
ESP = (P(84.5, 44.0), (28.0, 53.0))
USB_X, USB_Z = P(98.5, 0)[0], 39.2
EN, BOOT = P(90.1, 93.2), P(106.9, 93.2)
PWR1, SW1 = P(4.5, 4.0), P(4.7, 20.9)
BAT = ((W / 2 - 38.5, 40.0), (77, 41))           # đế pin 2x18650 nằm dưới PCB
SW_Y, SW_Z = PY + 21.0, 14.0                          # công tắc gạt trên thành trái
PILLARS = [P(3, 3), P(PCB_W - 3, 3), P(3, PCB_D - 3), P(PCB_W - 3, PCB_D - 3)]
VENTS = [(LM[0][0] + 8, LM[0][1] + 4.5 + i * 3.5) for i in range(5)]   # 5 khe 30 x 2

C_BOX, C_CUT, C_HID, C_DIM = "#1f3b73", "#d9480f", "#8a94a6", "#2b8a3e"

# ------------------------------------------------------------------ tiện ích vẽ
def rrect(ax, x, y, w, h, r=0, **kw):
    ax.add_patch(FancyBboxPatch((x + r, y + r), w - 2 * r, h - 2 * r, boxstyle=f"round,pad={r}", **kw))


def dim(ax, a, b, off, text, vertical=False, fs=10, color=C_DIM):
    """đường kích thước giữa a và b (toạ độ trục), lệch 'off' theo pháp tuyến"""
    (x1, y1), (x2, y2) = a, b
    if vertical:
        xo = x1 + off
        ax.plot([x1, xo + np.sign(off) * 1.5], [y1, y1], color=color, lw=0.7)
        ax.plot([x2, xo + np.sign(off) * 1.5], [y2, y2], color=color, lw=0.7)
        ax.annotate("", (xo, y1), (xo, y2), arrowprops=dict(arrowstyle="<|-|>", color=color, lw=0.9, shrinkA=0, shrinkB=0, mutation_scale=9))
        ax.text(xo + np.sign(off) * 1.2, (y1 + y2) / 2, text, rotation=90, va="center",
                ha="left" if off > 0 else "right", fontsize=fs, color=color)
    else:
        yo = y1 + off
        ax.plot([x1, x1], [y1, yo + np.sign(off) * 1.5], color=color, lw=0.7)
        ax.plot([x2, x2], [y2, yo + np.sign(off) * 1.5], color=color, lw=0.7)
        ax.annotate("", (x1, yo), (x2, yo), arrowprops=dict(arrowstyle="<|-|>", color=color, lw=0.9, shrinkA=0, shrinkB=0, mutation_scale=9))
        ax.text((x1 + x2) / 2, yo + np.sign(off) * 1.2, text, ha="center",
                va="bottom" if off > 0 else "top", fontsize=fs, color=color)


def tag(ax, xy, n, dx=8, dy=8, fs=11):
    x, y = xy
    ax.annotate(str(n), xy=(x, y), xytext=(x + dx, y + dy), fontsize=fs, fontweight="bold", color="white",
                ha="center", va="center",
                bbox=dict(boxstyle="circle,pad=0.25", fc=C_CUT, ec="none"),
                arrowprops=dict(arrowstyle="-", color=C_CUT, lw=1))


def setup(ax, title, xlim, ylim):
    ax.set_aspect("equal")
    ax.set_xlim(*xlim)
    ax.set_ylim(*ylim)
    ax.axis("off")
    ax.set_title(title, fontsize=14, fontweight="bold", loc="left", color="#222")


# ================================================================== FIGURE
fig = plt.figure(figsize=(26, 17), dpi=140)
fig.patch.set_facecolor("white")
gs = fig.add_gridspec(3, 4, height_ratios=[1.15, 1.0, 0.9], width_ratios=[1.25, 1.0, 0.95, 0.95],
                      left=0.02, right=0.99, top=0.93, bottom=0.03, wspace=0.08, hspace=0.18)
fig.text(0.02, 0.965, "HỘP IN 3D – MÁY ĐO SpO₂ & NHỊP MẠCH (ESP32 + MAX30102 + TFT 2.4\")",
         fontsize=24, fontweight="bold", color=C_BOX)
fig.text(0.02, 0.945, f"PCB 124×100 đo thật, vị trí linh kiện tính từ ảnh  ·  Đơn vị: mm  ·  Kích thước ngoài {W} × {D} × {H:.0f}  ·  "
         "Đo lại PCB và linh kiện thật trước khi in", fontsize=14, color="#555")

# ------------------------------------------------------------------ 1. HÌNH CHIẾU BẰNG (nắp)
ax = fig.add_subplot(gs[0:2, 0])
setup(ax, "① HÌNH CHIẾU TỪ TRÊN (mặt nắp) – nét đứt: linh kiện bên trong", (-22, W + 14), (-16, D + 18))
ax.invert_yaxis()
rrect(ax, 0, 0, W, D, R_CORNER, fc="#eef2f8", ec=C_BOX, lw=2.2)
# linh kiện ẩn
hid = dict(fc="none", ec=C_HID, lw=1, ls="--")
ax.add_patch(Rectangle((PX, PY), PCB_W, PCB_D, **hid))
ax.text(PX + 2, PY + PCB_D - 2, "PCB 124 × 100 (đo thật)", color=C_HID, fontsize=9)
for (xy, wh), name in [(LCD_BOARD, "shield TFT"), (ESP, "ESP32"), (LM, "LM2596"), (MAX_MOD, "")]:
    ax.add_patch(Rectangle(xy, *wh, **hid))
    ax.text(xy[0] + 1.5, xy[1] + 3.5, name, color=C_HID, fontsize=9)
ax.add_patch(Rectangle(BAT[0], *BAT[1], fc="none", ec="#b5bcc8", lw=1, ls=":"))
GL = (P(13.0, 47.7), (57.6, 43.3))
ax.add_patch(Rectangle(GL[0], *GL[1], fc="none", ec="#6c757d", lw=1, ls="--"))
ax.text(GL[0][0] + 1, GL[0][1] - 1, "mặt kính 57.6×43.3", color="#6c757d", fontsize=8.5)
ax.text(BAT[0][0] + 1.5, BAT[0][1] + BAT[1][1] - 1.5, "đế pin 2×18650 (tầng dưới)", color="#a0a8b5", fontsize=9)
for p in PILLARS:
    ax.add_patch(Circle(p, 3, fc="none", ec=C_HID, lw=0.8, ls="--"))
for p in POST:
    ax.add_patch(Circle(p, 3.5, fc="none", ec=C_BOX, lw=1.2))
    ax.add_patch(Circle(p, 1.6, fc="none", ec=C_BOX, lw=1))
# lỗ khoét
cut = dict(fc="white", ec=C_CUT, lw=2)
sx, sy = SCREEN_C
rrect(ax, sx - SCREEN_WIN[0] / 2, sy - SCREEN_WIN[1] / 2, *SCREEN_WIN, 2, **cut)
rrect(ax, sx - SCREEN_WIN[0] / 2 - 2, sy - SCREEN_WIN[1] / 2 - 2, SCREEN_WIN[0] + 4, SCREEN_WIN[1] + 4, 3,
      fc="none", ec=C_CUT, lw=0.8, ls="-.")
ax.text(sx, sy, "CỬA SỔ MÀN HÌNH\n51 × 39 (vát 45° × 2)", ha="center", va="center", fontsize=12, color=C_CUT, fontweight="bold")
ax.add_patch(Ellipse(POCKET_C, *POCKET, fc="#fff4e6", ec=C_CUT, lw=2))
ax.add_patch(Circle(SENSOR, 5.5, **cut))
ax.add_patch(Circle(SENSOR, 1.2, fc=C_CUT, ec="none"))
ax.add_patch(Circle(LED, 2.6, **cut))
for k in range(7):
    a = k * np.pi / 3
    c = BUZ if k == 6 else (BUZ[0] + 3.6 * np.cos(a), BUZ[1] + 3.6 * np.sin(a))
    ax.add_patch(Circle(c, 1.0, **cut))
for vx, vy in VENTS:
    rrect(ax, vx, vy, 30, 2, 1, **cut)
ax.add_patch(Circle(EN, 1.5, **cut)); ax.add_patch(Circle(BOOT, 1.5, **cut))
ax.text(EN[0], EN[1] + 4.5, "EN", ha="center", fontsize=8, color=C_CUT)
ax.text(BOOT[0], BOOT[1] + 4.5, "BOOT", ha="center", fontsize=8, color=C_CUT)
# nhãn
tag(ax, (sx + 25.5, sy - 19.5), 1, 9, -9)
tag(ax, (POCKET_C[0] - 12, POCKET_C[1] - 3), 2, -10, -12)
tag(ax, LED, 3, -10, -9)
tag(ax, BUZ, 4, -11, 9)
tag(ax, (VENTS[0][0] + 15, VENTS[0][1]), 5, 0, -14)
tag(ax, EN, 6, -9, 9)
tag(ax, (USB_X, D), 7, 0, 10)
tag(ax, (0, SW_Y), 8, -10, 0)
ax.annotate("", (0, SW_Y), (-6, SW_Y), arrowprops=dict(arrowstyle="-|>", color=C_CUT))
# kích thước
dim(ax, (0, 0), (W, 0), -8, f"{W}", fs=12)
dim(ax, (W, 0), (W, D), 8, f"{D}", vertical=True, fs=12)
dim(ax, (0, D), (sx, D), 9, f"{sx:.1f}", fs=10)
dim(ax, (0, sy), (0, D), -10, f"{D - sy:.1f}", vertical=True, fs=10)
dim(ax, (SENSOR[0], 0), (W, 0), -2.5, f"{W - SENSOR[0]:.1f}", fs=9)
dim(ax, (W, 0), (W, SENSOR[1]), 2.5, f"{SENSOR[1]:.1f}", vertical=True, fs=9)
dim(ax, (USB_X, D), (W, D), 3, f"{W - USB_X:.1f}", fs=9)
ax.text(W / 2, D + 15, "MẶT TRƯỚC (cổng USB)", ha="center", fontsize=11, color="#555")
ax.text(W / 2, -12.5, "MẶT SAU", ha="center", fontsize=11, color="#555")
ax.text(-19, D / 2, "TRÁI\n(công tắc)", ha="center", va="center", fontsize=10, color="#555", rotation=90)
# mặt cắt
ax.plot([-4, W + 4], [sy, sy], color="#444", lw=1, ls=(0, (8, 3, 2, 3)))
ax.text(-5, sy, "A", fontsize=14, fontweight="bold", ha="right", va="center")
ax.text(W + 5, sy, "A", fontsize=14, fontweight="bold", va="center")
ax.plot([SENSOR[0], SENSOR[0]], [-4, 30], color="#444", lw=1, ls=(0, (8, 3, 2, 3)))
ax.text(SENSOR[0], -5, "B", fontsize=14, fontweight="bold", ha="center")

# ------------------------------------------------------------------ 2. HÌNH CHIẾU ĐỨNG (mặt trước)
ax = fig.add_subplot(gs[2, 0])
setup(ax, "⑦ HÌNH CHIẾU ĐỨNG – mặt trước", (-16, W + 14), (-10, H + 12))
rrect(ax, 0, 0, W, H_BASE, 1, fc="#eef2f8", ec=C_BOX, lw=2)
rrect(ax, 0, H_BASE, W, H_LID, 1, fc="#e3e9f4", ec=C_BOX, lw=2)
ax.text(4, H_BASE / 2, "ĐẾ", fontsize=12, color=C_BOX, va="center", fontweight="bold")
ax.text(4, H_BASE + H_LID / 2, "NẮP", fontsize=12, color=C_BOX, va="center", fontweight="bold")
rrect(ax, USB_X - 6, USB_Z - 5, 12, 10, 1.5, **cut)
ax.text(USB_X, USB_Z - 8.5, "micro-USB 12×10", ha="center", fontsize=10, color=C_CUT)
for fx in (12, W - 12):
    rrect(ax, fx - 6, -1.5, 12, 1.5, 0.5, fc="#555", ec="none")
ax.text(W / 2, -5, "4 chân cao su", ha="center", fontsize=9, color="#555")
dim(ax, (0, 0), (W, 0), -7, f"{W}")
dim(ax, (W, 0), (W, H_BASE), 6, f"{H_BASE:.0f}", vertical=True)
dim(ax, (W, H_BASE), (W, H), 6, f"{H_LID:.0f}", vertical=True)
dim(ax, (0, 0), (0, H), -8, f"{H:.0f}", vertical=True)
dim(ax, (USB_X, 0), (USB_X, USB_Z), -1, "", vertical=True)
ax.text(USB_X - 2.5, USB_Z / 2, f"{USB_Z:.1f}", rotation=90, ha="right", va="center", fontsize=9, color=C_DIM)

# ------------------------------------------------------------------ 3. MẶT CẮT A-A
ax = fig.add_subplot(gs[2, 1:3])
setup(ax, "MẶT CẮT A-A (qua tâm màn hình) – xếp tầng bên trong", (-16, W + 46), (-8, H + 8))
sec = dict(fc="#c9d3e6", ec=C_BOX, lw=1.5, hatch="///")
ax.add_patch(Rectangle((0, 0), W, T, **sec))
ax.add_patch(Rectangle((0, 0), T, H_BASE, **sec)); ax.add_patch(Rectangle((W - T, 0), T, H_BASE, **sec))
ax.add_patch(Rectangle((0, H_BASE), T, H_LID, **sec)); ax.add_patch(Rectangle((W - T, H_BASE), T, H_LID, **sec))
wl, wr = sx - SCREEN_WIN[0] / 2, sx + SCREEN_WIN[0] / 2
ax.add_patch(Polygon([(0, H - T), (wl, H - T), (wl - 2, H), (0, H)], closed=True, **sec))     # vát cạnh cửa sổ (miệng rộng phía trên)
ax.add_patch(Polygon([(wr, H - T), (W, H - T), (W, H), (wr + 2, H)], closed=True, **sec))
ax.add_patch(Rectangle(BAT[0][0:1] + (T,), BAT[1][0], 20, fc="#3a3a3a", ec="k"))
ax.text(BAT[0][0] + BAT[1][0] / 2, T + 10, "hộp pin 2×18650  77×41×20", ha="center", va="center", color="white", fontsize=10)
ax.add_patch(Rectangle((PX, Z_PCB), PCB_W, 1.6, fc="#2f9e44", ec="k"))
for x in (PILLARS[0][0], PILLARS[1][0]):
    ax.add_patch(Rectangle((x - 3, T), 6, Z_PCB - T, fc="none", ec=C_HID, ls="--"))
lx0, lw_ = LCD_BOARD[0][0], LCD_BOARD[1][0]
LH = 16.5   # header shield LCD (mặt LCD = đáy PCB + 24)
ax.add_patch(Rectangle((lx0 + 3, Z_PCB_TOP), 6, LH, fc="#222")); ax.add_patch(Rectangle((lx0 + lw_ - 9, Z_PCB_TOP), 6, LH, fc="#222"))
ax.add_patch(Rectangle((lx0, Z_PCB_TOP + LH), lw_, 1.6, fc="#e03131", ec="k"))
ax.add_patch(Rectangle((sx - 28, Z_PCB_TOP + LH + 1.6), 56, 4.3, fc="#868e96", ec="k"))
ax.text(sx, Z_PCB_TOP + LH + 3.7, "LCD 2.4\"", ha="center", va="center", fontsize=9, color="white")
ex0, ew = ESP[0][0], ESP[1][0]
ax.add_patch(Rectangle((ex0 + 1, Z_PCB_TOP), 3, 8.5, fc="#222")); ax.add_patch(Rectangle((ex0 + ew - 4, Z_PCB_TOP), 3, 8.5, fc="#222"))
ax.add_patch(Rectangle((ex0, Z_PCB_TOP + 8.5), ew, 1.6, fc="#222", ec="k"))
ax.add_patch(Rectangle((ex0 + 6, Z_PCB_TOP + 10.1), 18, 3.2, fc="#adb5bd", ec="k"))
ax.text(ex0 + ew / 2, Z_PCB_TOP + 4.2, "ESP32", ha="center", fontsize=9)
for zz, ty, txt in [(H, H + 1.5, f"z = {H:.0f}  mặt nắp"), (H - T, H - 3, f"z = {H - T:.1f}  mặt dưới nắp"),
                    (Z_PCB + 24, Z_PCB + 21.5, f"z = {Z_PCB + 24:.1f}  mặt LCD (đo thật)"),
                    (H_BASE, H_BASE + 3.5, f"z = {H_BASE:.0f}  mối ghép nắp/đế"), (Z_PCB, Z_PCB - 1, f"z = {Z_PCB}  mặt dưới PCB"),
                    (T + 20, T + 15.5, f"z = {T + 20:.1f}  đỉnh hộp pin")]:
    ax.plot([W + 1, W + 4, W + 6], [zz, zz, ty], color=C_DIM, lw=0.8)
    ax.text(W + 7, ty, txt, va="center", fontsize=9.5, color=C_DIM)
ax.text(sx, H + 3, "cửa sổ màn hình", ha="center", fontsize=10, color=C_CUT)

# ------------------------------------------------------------------ 4. 3D
ax3 = fig.add_subplot(gs[0:2, 1:3], projection="3d")
ax3.text2D(0.02, 0.97, "Hình phối cảnh (nắp nhấc lên 15 mm)", transform=ax3.transAxes, fontsize=14, fontweight="bold")


def box_faces(x0, y0, z0, w, d, h):
    v = np.array([[x0, y0, z0], [x0 + w, y0, z0], [x0 + w, y0 + d, z0], [x0, y0 + d, z0],
                  [x0, y0, z0 + h], [x0 + w, y0, z0 + h], [x0 + w, y0 + d, z0 + h], [x0, y0 + d, z0 + h]])
    idx = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
    return [[v[i] for i in f] for f in idx]


Y = lambda y: D - y      # đổi chiều y cho 3D (mặt trước hướng về người xem)
lift = 15
ax3.computed_zorder = False
ax3.add_collection3d(Poly3DCollection(box_faces(0, 0, 0, W, D, H_BASE), fc="#9fb3d9", ec="#1f3b73", lw=0.8, alpha=1, zorder=1))
ax3.add_collection3d(Poly3DCollection(box_faces(0, 0, H_BASE + lift, W, D, H_LID), fc="#c6d3ec", ec="#1f3b73", lw=0.8, alpha=1, zorder=2))
zt = H + lift + 0.05
def top_poly(pts, **kw):
    ax3.add_collection3d(Poly3DCollection([[(x, Y(y), zt) for x, y in pts]], zorder=5, **kw))
sw, sh = SCREEN_WIN
top_poly([(sx - sw / 2, sy - sh / 2), (sx + sw / 2, sy - sh / 2), (sx + sw / 2, sy + sh / 2), (sx - sw / 2, sy + sh / 2)], fc="#20262e", ec="#d9480f")
t = np.linspace(0, 2 * np.pi, 40)
top_poly([(POCKET_C[0] + 13 * np.cos(a), POCKET_C[1] + 8 * np.sin(a)) for a in t], fc="#f6d6c2", ec="#d9480f")
top_poly([(SENSOR[0] + 5.5 * np.cos(a), SENSOR[1] + 5.5 * np.sin(a)) for a in t], fc="#5a1a8a", ec="k")
top_poly([(LED[0] + 2.6 * np.cos(a), LED[1] + 2.6 * np.sin(a)) for a in t], fc="#e03131", ec="k")
for vx, vy in VENTS:
    top_poly([(vx, vy), (vx + 30, vy), (vx + 30, vy + 2), (vx, vy + 2)], fc="#20262e")
for k in range(7):
    a = k * np.pi / 3
    c = BUZ if k == 6 else (BUZ[0] + 3.6 * np.cos(a), BUZ[1] + 3.6 * np.sin(a))
    top_poly([(c[0] + np.cos(b), c[1] + np.sin(b)) for b in t[::4]], fc="#20262e")
ax3.add_collection3d(Poly3DCollection([[(USB_X - 6, -0.05, USB_Z - 4 + lift), (USB_X + 6, -0.05, USB_Z - 4 + lift),
                                         (USB_X + 6, -0.05, USB_Z + 4 + lift), (USB_X - 6, -0.05, USB_Z + 4 + lift)]], fc="#20262e", zorder=5))
ax3.text(sx, Y(sy), zt + 6, "màn hình", ha="center", fontsize=11, zorder=10)
ax3.text(SENSOR[0], Y(SENSOR[1]), zt + 8, "đặt ngón tay", ha="center", fontsize=11, color="#d9480f", zorder=10)
ax3.text(USB_X, -3, USB_Z + lift - 9, "USB", ha="center", fontsize=10, zorder=10)
ax3.set_xlim(0, W); ax3.set_ylim(0, D); ax3.set_zlim(0, H + lift)
ax3.set_box_aspect((W, D, H + lift), zoom=0.95)
ax3.view_init(elev=28, azim=-58)
ax3.set_axis_off()

# ------------------------------------------------------------------ 5. HÌNH CHIẾU CẠNH TRÁI
ax = fig.add_subplot(gs[0, 3])
setup(ax, "⑧ CẠNH TRÁI – công tắc nguồn", (-12, D + 10), (-10, H + 10))
rrect(ax, 0, 0, D, H_BASE, 1, fc="#eef2f8", ec=C_BOX, lw=2)
rrect(ax, 0, H_BASE, D, H_LID, 1, fc="#e3e9f4", ec=C_BOX, lw=2)
swx = D - SW_Y
ax.add_patch(Circle((swx, SW_Z), 3.25, **cut))
ax.text(swx - 30, SW_Z + 2, "Ø6.5 – công tắc gạt\nMTS-102 (hoặc tương đương)", ha="center", va="center", fontsize=9.5, color=C_CUT)
ax.annotate("", (swx - 3.5, SW_Z), (swx - 14, SW_Z + 1), arrowprops=dict(arrowstyle="-|>", color=C_CUT, lw=0.8))
dim(ax, (swx, 0), (D, 0), -4, f"{SW_Y:.0f}", fs=9)
dim(ax, (D, 0), (D, SW_Z), 4, f"{SW_Z:.0f}", vertical=True, fs=9)
dim(ax, (0, H), (D, H), 4, f"{D}", fs=10)
ax.text(D - 4, H + 0.8, "sau", fontsize=9, color="#555"); ax.text(1, H + 0.8, "trước", fontsize=9, color="#555")

# ------------------------------------------------------------------ 6. MẶT CẮT B-B (chỗ đặt ngón tay)
ax = fig.add_subplot(gs[1, 3])
setup(ax, "② MẶT CẮT B-B – chỗ đặt ngón tay", (-4, 50), (18, H + 13))
sy0 = SENSOR[1]
py0, py1 = POCKET_C[1] - POCKET[1] / 2, POCKET_C[1] + POCKET[1] / 2       # hốc
hy0, hy1 = sy0 - 5.5, sy0 + 5.5                                             # lỗ xuyên Ø11
PD = 1.5                                                                    # độ sâu hốc
ax.add_patch(Rectangle((0, 18), T, H - 18, **sec))                          # thành sau
ax.plot([0, T], [H_BASE, H_BASE], color="k", lw=1)
for x0, x1 in [(T, py0), (py1, 50)]:
    ax.add_patch(Rectangle((x0, H - T), x1 - x0, T, **sec))
for x0, x1 in [(py0, hy0), (hy1, py1)]:
    ax.add_patch(Rectangle((x0, H - T), x1 - x0, T - PD, **sec))
for x0 in (hy0 - 1.5, hy1):                                                 # ống chắn sáng / đệm
    ax.add_patch(Rectangle((x0, H - T - 1.0), 1.5, 1.0, fc="#212529", ec="k"))
zb = H - T - 1.0 - 1.6                                                      # mặt dưới board module
mod_y0, mod_y1 = MAX_MOD[0][1], MAX_MOD[0][1] + MAX_MOD[1][1]
ax.add_patch(Rectangle((mod_y0, zb), mod_y1 - mod_y0, 1.6, fc="#7048e8", ec="k"))
ax.add_patch(Rectangle((sy0 - 1.65, zb + 1.6), 3.3, 1.2, fc="#111"))
ax.add_patch(Rectangle((PY, Z_PCB), 50 - PY, 1.6, fc="#2f9e44", ec="k"))
ax.add_patch(Rectangle((mod_y1 - 1.8, Z_PCB_TOP), 1.5, zb - Z_PCB_TOP, fc="#111"))
ax.add_patch(Rectangle((mod_y1 - 2.5, Z_PCB_TOP), 2.9, 8.5, fc="#343a40", ec="k"))
ax.add_patch(Ellipse((sy0, H + 1.4), 28, 6, fc="#ffd8a8", ec="#c97a3a", alpha=0.95))
ax.text(sy0, H + 5.5, "ngón tay", ha="center", fontsize=10, color="#a0522d")
ax.text(mod_y1 + 2, (Z_PCB_TOP + zb) / 2 - 1, f"header nối dài (~{zb - Z_PCB_TOP:.0f} mm)\nnâng module sát nắp", fontsize=9.5, va="center")
ax.text(mod_y1 + 2, zb - 2.2, "module MAX30102", fontsize=9.5, va="center", color="#5f3dc4")
ax.text(30, H + 6, f"hốc oval {POCKET[0]}×{POCKET[1]} sâu {PD}\nlỗ xuyên Ø11", fontsize=9.5, color=C_CUT)
ax.annotate("vòng chắn sáng in đen\n(kiêm đệm tì module)", (hy1 + 1, H - T - 0.5), (27, H + 0.2),
            fontsize=9.5, arrowprops=dict(arrowstyle="-|>", lw=0.8))
ax.text(PY + 1, Z_PCB - 2.5, "PCB", fontsize=9)
ax.text(0.5, 19, "thành\nsau", fontsize=8.5, color="#555")
dim(ax, (0, H), (sy0, H), 9, f"{sy0:.1f}", fs=9)

# ------------------------------------------------------------------ 7. ĐÁY + GHI CHÚ
ax = fig.add_subplot(gs[2, 3])
ax.axis("off")
ax.set_title("GHI CHÚ", fontsize=14, fontweight="bold", loc="left")
notes = [
    "① Cửa sổ màn 51×39, vát 45°; căn theo vùng hiển thị thật.",
    "② Hốc ngón tay: oval 26×16 sâu 1.5 + lỗ Ø11 đúng tâm cảm biến.",
    "    Nâng module MAX30102 bằng header nối dài để mặt cảm biến",
    "    nằm ngay dưới lỗ (thấp hơn mặt nắp ~2 mm); vòng chắn sáng in đen.",
    "③ LED Ø5.2 (hàn LED chân cao hoặc dùng ống dẫn sáng).",
    "④ Còi: 7 lỗ Ø2.   ⑤ Khe thoát nhiệt LM2596: 5 khe 30×2.",
    "⑥ Lỗ Ø3 bấm EN/BOOT bằng que.   ⑦ USB 12×8 mặt trước.",
    "⑧ Công tắc gạt Ø6.5 ở thành trái, tầng đế.",
    "• PCB kẹp giữa 4 trụ đỡ Ø6 (đáy, cao 22) và 4 gân ép (nắp).",
    "• Ghép nắp–đế: gờ lồng 1.2 + 4 vít M3×30 từ đáy lên trụ góc",
    "   (nắp gắn đai ốc nhiệt M3). Thay pin: tháo 4 vít, mở nắp.",
    "• In PLA/PETG, lớp 0.2, thành 2.5; in nắp úp mặt xuống bàn.",
    f"• Kích thước ngoài: {W} × {D} × {H:.0f} mm. File in: enclosure/*.stl",
]
for i, n in enumerate(notes):
    ax.text(0.0, 0.93 - i * 0.072, n, fontsize=11, transform=ax.transAxes, va="top")

os.makedirs(os.path.dirname(OUT), exist_ok=True)
fig.savefig(OUT, dpi=140, facecolor="white")
print("Đã lưu", OUT, f"({W} x {D} x {H:.0f} mm)")
