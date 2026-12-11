# Hộp in 3D – hướng dẫn chỉnh thông số và xuất STL

| File | Dùng để |
|---|---|
| `enclosure.scad` | **File gốc có tham số**: sửa số rồi xuất STL mới |
| `enclosure_base.stl` | Đế hộp, in ngay được (theo số ước lượng) |
| `enclosure_lid.stl` | Nắp hộp, **đã lật úp** sẵn (mặt nắp nằm trên bàn in) |
| `preview.png` | Ảnh xem trước |
| `lid_template_1to1.pdf` | Mẫu giấy 1:1 mặt nắp (A4) – in 100% rồi đặt lên PCB soát vị trí lỗ trước khi đặt in |
| `print_order_spec.txt` | Yêu cầu in gửi bên in 3D (vật liệu, thông số, phụ kiện) |
| `enclosure_print_package.zip` | Gói gửi bên in: 2 STL + bản vẽ + yêu cầu in |

Tạo lại mẫu giấy sau khi sửa thông số: `openscad -o enclosure/lid_template.svg -D 'part="template"' enclosure/enclosure.scad` rồi `python tools/make_lid_template.py`.

Kích thước hiện tại: **142 × 122 × 54 mm** (PCB 124 × 100 đo thật). Vít ghép: **4 × M3×30** bắt từ đáy lên.

## Sửa thông số

1. Cài **OpenSCAD** (miễn phí): https://openscad.org/downloads.html
2. Mở `enclosure.scad`, bật **Window → Customizer**. Bảng bên phải hiện các nhóm thông số có chú thích tiếng Việt.
3. Sửa số, bấm **F5** để xem nhanh.
4. Ở mục **Chọn chi tiết**, chọn `Đế (in)` → bấm **F6** (Render) → **File → Export → Export as STL**. Làm lại tương tự với `Nắp (in - đã lật úp)`.
   Chọn `Xem mặt cắt` để kiểm tra bên trong: PCB màu xanh, shield LCD màu đỏ, module cảm biến màu tím.
5. Muốn lưu bộ số đã sửa: bấm dấu **+** ở đầu bảng Customizer và đặt tên.

## Cách đo để điền số

Đặt PCB giống ảnh chụp: LM2596 và MAX30102 ở phía trên (**phía sau**), màn LCD ở dưới bên trái.
Mọi toạ độ linh kiện đo bằng thước kẹp, tính từ **góc trên-trái của PCB**:
- **x**: khoảng cách từ mép trái PCB sang phải.
- **y**: khoảng cách từ mép trên PCB (mép sau) xuống dưới. Nếu linh kiện nhô ra ngoài mép thì y mang giá trị âm.

Nên đo các thông số sau trước khi in (theo thứ tự quan trọng):

| Thông số | Đo gì |
|---|---|
| `pcb_w`, `pcb_d` | Kích thước PCB |
| `screen_x`, `screen_y` | Tâm **vùng sáng** của màn (không tính viền đen) |
| `sensor_x`, `sensor_y` | Tâm ô kính cảm biến trên module MAX30102 |
| `usb_x`, `usb_z` | Tâm cổng micro-USB. `usb_z` tính từ đáy hộp: bằng `pcb_z` + 1.6 + chiều cao từ mặt PCB tới tâm cổng |
| `pcb_z` | Độ cao kê PCB. Phải lớn hơn chiều cao đế pin 2×18650 (~21 mm) cộng đáy 2.5 mm |
| `lid_h` | Linh kiện cao nhất trên PCB (màn LCD, biến trở LM2596, tụ C1) + khoảng 4 mm + 2.5 mm mặt nắp |
| `press_pts` | 4 gân ép PCB từ nắp xuống. Nếu đụng linh kiện thì dời sang chỗ trống sát mép PCB |

`gap_left`, `gap_right`, `gap_back`, `gap_front` là khe hở giữa PCB và thành hộp. Kích thước ngoài của hộp tự tính theo các khe này. Cửa sổ OpenSCAD in dòng `Kich thuoc ngoai: ...` và độ dài vít cần dùng.

## Gợi ý in

- Vật liệu **PLA** hoặc **PETG**, lớp 0.2 mm, độ dày thành 4–5 đường in, infill 20%. Không cần support (lỗ USB và lỗ công tắc đủ nhỏ để in bắc cầu).
- In nắp ở tư thế úp như trong file STL, để mép cửa sổ màn hình và hốc ngón tay phẳng đẹp.
- Vòng chắn sáng quanh lỗ cảm biến nên **sơn đen** (hoặc in cả nắp màu tối) để giảm ánh sáng ngoài làm nhiễu SpO2.
- Lỗ trên trụ nắp Ø4.2 dùng cho **đai ốc nhiệt M3**. Nếu muốn bắt vít tự ren trực tiếp, đặt `lid_hole_d = 2.8`.
- Module MAX30102 phải được nâng lên bằng header nối dài (khoảng 16 mm) cho sát vòng chắn sáng.
- Nên in thử bản đã cắt mỏng (chỉ phần nắp) để kiểm tra vị trí lỗ trước khi in cả hộp.
