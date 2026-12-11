// =====================================================================
//  HỘP IN 3D – MÁY ĐO SpO2 & NHỊP MẠCH (ESP32 + MAX30102 + TFT 2.4")
//  File tham số: mở bằng OpenSCAD (openscad.org), bật Window > Customizer,
//  sửa số -> F6 (Render) -> File > Export > Export as STL.
//
//  Quy ước toạ độ linh kiện (đo bằng thước kẹp trên PCB thật):
//    x = khoảng cách từ MÉP TRÁI PCB (phía jack nguồn Power1)
//    y = khoảng cách từ MÉP SAU PCB (phía LM2596 / MAX30102) đi về phía trước
//    (đặt PCB như ảnh chụp: LM2596 ở trên, màn LCD ở dưới-trái)
//  Đơn vị: mm. PCB 124 x 100 đo thật; vị trí linh kiện tính từ ảnh theo kích thước này
//  (sai số ~1–2 mm) – nên in thử tấm nắp mỏng để kiểm tra trước khi in cả hộp.
// =====================================================================

/* [Chọn chi tiết] */
// all = xem lắp ráp; base/lid = xuất STL để in (nắp đã lật úp sẵn)
part = "all"; // [all:Xem lắp ráp, base:Đế (in), lid:Nắp (in - đã lật úp), section:Xem mặt cắt, template:Mẫu giấy 1:1 mặt nắp (xuất SVG)]
// Khoảng nhấc nắp khi xem lắp ráp
explode = 15; // [0:1:40]

/* [Kích thước PCB] */
pcb_w = 124;  // chiều ngang PCB (trái -> phải)
pcb_d = 100;   // chiều sâu PCB (sau -> trước)
pcb_t = 1.6;

/* [Khe hở PCB -> mặt trong thành hộp] */
gap_left = 6.5;   // dùng đầu cắm Dupont cho Power1/SWITCH1 thì tăng lên ~16
gap_right = 6.5;
gap_back = 12;    // phía sau rộng hơn để chứa module MAX30102 nhô ra + hốc ngón tay
gap_front = 5;

/* [Thành hộp] */
wall = 2.5;       // thành bên
floor_t = 2.5;    // đáy
top_t = 2.5;      // mặt nắp
corner_r = 5;     // bo góc ngoài

/* [Chiều cao] */
base_h = 28.5;      // chiều cao đế (tính cả đáy)
lid_h = 25.5;       // chiều cao nắp: mặt LCD (PCB đáy + 24) cách mặt dưới nắp 1.5 mm
pcb_z = 26;     // mặt dưới PCB tính từ đáy ngoài hộp (= đáy 2.5 + hộp pin 20 + chân hàn ~2.5 + hở 1)

/* [Màn hình LCD] */
// Board shield LCD (màu đỏ): mép trái và mép sau tính từ góc PCB
lcd_board_x = 9;
lcd_board_y = 42.7;
lcd_board_w = 68.6;
lcd_board_d = 53.3;
// Mặt kính lùi vào so với mép board shield (đo thật)
glass_in_left = 4;    // cạnh phía cáp FPC (bên trái)
glass_in_right = 7;   // cạnh phía nút reset (bên phải, gần ESP32)
glass_in_back = 5;
glass_in_front = 5;
// Cửa sổ khoét trên nắp: true = tự đặt giữa mặt kính
screen_auto = true;
screen_x = 41.8;      // chỉ dùng khi screen_auto = false (toạ độ PCB)
screen_y = 69.4;
screen_shift_x = 0;   // dịch cửa sổ so với tâm kính (khi auto)
screen_shift_y = 0;
screen_w = 51;        // kích thước lỗ (mặt dưới nắp) – vùng hiển thị thật ~49 x 36.7
screen_h = 39;
screen_chamfer = 2;   // vát mép (miệng trên rộng hơn mỗi bên)

/* [Cảm biến MAX30102 / chỗ đặt ngón tay] */
sensor_x = 106;  // tâm cửa sổ cảm biến (toạ độ PCB, y âm = nhô ra sau mép PCB)
sensor_y = 4;
finger_hole_d = 11;   // lỗ xuyên tới cảm biến
pocket_l = 26;        // hốc oval (dài theo trục x)
pocket_w = 16;
pocket_depth = 1.5;
pocket_shift = -3;    // dịch tâm hốc theo x so với cảm biến
ring_h = 1.0;         // vòng chắn sáng dưới nắp (in màu đen), cũng là đệm tì module
ring_t = 1.5;

