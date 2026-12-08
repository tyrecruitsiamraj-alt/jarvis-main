-- ═══ ลิงก์สมัครพาไป LIFF ของ OA (เจ้าของ 8 ธ.ค. 2569 Choice "ลิงก์เดิมพาไป LIFF") ═══
-- ทีมบอทส่ง LIFF ต่อ OA มา: https://liff.line.me/<LIFF ID>?code=<รหัส apply-link> แทนแชต "สมัครงาน #รหัส"
-- BU ที่เปิดสวิตช์ "ลิงก์สมัครไป LINE" + ตั้ง LIFF ID = พาไป LIFF · ไม่ตั้ง = แชตแบบเดิม · เพิ่มคอลัมน์อย่างเดียว
set lock_timeout = '5s';

alter table bu_line_ids add column if not exists liff_id text null;
