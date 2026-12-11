#!/usr/bin/env python3
"""
SpO2 Monitor – hộp in 3D (đế + nắp), dựng bằng CadQuery.

Chạy:   pip install cadquery pillow      (preview cần OpenSCAD, không bắt buộc)
        python build.py
Xuất:   STEP/enclosure_base.step, STEP/enclosure_lid.step, STEP/enclosure_assembly.step
        STL/enclosure_base.stl, STL/enclosure_lid.stl   (đã đặt đúng tư thế in: nắp úp mặt xuống)
        preview_final.png

Đơn vị: mm. Gốc toạ độ: góc trước-trái-dưới của hộp; x sang phải, y về phía sau, z lên trên.
Toạ độ linh kiện (PCB_*) đo từ MÉP TRÁI (x) và MÉP SAU (y, hướng về phía trước) của PCB.
Thông số giống file enclosure.scad (OpenSCAD) trong project.
"""
import math
import os

import cadquery as cq

HERE = os.path.dirname(os.path.abspath(__file__))

# ============================================================ THÔNG SỐ
P = dict(
    # PCB
    pcb_w=124.0, pcb_d=100.0, pcb_t=1.6,
    # khe hở PCB -> mặt trong thành hộp
    gap_left=6.5, gap_right=6.5, gap_back=12.0, gap_front=5.0,
    # thành hộp
    wall=2.5, floor_t=2.5, top_t=2.5, corner_r=5.0,
    # chiều cao
    base_h=28.5, lid_h=25.5, pcb_z=26.0,
    # màn hình LCD: board shield + phần kính lùi vào
    lcd_board_x=9.0, lcd_board_y=42.7, lcd_board_w=68.6, lcd_board_d=53.3,
    glass_in_left=4.0, glass_in_right=7.0, glass_in_back=5.0, glass_in_front=5.0,
    screen_w=51.0, screen_h=39.0, screen_chamfer=2.0,
    # cảm biến MAX30102 / hốc đặt ngón tay
    sensor_x=106.0, sensor_y=4.0, finger_hole_d=11.0,
    pocket_l=26.0, pocket_w=16.0, pocket_depth=1.5, pocket_shift=-3.0,
    ring_h=1.0, ring_t=1.5,
    # LED, còi, khe thoát nhiệt, nút
    led_x=15.2, led_y=27.9, led_d=5.2,
    buzzer_x=101.1, buzzer_y=25.3, buzzer_hole_d=2.0, buzzer_ring=3.6,
    vent_x=47.0, vent_y=4.5, vent_n=5, vent_len=30.0, vent_w=2.0, vent_pitch=3.5,
    btn_en_x=90.1, btn_boot_x=106.9, btn_y=93.2, btn_d=3.0,
    # USB mặt trước, công tắc thành trái
    usb_x=98.5, usb_z=39.2, usb_w=12.0, usb_h=10.0,
    switch_y=21.0, switch_z=14.0, switch_d=6.5,
    # đỡ PCB, đế pin
    pillar_d=6.0, pillar_inset=3.0,
    press_pts=[(14.5, 1.5), (95.0, 1.5), (1.5, 33.0), (122.5, 33.0)], press_d=3.0,
    bat_w=77.0, bat_d=41.0, bat_rib_h=4.0,
    # vít ghép
    post_d=7.0, post_inset=5.5, screw_d=3.4, screw_head_d=6.5, screw_head_h=3.0,
    lid_hole_d=4.2, lid_hole_depth=7.0, lip_h=3.0, lip_t=1.2, tol=0.25,
)

# ============================================================ TÍNH TOÁN
W = 2 * P["wall"] + P["gap_left"] + P["pcb_w"] + P["gap_right"]
D = 2 * P["wall"] + P["gap_back"] + P["pcb_d"] + P["gap_front"]
H = P["base_h"] + P["lid_h"]
OX = P["wall"] + P["gap_left"]
PCB_TOP = P["pcb_z"] + P["pcb_t"]
LID_UNDER = H - P["top_t"]


def X(px):
    return OX + px


def Y(py):                       # y PCB (từ mép sau) -> y hộp (0 = mặt trước)
    return D - (P["wall"] + P["gap_back"] + py)


POSTS = [(P["post_inset"], P["post_inset"]), (W - P["post_inset"], P["post_inset"]),
         (P["post_inset"], D - P["post_inset"]), (W - P["post_inset"], D - P["post_inset"])]