/* [LED, còi, khe thoát nhiệt, nút bấm] */
led_x = 15.2;
led_y = 27.9;
led_d = 5.2;
buzzer_x = 101.1;
buzzer_y = 25.3;
buzzer_hole_d = 2;
buzzer_ring = 3.6;    // bán kính vòng 6 lỗ quanh lỗ giữa
vent_x = 47;        // góc trái-sau của cụm khe (toạ độ PCB)
vent_y = 4.5;
vent_n = 5;
vent_len = 30;
vent_w = 2;
vent_pitch = 3.5;
btn_en_x = 90.1;      // lỗ chọc nút EN / BOOT của ESP32
btn_boot_x = 106.9;
btn_y = 93.2;
btn_d = 3;

/* [Cổng USB (mặt trước) & công tắc (thành trái)] */
usb_x = 98.5;     // tâm cổng micro-USB (toạ độ PCB)
usb_z = 39.2;     // tâm cổng tính từ đáy ngoài hộp
usb_w = 12;
usb_h = 10;
switch_y = 21;  // vị trí công tắc gạt theo trục sau->trước (toạ độ PCB)
switch_z = 14;    // độ cao tâm lỗ tính từ đáy ngoài
switch_d = 6.5;   // MTS-102: 6.2–6.5

/* [Đỡ PCB và pin] */
pillar_d = 6;             // 4 trụ đỡ dưới PCB
pillar_inset = 3;         // tâm trụ cách góc PCB
// gân ép từ nắp xuống mép PCB (toạ độ PCB) – chỉnh nếu đụng linh kiện
press_pts = [[14.5, 1.5], [95, 1.5], [1.5, 33], [122.5, 33]];
press_d = 3;
bat_w = 77;               // đế pin 2x18650
bat_d = 41;
bat_rib_h = 4;            // gờ định vị đế pin trên đáy

/* [Vít ghép nắp - đế] */
post_d = 7;
post_inset = 5.5;         // tâm trụ cách mép ngoài
screw_d = 3.4;            // lỗ xuyên M3 ở đế
screw_head_d = 6.5;       // lỗ khoét đầu vít ở đáy
screw_head_h = 3;
lid_hole_d = 4.2;         // 4.2 = đai ốc nhiệt M3; 2.8 = bắt vít tự ren
lid_hole_depth = 7;
lip_h = 3;                // gờ lồng của nắp
lip_t = 1.2;
tol = 0.25;               // dung sai lắp ghép

$fn = 48;

// ===================================================================== tính toán
W = 2 * wall + gap_left + pcb_w + gap_right;
D = 2 * wall + gap_back + pcb_d + gap_front;
H = base_h + lid_h;
ox = wall + gap_left;                 // góc PCB (mép trái) trong hệ hộp
function X(px) = ox + px;
function Y(py) = D - (wall + gap_back + py);   // y hộp: 0 = mặt trước
pcb_top = pcb_z + pcb_t;
glass_x0 = lcd_board_x + glass_in_left;   glass_x1 = lcd_board_x + lcd_board_w - glass_in_right;
glass_y0 = lcd_board_y + glass_in_back;   glass_y1 = lcd_board_y + lcd_board_d - glass_in_front;
scr_x = screen_auto ? (glass_x0 + glass_x1) / 2 + screen_shift_x : screen_x;
scr_y = screen_auto ? (glass_y0 + glass_y1) / 2 + screen_shift_y : screen_y;
echo(str("Mat kinh LCD: ", glass_x1 - glass_x0, " x ", glass_y1 - glass_y0, " mm; tam cua so (toa do PCB): ", scr_x, ", ", scr_y));
lid_under = H - top_t;
posts = [[post_inset, post_inset], [W - post_inset, post_inset],
         [post_inset, D - post_inset], [W - post_inset, D - post_inset]];

