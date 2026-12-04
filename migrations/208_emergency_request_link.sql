-- ═══ ใบฉุกเฉินขั้น 2: ผูกกับใบขอจริงเมื่อ ERP ออกเลข (เจ้าของ 4 ธ.ค. 2569 Choice "ผูกให้อัตโนมัติ") ═══
-- ไซต์ + ตำแหน่งตรงกัน ใบจริงออกหลังวันคีย์ ใบเดียว = ผูกเอง · ตรงหลายใบ = เก็บรายการไว้ให้คนกดเลือก (ไม่เดา)
-- ผูกแล้ว status = 'linked' · ผู้สมัคร/ผลติดต่อ/ประกาศ ย้ายไปใบจริง (จด id ที่ย้ายไว้ใน link_result ถอยได้)
-- เพิ่มคอลัมน์ + ขยายสถานะเท่านั้น ไม่แตะแถวเดิม · ตารางของ Jarvis เอง
set lock_timeout = '5s';

alter table emergency_requests add column if not exists linked_job_id text null;
alter table emergency_requests add column if not exists linked_at timestamptz null;
alter table emergency_requests add column if not exists linked_by text null;
alter table emergency_requests add column if not exists link_candidates jsonb null;
alter table emergency_requests add column if not exists link_result jsonb null;
alter table emergency_requests drop constraint if exists emergency_requests_status_check;
alter table emergency_requests add constraint emergency_requests_status_check check (status in ('open', 'closed', 'linked'));
create unique index if not exists emergency_requests_linked_job_uq on emergency_requests (linked_job_id) where linked_job_id is not null;
