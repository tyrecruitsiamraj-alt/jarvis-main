-- ═══ ลิงก์สมัครพาไปแชต LINE OA ของ BU (เจ้าของ 4 ธ.ค. 2569) ═══
-- "แค่เปลี่ยนจากไปหน้ากรอก เป็นไปหน้า แอดไลน์" · ลิงก์เดิม /apply/p/<รหัส> เปิดแชต OA พร้อมข้อความ "สมัครงาน #<รหัส>"
-- เปิดทีละ BU ที่ ตั้งค่า › แอดไลน์ประจำ BU · ค่าเริ่ม = ปิด (ลิงก์ไปหน้ากรอกเหมือนเดิม) · เพิ่มคอลัมน์อย่างเดียว
set lock_timeout = '5s';

alter table bu_line_ids add column if not exists apply_via_line boolean not null default false;
