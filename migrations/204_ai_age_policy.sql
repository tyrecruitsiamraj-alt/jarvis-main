-- ═══ อายุที่ AI ไม่โทร แยกตาม BU (เจ้าของ 30 พ.ย. 2569 "ปรับเรื่องอายุที่จะไม่ส่งโทรหน่อย ขอหน้าตั้งค่าหน่อย" · Choice "แยกตาม BU") ═══
-- เดิมตายตัว 58 ปีขึ้นไปในโค้ด · ตั้งได้ที่ ตั้งค่า › อายุที่ AI ไม่โทร · ความหมาย/normalize อยู่ src/lib/aiAgePolicy.ts ที่เดียว
-- payload: { "fallback": 58, "byBu": { "LBD": 58, "LBA": 58, "LM": 58, "DS": 58, "SN": 58 } } · null = ไม่กันตามอายุ
-- แพตเทิร์นเดียวกับ 073 (app_call_followup_policy) · เพิ่มอย่างเดียว · ค่าเริ่ม = พฤติกรรมเดิมเป๊ะ
set lock_timeout = '5s';

create table if not exists app_ai_age_policy (
  id text primary key default 'default',
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by_name text null
);

insert into app_ai_age_policy (id, payload)
values ('default', '{"fallback":58,"byBu":{"LBD":58,"LBA":58,"LM":58,"DS":58,"SN":58}}'::jsonb)
on conflict (id) do nothing;