gx0 = P["lcd_board_x"] + P["glass_in_left"]
gx1 = P["lcd_board_x"] + P["lcd_board_w"] - P["glass_in_right"]
gy0 = P["lcd_board_y"] + P["glass_in_back"]
gy1 = P["lcd_board_y"] + P["lcd_board_d"] - P["glass_in_front"]
SCR_X, SCR_Y = (gx0 + gx1) / 2, (gy0 + gy1) / 2


# ============================================================ HÌNH CƠ BẢN
def rbox(x0, y0, z0, w, d, h, r):
    s = cq.Workplane("XY").box(w, d, h, centered=False).translate((x0, y0, z0))
    return s.edges("|Z").fillet(r) if r > 0.05 else s


def inner(z0, h, inset):
    return rbox(inset, inset, z0, W - 2 * inset, D - 2 * inset, h, max(P["corner_r"] - inset, 0.5))


def cyl(x, y, z0, d, h):
    return cq.Workplane("XY").circle(d / 2).extrude(h).translate((x, y, z0))


# ============================================================ ĐẾ
def make_base():
    b = rbox(0, 0, 0, W, D, P["base_h"], P["corner_r"]).cut(inner(P["floor_t"], P["base_h"], P["wall"]))
    for x, y in POSTS:
        b = b.union(cyl(x, y, 0, P["post_d"], P["base_h"]))
    pi = P["pillar_inset"]
    for cx, cy in [(pi, pi), (P["pcb_w"] - pi, pi), (pi, P["pcb_d"] - pi), (P["pcb_w"] - pi, P["pcb_d"] - pi)]:
        b = b.union(cyl(X(cx), Y(cy), 0, P["pillar_d"], P["pcb_z"]))
    # gờ định vị đế pin
    bx, by = W / 2 - P["bat_w"] / 2, D / 2 - P["bat_d"] / 2
    hh = P["floor_t"] + P["bat_rib_h"]
    for x0, y0, w, d in [(bx - 2.5, by + P["bat_d"] / 2 - 8, 2, 16), (bx + P["bat_w"] + 0.5, by + P["bat_d"] / 2 - 8, 2, 16),
                         (bx + P["bat_w"] / 2 - 10, by - 2.5, 20, 2), (bx + P["bat_w"] / 2 - 10, by + P["bat_d"] + 0.5, 20, 2)]:
        b = b.union(rbox(x0, y0, 0, w, d, hh, 0))
    # lỗ vít + khoét đầu vít ở đáy
    for x, y in POSTS:
        b = b.cut(cyl(x, y, -1, P["screw_d"], P["base_h"] + 2)).cut(cyl(x, y, -1, P["screw_head_d"], P["screw_head_h"] + 1))
    # công tắc gạt – thành trái
    sw = cq.Workplane("YZ").circle(P["switch_d"] / 2).extrude(P["wall"] + 2).translate((-1, Y(P["switch_y"]), P["switch_z"]))
    return b.cut(sw)


