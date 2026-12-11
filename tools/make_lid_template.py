#!/usr/bin/env python3
"""
Tạo mẫu giấy tỉ lệ 1:1 của mặt nắp hộp (A4) để in ra, đặt lên PCB kiểm tra vị trí lỗ
trước khi gửi đi in 3D.
  1) openscad -o enclosure/lid_template.svg -D 'part="template"' enclosure/enclosure.scad
  2) python tools/make_lid_template.py
Kết quả: enclosure/lid_template_1to1.pdf  (in với tỉ lệ 100% / "Actual size")
"""
import os
import re
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.path import Path
from matplotlib.patches import PathPatch, Rectangle, Ellipse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SVG = os.path.join(ROOT, "enclosure", "lid_template.svg")
OUT = os.path.join(ROOT, "enclosure", "lid_template_1to1.pdf")
SCAD = os.path.join(ROOT, "enclosure", "enclosure.scad")


def scad_val(name, default):
    """đọc giá trị số mặc định trong enclosure.scad"""
    try:
        m = re.search(rf"^{name}\s*=\s*([-0-9.]+);", open(SCAD, encoding="utf-8").read(), re.M)
        return float(m.group(1)) if m else default
    except OSError:
        return default


def read_svg_paths(fn):
    txt = open(fn, encoding="utf-8").read()
    verts, codes = [], []
    for d in re.findall(r'd="([^"]+)"', txt):
        for sub in re.findall(r"M[^Mz]*z?", d.replace("\n", " ")):
            pts = [tuple(map(float, p.split(","))) for p in re.findall(r"-?[\d.]+,-?[\d.]+", sub)]
            if len(pts) < 2:
                continue
            for i, (x, y) in enumerate(pts):
                verts.append((x, -y))          # SVG của OpenSCAD lật trục y
                codes.append(Path.MOVETO if i == 0 else Path.LINETO)
            verts.append(verts[-len(pts)])
            codes.append(Path.CLOSEPOLY)
    return Path(verts, codes)


def main():
    path = read_svg_paths(SVG)
    xs = [v[0] for v in path.vertices]
    ys = [v[1] for v in path.vertices]
    W, D = max(xs) - min(xs), max(ys) - min(ys)

    # A4 dọc, 1 đơn vị trục = 1 mm
    fig = plt.figure(figsize=(210 / 25.4, 297 / 25.4))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 210)
    ax.set_ylim(0, 297)
    ax.axis("off")

    ox, oy = (210 - W) / 2, 60                      # đặt mẫu giữa trang
    from matplotlib.transforms import Affine2D
    tr = Affine2D().translate(ox - min(xs), oy - min(ys)) + ax.transData
    ax.add_patch(PathPatch(path, fc="none", ec="black", lw=0.6, transform=tr))

    # khung PCB để căn giấy lên mạch
    wall = scad_val("wall", 2.5)
    gl, gb = scad_val("gap_left", 6.5), scad_val("gap_back", 12)
    pw, pd = scad_val("pcb_w", 124), scad_val("pcb_d", 100)
    Dm = D
    px0 = ox + wall + gl
    py0 = oy + Dm - (wall + gb) - pd                # mép trước PCB (trục y hướng về phía sau)
    ax.add_patch(Rectangle((px0, py0), pw, pd, fc="none", ec="#d9480f", lw=0.8, ls="--"))

    # hốc đặt ngón tay (chỉ lõm 1.5 mm, không xuyên) – vẽ nét đứt
    def P(x, y):                                   # toạ độ PCB (x từ trái, y từ mép sau) -> trang
        return px0 + x, py0 + pd - y
    sx, sy = scad_val("sensor_x", 106), scad_val("sensor_y", 4)
    cx, cy = P(sx + scad_val("pocket_shift", -3), sy)
    ax.add_patch(Ellipse((cx, cy), scad_val("pocket_l", 26), scad_val("pocket_w", 16), fc="none", ec="#1971c2", lw=0.8, ls="--"))
    labels = [
        (P(sx, sy), "cảm biến", 0, -12),
        (P(scad_val("led_x", 15), scad_val("led_y", 28)), "LED", 0, -7),
        (P(scad_val("buzzer_x", 100), scad_val("buzzer_y", 25)), "còi", 10, 0),
        (P(scad_val("btn_en_x", 90), scad_val("btn_y", 93)), "EN", 0, 5),
        (P(scad_val("btn_boot_x", 107), scad_val("btn_y", 93)), "BOOT", 0, 5),
    ]
    for (x, y), t, dx, dy in labels:
        ax.annotate(t, (x, y), (x + dx, y + dy), fontsize=6.5, color="#1971c2", ha="center",
                    arrowprops=dict(arrowstyle="-", color="#1971c2", lw=0.5))
    ax.text(px0 + 1.5, py0 + pd - 4, "mép PCB (đặt khớp với PCB thật)", color="#d9480f", fontsize=7)

    ax.text(105, 285, "MẪU 1:1 – MẶT NẮP HỘP SpO2 MONITOR", ha="center", fontsize=13, fontweight="bold")
    ax.text(105, 278, "In ở tỉ lệ 100% (Actual size / không 'Fit to page'). Kiểm tra thước 50 mm bên dưới trước khi dùng.",
            ha="center", fontsize=7.5)
    ax.text(105, 272, "Cắt theo viền ngoài, đặt khớp nét đứt màu cam với mép PCB, nhìn qua các lỗ để soát vị trí linh kiện.",
            ha="center", fontsize=7.5)
    ax.text(ox, oy + D + 3, "MẶT SAU (LM2596, MAX30102)", fontsize=7)
    ax.text(ox, oy - 5, "MẶT TRƯỚC (cổng USB)", fontsize=7)
    ax.text(ox + W, oy - 5, f"Kích thước ngoài {W:.1f} × {D:.1f} mm", fontsize=7, ha="right")

    # thước kiểm tra 50 mm
    bx, by = 30, 30
    ax.plot([bx, bx + 50], [by, by], color="black", lw=1.2)
    for i in range(6):
        ax.plot([bx + 10 * i, bx + 10 * i], [by, by + (3 if i % 5 == 0 else 2)], color="black", lw=0.8)
    ax.text(bx + 25, by - 5, "50 mm – đo bằng thước, phải đúng 50 mm", ha="center", fontsize=7)
    ax.add_patch(Rectangle((140, 20), 40, 20, fc="none", ec="black", lw=0.8))
    ax.text(160, 30, "ô 40 × 20 mm", ha="center", va="center", fontsize=7)

    fig.savefig(OUT)
    print("Đã lưu", OUT)


if __name__ == "__main__":
    main()
