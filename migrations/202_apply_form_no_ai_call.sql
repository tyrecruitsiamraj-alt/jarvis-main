-- ═══ ฟอร์มใบสมัคร: ตั้งได้ว่า "ไม่ส่ง AI โทร" (เจ้าของ 30 พ.ย. 2569 "ฟอร์มนี้ไม่ต้องส่ง Ai") ═══
-- ใบที่กรอกผ่านลิงก์ของฟอร์มที่ติ๊กไว้ = ไม่เข้าคิว AI โทรอัตโนมัติ · ฟอร์มเดิมทั้งหมด = ส่งตามเดิม (false)
-- เพิ่มอย่างเดียว ไม่แตะข้อมูลเดิม
set lock_timeout = '5s';

alter table if exists apply_forms add column if not exists no_ai_call boolean not null default false;