# ============================================================ NẮP (vị trí lắp ráp)
def make_lid():
    bh, lt = P["base_h"], P["lip_t"]
    l = rbox(0, 0, bh, W, D, P["lid_h"], P["corner_r"]).cut(inner(bh - 1, P["lid_h"] - P["top_t"] + 1, P["wall"]))
    # gờ lồng + vành nối với thành nắp
    lip = inner(bh - P["lip_h"], P["lip_h"] + 0.01, P["wall"] + P["tol"]).union(inner(bh, 1.5, P["wall"] - 0.01))
    lip = lip.cut(inner(bh - P["lip_h"] - 1, P["lip_h"] + 4, P["wall"] + P["tol"] + lt))
    for x, y in POSTS:
        lip = lip.cut(cyl(x, y, bh - P["lip_h"] - 1, P["post_d"] + 2, P["lip_h"] + 2))
    l = l.union(lip)
    for x, y in POSTS:
        l = l.union(cyl(x, y, bh + 0.2, P["post_d"], P["lid_h"] - 0.2))
    for qx, qy in P["press_pts"]:
        l = l.union(cyl(X(qx), Y(qy), PCB_TOP + 0.2, P["press_d"], LID_UNDER - PCB_TOP - 0.2 + 0.01))
    ring = cyl(X(P["sensor_x"]), Y(P["sensor_y"]), LID_UNDER - P["ring_h"], P["finger_hole_d"] + 2 * P["ring_t"], P["ring_h"] + 0.01)
    l = l.union(ring)

    # ---- lỗ khoét
    for x, y in POSTS:
        l = l.cut(cyl(x, y, bh - 0.1, P["lid_hole_d"], P["lid_hole_depth"]))
    # cửa sổ màn hình vát mép
    sw, sh, c = P["screen_w"], P["screen_h"], P["screen_chamfer"]
    win = (cq.Workplane("XY").workplane(offset=LID_UNDER - 0.01).center(X(SCR_X), Y(SCR_Y)).rect(sw, sh)
           .workplane(offset=P["top_t"] + 0.02).rect(sw + 2 * c, sh + 2 * c).loft())
    l = l.cut(win)
    # hốc ngón tay + lỗ xuyên
    pocket = (cq.Workplane("XY").workplane(offset=H - P["pocket_depth"])
              .center(X(P["sensor_x"]) + P["pocket_shift"], Y(P["sensor_y"]))
              .ellipse(P["pocket_l"] / 2, P["pocket_w"] / 2).extrude(P["pocket_depth"] + 1))
    l = l.cut(pocket)
    l = l.cut(cyl(X(P["sensor_x"]), Y(P["sensor_y"]), LID_UNDER - P["ring_h"] - 1, P["finger_hole_d"], P["top_t"] + P["ring_h"] + 2))
    # LED, còi, nút
    l = l.cut(cyl(X(P["led_x"]), Y(P["led_y"]), LID_UNDER - 1, P["led_d"], P["top_t"] + 2))
    bxx, byy = X(P["buzzer_x"]), Y(P["buzzer_y"])
    for k in range(7):
        a = k * math.pi / 3
        cx, cy = (bxx, byy) if k == 6 else (bxx + P["buzzer_ring"] * math.cos(a), byy + P["buzzer_ring"] * math.sin(a))
        l = l.cut(cyl(cx, cy, LID_UNDER - 1, P["buzzer_hole_d"], P["top_t"] + 2))
    for bx_ in (P["btn_en_x"], P["btn_boot_x"]):
        l = l.cut(cyl(X(bx_), Y(P["btn_y"]), LID_UNDER - 1, P["btn_d"], P["top_t"] + 2))
    # khe thoát nhiệt
    for i in range(int(P["vent_n"])):
        cy = Y(P["vent_y"] + i * P["vent_pitch"]) - P["vent_w"] / 2
        slot = (cq.Workplane("XY").workplane(offset=LID_UNDER - 1).center(X(P["vent_x"]) + P["vent_len"] / 2, cy)
                .slot2D(P["vent_len"], P["vent_w"]).extrude(P["top_t"] + 2))
        l = l.cut(slot)
    # cổng USB – mặt trước
    l = l.cut(rbox(X(P["usb_x"]) - P["usb_w"] / 2, -1, P["usb_z"] - P["usb_h"] / 2, P["usb_w"], P["wall"] + 2, P["usb_h"], 0))
    return l


# ============================================================ XUẤT FILE
def export_all():
    os.makedirs(os.path.join(HERE, "STEP"), exist_ok=True)
    os.makedirs(os.path.join(HERE, "STL"), exist_ok=True)
    base, lid = make_base(), make_lid()

    cq.exporters.export(base, os.path.join(HERE, "STEP", "enclosure_base.step"))
    cq.exporters.export(lid, os.path.join(HERE, "STEP", "enclosure_lid.step"))
    asm = (cq.Assembly(name="spo2_monitor_enclosure")
           .add(base, name="base", color=cq.Color(0.35, 0.45, 0.6))
           .add(lid, name="lid", color=cq.Color(0.55, 0.65, 0.8)))
    asm.save(os.path.join(HERE, "STEP", "enclosure_assembly.step"))

    lid_print = lid.rotate((0, 0, 0), (1, 0, 0), 180).translate((0, D, H))   # úp mặt nắp xuống bàn in
    cq.exporters.export(base, os.path.join(HERE, "STL", "enclosure_base.stl"), tolerance=0.02, angularTolerance=0.1)
    cq.exporters.export(lid_print, os.path.join(HERE, "STL", "enclosure_lid.stl"), tolerance=0.02, angularTolerance=0.1)

    for name, s in (("base", base), ("lid", lid)):
        bb = s.val().BoundingBox()
        print(f"{name:5s}: {bb.xlen:.1f} x {bb.ylen:.1f} x {bb.zlen:.1f} mm, solids={len(s.solids().vals())}, "
              f"valid={s.val().isValid()}")
    print(f"Hop ngoai: {W:.1f} x {D:.1f} x {H:.1f} mm; cua so man hinh tam (PCB) = ({SCR_X:.1f}, {SCR_Y:.1f})")
    render_preview(base, lid)


