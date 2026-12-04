-- ═══ ใบลาออกฉุกเฉินที่ทีมคีย์เอง (เจ้าของ 4 ธ.ค. 2569) ═══
-- "เรื่องคีย์ฉุกเฉินเพื่อ match คน" — ทีมได้ข้อความแจ้งลาออกกรณีฉุกเฉินก่อน ERP ออกใบขอ
-- เปิดเป็นใบขอชั่วคราวในหน้าจับคู่งาน (ปุ่ม "+ ใบฉุกเฉิน") · id ในระบบ = `siamraj-pre:EMG-0001`
-- ช่องที่ตัวจับคู่/AI ต้องใช้บังคับกรอก: จำนวนคน · เพศ · อายุ · รายได้ · ใบขับขี่
-- ไม่นับในตัวเลขหน้าภาพรวม (เจ้าของ "ไม่นับไปก่อนถ้านับตอนไหนจะบอก") · ปิดแล้วไม่ลบแถว
-- ตารางใหม่ ไม่แตะของเดิม · ตั้ง lock_timeout กันรอคิว
set lock_timeout = '5s';

create sequence if not exists emergency_request_no_seq;

create table if not exists emergency_requests (
  id uuid primary key default gen_random_uuid(),
  request_no text not null unique default ('EMG-' || lpad(nextval('emergency_request_no_seq')::text, 4, '0')),
  site_code text not null,
  unit_name text not null,
  department_code text null,
  position text not null,
  headcount int not null check (headcount between 1 and 999),
  required_date date not null,
  work_time text null,
  work_place text not null,
  gender text not null check (gender in ('ชาย', 'หญิง', 'ไม่จำกัด')),
  age_min int null check (age_min between 15 and 80),
  age_max int null check (age_max between 15 and 80),
  income int not null check (income > 0),
  license text not null,
  vehicle text null,
  resigned_name text null,
  resigned_reason text null,
  contact_name text null,
  contact_phone text null,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by text null,
  created_by_name text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz null,
  closed_by text null,
  check (age_min is not null or age_max is not null),
  check (age_min is null or age_max is null or age_min <= age_max)
);

create index if not exists emergency_requests_open_idx on emergency_requests (status, created_at desc);
