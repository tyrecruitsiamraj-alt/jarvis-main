/**
 * นำเข้าผู้สมัครจาก Excel — ฝั่งหน้าเว็บ (เส้น `/api/job-applications-import` · 1 ต.ค. 2569)
 * ไฟล์ตัวอย่างสร้างที่ API (SheetJS อยู่ฝั่ง server ตัวเดียว ไม่ต้องลากเข้าหน้าเว็บ)
 */
import { apiFetch } from '@/lib/apiFetch';
import { parseResponsibleNames } from '@/lib/userApi';
import type { ImportPreviewRow } from '@/lib/applicantImport';
import type { ImportDuplicate } from '@/lib/applicantImportDuplicates';

export type ApplicationImportResult = {
  dryRun: boolean;
  rows: ImportPreviewRow[];
  /** dry run = พร้อมบันทึกกี่แถว */
  ready?: number;
  /** บันทึกจริง = บันทึกได้กี่แถว */
  inserted?: number;
  skipped: number;
  /** รายชื่อซ้ำ (เบอร์ที่มีในระบบแล้ว + ซ้ำในไฟล์) — 4 ต.ค. 2569 */
  duplicates?: ImportDuplicate[];
  /** ไฟล์ .xlsx ของรายชื่อซ้ำ (base64) — มีเมื่อมีรายชื่อซ้ำ */
  duplicatesFileBase64?: string;
  /** นำเข้าตามกล่อง (dry run) — AI โทรใบนี้ไม่ได้เพราะอะไร · `null` = โทรได้ */
  ai_block?: string | null;
  /** นำเข้าตามกล่อง (บันทึกจริง) — ผลส่ง AI โทร */
  ai?: { queued: number; skipped: Array<{ name: string; reason: string }>; error?: string };
};

async function readError(r: Response, fallback: string): Promise<string> {
  const body = (await r.json().catch(() => null)) as { message?: string } | null;
  return body?.message || fallback;
}

/**
 * ชื่อให้ช่อง "ผู้รับผิดชอบ" (ป๊อปนำเข้า Excel + เพิ่มข้อมูลผู้สมัคร) — 11 ต.ค. 2569
 * 🔴 ห้ามกลับไปใช้ `/api/app-users` — เส้นนั้นเปิดเฉพาะ admin คนอื่นได้ลิสต์ว่าง ปุ่มนำเข้ากดไม่ได้ตลอด
 */
/** `lane` = เฉพาะสายงานนั้น + ชื่อเล่น (`label`) — ฟอร์มเพิ่มผู้สมัครใช้ 'recruiter' (21 ต.ค. 2569) */
export async function fetchResponsibleNames(lane?: string): Promise<Array<{ id: string; name: string; label?: string }>> {
  const r = await apiFetch(lane ? `/api/app-user-names?lane=${encodeURIComponent(lane)}` : '/api/app-user-names');
  if (!r.ok) throw new Error(await readError(r, 'โหลดรายชื่อคนนำเข้าไม่สำเร็จ'));
  return parseResponsibleNames(await r.json());
}

/** อ่านไฟล์เป็น base64 (ไม่รวม data: prefix) */
export function readFileAsBase64(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('อ่านไฟล์ไม่สำเร็จ'));
    reader.readAsDataURL(f);
  });
}

/** ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx) — สร้าง blob แล้วกดลิงก์ให้ (คืนหน่วยความจำทันที) */
export async function downloadApplicationImportTemplate(): Promise<void> {
  const r = await apiFetch('/api/job-applications-import');
  if (!r.ok) throw new Error(await readError(r, 'ดาวน์โหลดไฟล์ตัวอย่างไม่สำเร็จ'));
  const { filename, mime, dataBase64 } = (await r.json()) as { filename: string; mime: string; dataBase64: string };
  saveBase64File(filename, mime, dataBase64);
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** ดาวน์โหลดไฟล์รายชื่อซ้ำ (.xlsx ที่ API สร้างให้แล้ว) */
export function downloadImportDuplicates(dataBase64: string, filename = 'รายชื่อซ้ำ.xlsx'): void {
  saveBase64File(filename, XLSX_MIME, dataBase64);
}

function saveBase64File(filename: string, mime: string, dataBase64: string): void {
  const bytes = Uint8Array.from(atob(dataBase64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function runApplicationImport(input: {
  fileBase64: string;
  dryRun: boolean;
  responsibleName?: string | null;
  channelId?: string | null;
  channelLabel?: string | null;
  /** นำเข้าตามกล่อง (15 ต.ค. 2569) — ทุกแถวผูกใบขอนี้ + ส่ง AI โทรเลย */
  job?: { id: string; title?: string | null; unitName?: string | null } | null;
  /** PDPA (15 ต.ค. 2569) — บันทึกจริงต้องเป็น true (ยืนยันว่าผู้สมัครในไฟล์ยินยอมแล้ว) */
  pdpaConsent?: boolean;
  /** ติ๊ก "ส่งให้ AI โทร" (24 พ.ย. 2569) — ไม่ติ๊ก = AI ไม่โทร รอคนกดส่งเองจากแท็บผู้สมัคร */
  sendAi?: boolean;
  /** นำเข้าเข้ากล่องลอย (8 ธ.ค. 2569) — รหัสกล่อง + BU (บัญชีที่ดูทุก BU ต้องเลือก) · ผูกใบขอแล้วไม่ใช้ */
  standaloneKind?: string | null;
  departmentCode?: string | null;
}): Promise<ApplicationImportResult> {
  const r = await apiFetch('/api/job-applications-import', {
    method: 'POST',
    body: JSON.stringify({
      file_base64: input.fileBase64,
      dry_run: input.dryRun,
      responsible_name: input.responsibleName ?? null,
      channel_id: input.channelId ?? null,
      channel_label: input.channelLabel ?? null,
      pdpa_consent: input.pdpaConsent === true,
      send_ai: input.sendAi === true,
      ...(input.job ? { job_id: input.job.id, job_title: input.job.title ?? null, unit_name: input.job.unitName ?? null } : {}),
      ...(!input.job && input.standaloneKind ? { standalone_kind: input.standaloneKind, department_code: input.departmentCode ?? null } : {}),
    }),
  });
  if (!r.ok) throw new Error(await readError(r, input.dryRun ? 'อ่านไฟล์ไม่สำเร็จ' : 'นำเข้าไม่สำเร็จ'));
  return (await r.json()) as ApplicationImportResult;
}

/**
 * เข้ากล่องลอยจากปุ่ม "หาผู้สมัครเพิ่ม" (8 ธ.ค. 2569) — รายชื่อเป็นแถว JSON แทนไฟล์ · กติกาเดียวกับนำเข้าไฟล์ทุกข้อ
 * `sendAi` = ตัวส่งอัตโนมัติโทรบททักทาย (ใบไม่ผูกใบขอ) · ไม่ติ๊ก = รอคนโทรเอง
 */
export async function importRowsToBox(input: {
  rows: ReadonlyArray<Record<string, string | number>>;
  standaloneKind: string;
  departmentCode: string | null;
  channelLabel: string;
  pdpaConsent: boolean;
  sendAi: boolean;
}): Promise<ApplicationImportResult> {
  const r = await apiFetch('/api/job-applications-import', {
    method: 'POST',
    body: JSON.stringify({
      rows: input.rows,
      dry_run: false,
      channel_label: input.channelLabel,
      pdpa_consent: input.pdpaConsent === true,
      send_ai: input.sendAi === true,
      standalone_kind: input.standaloneKind,
      department_code: input.departmentCode,
    }),
  });
  if (!r.ok) throw new Error(await readError(r, 'เข้ากล่องไม่สำเร็จ'));
  return (await r.json()) as ApplicationImportResult;
}

/** ตรวจไฟล์แนบก่อนส่ง — กติกาเดียวกับ server (`normalizeDocument`: PDF/JPG/PNG ≤ 3MB) · null = ใช้ได้ */
export function applicationDocumentProblem(f: File): string | null {
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(f.type)) return 'รองรับเฉพาะไฟล์ PDF, JPG หรือ PNG';
  if (f.size > 3 * 1024 * 1024) return 'ไฟล์ใหญ่เกินไป (สูงสุด 3MB)';
  return null;
}

/** แนบไฟล์ให้ใบที่นำเข้าแล้ว (เจ้าของ 12 พ.ย. 2569) — PDF/JPG/PNG ≤ 3MB ตรวจที่ server · แนบใหม่ = แทนไฟล์เดิม */
export async function attachApplicationDocument(id: string, f: File): Promise<string> {
  const base64 = await readFileAsBase64(f);
  const r = await apiFetch('/api/job-application-document', {
    method: 'POST',
    body: JSON.stringify({ id, document: { base64, filename: f.name, mime: f.type } }),
  });
  if (!r.ok) throw new Error(await readError(r, 'แนบไฟล์ไม่สำเร็จ'));
  return ((await r.json()) as { filename: string }).filename;
}