def _find_openscad():
    import shutil
    for p in (shutil.which("openscad"), r"C:\Program Files\OpenSCAD\openscad.exe",
              r"C:\Program Files (x86)\OpenSCAD\openscad.exe", "/Applications/OpenSCAD.app/Contents/MacOS/OpenSCAD"):
        if p and os.path.exists(p):
            return p
    return None


def render_preview(base, lid):
    """Ảnh preview: render 3 góc nhìn bằng OpenSCAD (nếu có) rồi ghép bằng Pillow."""
    import subprocess, tempfile, shutil
    exe = _find_openscad()
    if exe is None:
        print("Bo qua preview: khong tim thay OpenSCAD (cai tu openscad.org neu can)")
        return
    from PIL import Image, ImageDraw, ImageFont
    stl_b = os.path.join(HERE, "STL", "enclosure_base.stl").replace("\\", "/")
    stl_l = os.path.join(HERE, "STL", "enclosure_lid.stl").replace("\\", "/")
    views = {
        "a": (f'color([0.45,0.55,0.72]) import("{stl_b}");\n'
              f'color([0.86,0.89,0.94]) translate([0,{D},{H}+30]) rotate([180,0,0]) import("{stl_l}");',
              (1300, 1500), f"{W/2},{D/2},{H/2+12},55,0,25,560"),
        "b": (f'color([0.86,0.89,0.94]) import("{stl_l}");', (1000, 750), f"{W/2},{D/2},14,40,0,25,430"),
        "c": (f'color([0.45,0.55,0.72]) import("{stl_b}");', (1000, 750), f"{W/2},{D/2},14,50,0,-25,430"),
    }
    tmp = tempfile.mkdtemp()
    imgs = {}
    for k, (code, size, cam) in views.items():
        scad, png = os.path.join(tmp, k + ".scad"), os.path.join(tmp, k + ".png")
        open(scad, "w").write(code)
        cmd = [exe, "-o", png, f"--imgsize={size[0]},{size[1]}", f"--camera={cam}", "--colorscheme=Tomorrow", scad]
        if os.name != "nt" and not os.environ.get("DISPLAY") and shutil.which("xvfb-run"):
            cmd = ["xvfb-run", "-a"] + cmd
        subprocess.run(cmd, capture_output=True)
        imgs[k] = Image.open(png).convert("RGB")
    a, b, c = imgs["a"], imgs["b"], imgs["c"]
    out = Image.new("RGB", (a.width + b.width, 90 + max(a.height, b.height + c.height)), "white")
    out.paste(a, (0, 90)); out.paste(b, (a.width, 90)); out.paste(c, (a.width, 90 + b.height))
    dr = ImageDraw.Draw(out)

    def font(sz, bold=False):
        for n in (("DejaVuSans-Bold.ttf", "arialbd.ttf") if bold else ("DejaVuSans.ttf", "arial.ttf")):
            try:
                return ImageFont.truetype(n, sz)
            except OSError:
                pass
        return ImageFont.load_default()
    dr.text((30, 22), f"SpO2 Monitor – hộp in 3D  ·  {W:.0f} × {D:.0f} × {H:.0f} mm  ·  PLA/PETG", font=font(40, True), fill=(20, 30, 50))
    f = font(26)
    dr.text((30, 105), "Lắp ráp (nắp nhấc lên 30 mm)", font=f, fill=(60, 60, 60))
    dr.text((a.width + 20, 105), "Nắp – tư thế in (mặt trên úp xuống bàn)", font=f, fill=(60, 60, 60))
    dr.text((a.width + 20, 105 + b.height), "Đế – tư thế in", font=f, fill=(60, 60, 60))
    out.save(os.path.join(HERE, "preview_final.png"))
    shutil.rmtree(tmp, ignore_errors=True)
    print("Da luu preview_final.png")


if __name__ == "__main__":
    export_all()