echo(str("Kich thuoc ngoai: ", W, " x ", D, " x ", H, " mm"));
screw_max = base_h - screw_head_h + lid_hole_depth - 0.5;     // vít dài nhất không chạm đáy lỗ
std_len = [10, 12, 16, 20, 25, 30, 35, 40, 45, 50];
function pick(i) = (i < 0) ? 0 : (std_len[i] <= screw_max && std_len[i] >= screw_max - 7 + 0.5) ? std_len[i] : pick(i - 1);
echo(str("Vit ghep: 4 x M3 x ", pick(len(std_len) - 1), " (tu day len; toi da ", screw_max, " mm)"));

// ===================================================================== tiện ích
module rbox(w, d, h, r) {
  rr = max(r, 0.01);
  translate([rr, rr, 0]) linear_extrude(h) offset(r = rr) square([w - 2 * rr, d - 2 * rr]);
}
module inner_area(h, inset) {
  translate([inset, inset, 0]) rbox(W - 2 * inset, D - 2 * inset, h, max(corner_r - inset, 0.5));
}

// ===================================================================== ĐẾ
module base() {
  difference() {
    union() {
      difference() {
        rbox(W, D, base_h, corner_r);
        translate([0, 0, floor_t]) inner_area(base_h, wall);
      }
      for (p = posts) translate([p[0], p[1], 0]) cylinder(d = post_d, h = base_h);
      // trụ đỡ PCB
      for (c = [[pillar_inset, pillar_inset], [pcb_w - pillar_inset, pillar_inset],
                [pillar_inset, pcb_d - pillar_inset], [pcb_w - pillar_inset, pcb_d - pillar_inset]])
        translate([X(c[0]), Y(c[1]), 0]) cylinder(d = pillar_d, h = pcb_z);
      // gờ định vị đế pin (giữa hộp)
      bx = W / 2 - bat_w / 2; by = D / 2 - bat_d / 2;
      for (s = [[bx - 2, by + bat_d / 2 - 8, 2, 16], [bx + bat_w, by + bat_d / 2 - 8, 2, 16],
                [bx + bat_w / 2 - 10, by - 2, 20, 2], [bx + bat_w / 2 - 10, by + bat_d, 20, 2]])
        translate([s[0] - (s[0] > bx ? -0.5 : 0.5), s[1], 0]) cube([s[2], s[3], floor_t + bat_rib_h]);
    }
    // lỗ vít + khoét đầu vít
    for (p = posts) translate([p[0], p[1], -1]) {
      cylinder(d = screw_d, h = base_h + 2);
      cylinder(d = screw_head_d, h = screw_head_h + 1);
    }
    // công tắc gạt – thành trái
    translate([-1, Y(switch_y), switch_z]) rotate([0, 90, 0]) cylinder(d = switch_d, h = wall + 2);
  }
}

