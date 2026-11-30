-- ═══ ฟอร์มของกล่องลอย แบบ Google Form (เจ้าของ 30 พ.ย. 2569) ═══
-- "ต้องเลือกจากกล่องเลยตอนสร้างว่ากล่องนี้ใช้ฟอร์มอะไร แล้วให้ส่ง AI ไหม ฟอร์มไหนมีช่องกรอกแค่ไหน" + "ตั้งได้แบบ Google form บังคับกรอกไหม"
-- คำถามเก็บเป็น jsonb ในกล่อง · เพิ่มคอลัมน์อย่างเดียว ค่าเริ่ม = ไม่มีคำถามเพิ่ม + ส่ง AI ตามเดิม
set lock_timeout = '5s';
alter table if exists recruit_posting_kinds add column if not exists form_questions jsonb not null default '[]'::jsonb;
alter table if exists recruit_posting_kinds add column if not exists no_ai_call boolean not null default false;