// ===================================================================== NẮP (toạ độ lắp ráp)
module lid() {
  difference() {
    union() {
      translate([0, 0, base_h]) difference() {
        rbox(W, D, lid_h, corner_r);
        translate([0, 0, -1]) inner_area(lid_h - top_t + 1, wall);
      }
      // gờ lồng xuống trong đế (nối với thành nắp bằng một vành 1.5 mm)
      difference() {
        union() {
          translate([0, 0, base_h - lip_h]) inner_area(lip_h + 0.01, wall + tol);
          translate([0, 0, base_h]) inner_area(1.5, wall - 0.01);
        }
        translate([0, 0, base_h - lip_h - 1]) inner_area(lip_h + 4, wall + tol + lip_t);
        for (p = posts) translate([p[0], p[1], base_h - lip_h - 1]) cylinder(d = post_d + 2, h = lip_h + 2);
      }
      // trụ vít
      for (p = posts) translate([p[0], p[1], base_h + 0.2]) cylinder(d = post_d, h = lid_h - 0.2);
      // gân ép PCB
      for (q = press_pts) translate([X(q[0]), Y(q[1]), pcb_top + 0.2]) cylinder(d = press_d, h = lid_under - pcb_top - 0.2 + 0.01);
      // vòng chắn sáng quanh lỗ cảm biến
      translate([X(sensor_x), Y(sensor_y), lid_under - ring_h]) difference() {
        cylinder(d = finger_hole_d + 2 * ring_t, h = ring_h + 0.01);
        translate([0, 0, -1]) cylinder(d = finger_hole_d, h = ring_h + 2);
      }
    }
    // lỗ đai ốc nhiệt / vít
    for (p = posts) translate([p[0], p[1], base_h - 0.1]) cylinder(d = lid_hole_d, h = lid_hole_depth);
    // cửa sổ màn hình (vát)
    translate([X(scr_x), Y(scr_y), lid_under - 0.01])
      hull() {
        translate([-screen_w / 2, -screen_h / 2, 0]) cube([screen_w, screen_h, 0.01]);
        translate([-screen_w / 2 - screen_chamfer, -screen_h / 2 - screen_chamfer, top_t + 0.02])
          cube([screen_w + 2 * screen_chamfer, screen_h + 2 * screen_chamfer, 0.01]);
      }
    // hốc ngón tay + lỗ xuyên
    translate([X(sensor_x) + pocket_shift, Y(sensor_y), H - pocket_depth])
      scale([pocket_l / 2, pocket_w / 2, 1]) cylinder(r = 1, h = pocket_depth + 1, $fn = 64);
    translate([X(sensor_x), Y(sensor_y), lid_under - ring_h - 1]) cylinder(d = finger_hole_d, h = top_t + ring_h + 2);
    // LED
    translate([X(led_x), Y(led_y), lid_under - 1]) cylinder(d = led_d, h = top_t + 2);
    // còi
    translate([X(buzzer_x), Y(buzzer_y), lid_under - 1]) {
      cylinder(d = buzzer_hole_d, h = top_t + 2, $fn = 16);
      for (a = [0:60:300]) rotate(a) translate([buzzer_ring, 0, 0]) cylinder(d = buzzer_hole_d, h = top_t + 2, $fn = 16);
    }
    // khe thoát nhiệt
    for (i = [0:vent_n - 1])
      translate([X(vent_x), Y(vent_y + i * vent_pitch) - vent_w, lid_under - 1])
        hull() {
          translate([vent_w / 2, vent_w / 2, 0]) cylinder(d = vent_w, h = top_t + 2, $fn = 16);
          translate([vent_len - vent_w / 2, vent_w / 2, 0]) cylinder(d = vent_w, h = top_t + 2, $fn = 16);
        }
    // nút EN / BOOT
    for (bx = [btn_en_x, btn_boot_x]) translate([X(bx), Y(btn_y), lid_under - 1]) cylinder(d = btn_d, h = top_t + 2, $fn = 24);
    // cổng USB – mặt trước
    translate([X(usb_x) - usb_w / 2, -1, usb_z - usb_h / 2]) cube([usb_w, wall + 2, usb_h]);
  }
}

// ===================================================================== PCB mô phỏng (chỉ để xem)
module pcb_ghost() {
  color("green", 0.5) translate([X(0), Y(pcb_d), pcb_z]) cube([pcb_w, pcb_d, pcb_t]);
  color("dimgray", 0.6) translate([W / 2 - bat_w / 2, D / 2 - bat_d / 2, floor_t]) cube([bat_w, bat_d, 21]);
  color("red", 0.4) translate([X(lcd_board_x), Y(lcd_board_y + lcd_board_d), pcb_top + 16.5]) cube([lcd_board_w, lcd_board_d, 1.6]);
  color("gray", 0.7) translate([X(glass_x0), Y(glass_y1), pcb_top + 18.1]) cube([glass_x1 - glass_x0, glass_y1 - glass_y0, 4.3]);   // mặt kính (đỉnh = PCB đáy + 24)
  color("purple", 0.8) translate([X(sensor_x) - 7, Y(sensor_y) - 5, lid_under - ring_h - 1.6]) cube([14, 13.7, 1.6]);
}

// ===================================================================== xuất
if (part == "base") base();
else if (part == "lid") translate([0, D, H]) rotate([180, 0, 0]) lid();   // lật úp mặt nắp xuống bàn in
else if (part == "template") {
  // mặt nắp nhìn từ trên, tỉ lệ 1:1 (lỗ ở kích thước thật mặt dưới nắp) – in ra giấy đặt lên PCB để kiểm tra
  projection(cut = true) translate([0, 0, -(lid_under + 0.3)]) lid();
}
else if (part == "section") difference() {
  union() { color("lightsteelblue") base(); color("lightblue") lid(); pcb_ghost(); }
  translate([-1, Y(scr_y), -1]) cube([W + 2, D, H + 2]);
}
else {
  color("lightsteelblue") base();
  color("lightblue") translate([0, 0, explode]) lid();
  pcb_ghost();
}
