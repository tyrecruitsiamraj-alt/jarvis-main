/**
 * ประกาศรับสมัคร — นิยามกลางที่ทั้งหน้าเว็บและ API ใช้ร่วมกัน
 *
 * โค้ดชุดนี้ถูก import จากทั้ง `src/` และ `api/` เจตนาให้เป็นแหล่งความจริงเดียว
 * (แพตเทิร์นเดียวกับ `matchingListFilter.ts` ที่รัน 2 ฝั่ง)
 */
import { isAppDepartmentCode } from './departmentCodes';

/**
 * ประเภทของ "กล่องลอย" — ประกาศที่ไม่ได้ผูกกับใบขอจาก ERP
 * 🔴 14 ต.ค. 2569: ย้ายไปตาราง `recruit_posting_kinds` (144) แก้จาก "ตั้งค่าบอร์ด › ประเภทกล่อง" ได้
 * ชุดนี้เหลือเป็นค่าเริ่ม/ทางถอยตอนยังไม่ migrate · จอใช้ `fetchRecruitPostingKinds` (`recruitPostingKindsApi.ts`)
 */
export const STANDALONE_POSTING_KINDS = [
  { code: 'thai_executive', label: 'ผู้บริหารคนไทย' },
  { code: 'foreign_executive', label: 'ผู้บริหารต่างชาติ' },
  { code: 'central', label: 'ส่วนกลาง' },
  { code: 'valet', label: 'Valet parking' },
  { code: 'government', label: 'ราชการ' },
] as const;

/** รหัสประเภทกล่อง — ชุดเริ่ม 5 ตัว + ตัวที่เพิ่มจากหน้าเว็บ (`k_xxxxxxxx`) */
export type StandalonePostingKind = string;

/** ประเภทกล่องหนึ่งแถว (master `recruit_posting_kinds`) */
export type RecruitPostingKind = {
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
  /** คำถามของฟอร์มกล่อง แบบ Google Form (203 · 30 พ.ย. 2569 · `boxForm.ts`) — ไม่มี = ฟอร์มมาตรฐาน */
  questions?: import('./boxForm').BoxQuestion[];
  /** true = ใบจากลิงก์ของกล่องนี้ AI ไม่โทร */
  noAiCall?: boolean;
};

/** รูปรหัสที่รับ — ตรวจว่ามีจริง/เปิดอยู่ที่ฝั่ง API (`isActivePostingKind`) */
export function isStandalonePostingKind(value: unknown): value is StandalonePostingKind {
  return typeof value === 'string' && /^[a-z0-9_]{2,64}$/.test(value);
}

export function standalonePostingKindLabel(code: string | null | undefined): string {
  if (!code) return '';
  return STANDALONE_POSTING_KINDS.find((k) => k.code === code)?.label ?? code;
}

export type RecruitPostingStatus = 'open' | 'closed';

export type RecruitChannel = {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  isActive: boolean;
  /** ช่องทางรองของช่องทางนี้ (เติมเฉพาะตอนดึงเป็นทรี) */
  children?: RecruitChannel[];
  /** จำนวนช่องทางรอง (เติมเฉพาะตอนดึงแบบ roots — ทรีไม่ใช้ นับจาก children เอาเอง) */
  childCount?: number;
  /**
   * ชื่อช่องทางหลักของแถวนี้ (เติมเฉพาะตอนดึงมุมมอง "ช่องทางรอง" ข้ามพ่อ)
   * ⚠️ จำเป็นเพราะชื่อช่องทางรองซ้ำกันข้ามพ่อได้จริง — ของจริงมีชื่อลูกซ้ำในพ่อเดียวกัน 53 คู่
   */
  parentName?: string | null;
  /**
   * คนนำเข้าของผู้สมัครที่มาเองทางช่องทางนี้ (TikTok Live · LINE Broadcast · สมัครเองหน้าเว็บ) — ตั้งที่หน้าจัดช่องทาง
   * เจ้าของ 2 ธ.ค. 2569 "ให้เป็นว่านไปถ้ามาจาก Tiktok live แต่ถ้ามาจาก line broadcast ให้เป็นเจมส์" · null = ไม่ตั้ง
   */
  defaultImporterUserId?: string | null;
  defaultImporterName?: string | null;
};

/**
 * ผลค้นหาช่องทาง — แบนพร้อมชื่อพ่อ เพราะช่องทางรองชื่อซ้ำกันข้ามพ่อได้
 * (ข้อมูลจริงจาก iRecruit: ช่องย่อย 4,347 ตัวอยู่ใต้พ่อ 43 ตัว)
 */
export type RecruitChannelMatch = {
  id: string;
  name: string;
  parentId: string | null;
  parentName: string | null;
  isActive: boolean;
};

/** ป้ายที่คนอ่าน — "พ่อ · ลูก" หรือชื่อเดี่ยวถ้าเป็นช่องทางหลัก */
export function recruitChannelLabel(m: RecruitChannelMatch): string {
  return m.parentName ? `${m.parentName} · ${m.name}` : m.name;
}

export type RecruitPostingLink = {
  id: string;
  channelId: string | null;
  channelLabel: string | null;
  code: string;
  note: string | null;
  hitCount: number;
  createdAt: string;
  /** จำนวนใบสมัครที่เข้ามาทางลิงก์นี้ */
  applicationCount?: number;
  /**
   * ผู้รับผิดชอบของลิงก์ = คนที่เลือกตอน Gen link (190 · 19 พ.ย. 2569) › คนที่กดสร้าง (28 ต.ค. 2569)
   * null = ลิงก์เก่า ใช้ผู้รับผิดชอบของประกาศ · คนกดจริงอยู่ในฐาน (`created_by_*`) ไว้ตรวจย้อน
   */
  createdByName?: string | null;
  /** รหัสกลุ่ม Facebook ของลิงก์ (4 พ.ย. 2569) · ลิงก์ของกลุ่มแยกด้วยรหัสนี้ ไม่ใช่ชื่อ · null = ไม่ใช่ลิงก์กลุ่ม/ลิงก์เก่า */
  fbGroupId?: string | null;
};

/**
 * ═══ ประกาศแบบย่อสำหรับการ์ดกล่องงาน (`?slim=1` · 3 ธ.ค. 2569 เจ้าของ "ไล่เช็คทุกหน้าว่าหน้าไหนช้า") ═══
 * การ์ดใช้ลิงก์แค่ 3 อย่าง: ยอดคลิกรวมต่อช่องทาง · ยอดคลิกรวมของใบ · Gen link ล่าสุด (เวลา + คนกด)
 * ⇒ รวมลิงก์ที่ป้ายช่องทางเดียวกันเป็นแถวเดียว: คลิกรวม · เวลา/คนของลิงก์ล่าสุด — เดิมส่งลิงก์ทุกตัว 7,965 ลิงก์ (3.7 MB)
 * ลิงก์กลุ่ม Facebook มีป้ายของแต่ละกลุ่ม (6,348 ป้าย) และการ์ดโชว์แค่ 3 ช่องทางแรก ⇒ ช่องทางที่ 4 ขึ้นไปรวมเป็นแถว "อื่น ๆ" แถวเดียว
 *   (ยอดคลิกรวมของใบ · Gen link ล่าสุด ยังเท่าเดิม · แถวนี้อยู่หลัง 3 ช่องทางจริงเสมอ จึงไม่ขึ้นเป็นชิป)
 * ห้ามใช้ข้อมูลแบบย่อกับป๊อปที่ต้องการลิงก์จริง (รหัสลิงก์ · โน้ต) — ป๊อปพวกนั้นโหลดประกาศของใบเองอยู่แล้ว
 */
export function collapsePostingLinks<P extends { links: RecruitPostingLink[] }>(posting: P): P {
  const byLabel = new Map<string, RecruitPostingLink>();
  for (const l of posting.links) {
    const key = l.channelLabel ?? '';
    const cur = byLabel.get(key);
    if (!cur) {
      byLabel.set(key, { id: l.id, channelId: null, channelLabel: l.channelLabel, code: '', note: null, hitCount: l.hitCount ?? 0, createdAt: l.createdAt, createdByName: l.createdByName ?? null, fbGroupId: null });
      continue;
    }
    cur.hitCount += l.hitCount ?? 0;
    if (l.createdAt > cur.createdAt) {
      cur.createdAt = l.createdAt;
      cur.createdByName = l.createdByName ?? null;
    }
  }
  const list = [...byLabel.values()];
  if (list.length <= SLIM_CHANNELS_SHOWN) return { ...posting, links: list };
  const rest = list.slice(SLIM_CHANNELS_SHOWN + 1).reduce((acc, l) => {
    acc.hitCount += l.hitCount;
    if (l.createdAt > acc.createdAt) {
      acc.createdAt = l.createdAt;
      acc.createdByName = l.createdByName ?? null;
    }
    return acc;
  }, { ...list[SLIM_CHANNELS_SHOWN], channelLabel: 'อื่น ๆ' });
  return { ...posting, links: [...list.slice(0, SLIM_CHANNELS_SHOWN), rest] };
}
/** ชิปช่องทางบนการ์ดกล่องงานโชว์ 3 อันแรก (`JobBoardView` · slice(0, 3)) */
const SLIM_CHANNELS_SHOWN = 3;

export type RecruitPosting = {
  id: string;
  jobId: string | null;
  standaloneKind: StandalonePostingKind | null;
  departmentCode: string | null;
  title: string;
  detail: string | null;
  locationText: string | null;
  salaryText: string | null;
  contactName: string | null;
  contactPhone: string | null;
  /** ข้อมูลที่ระบบเดิมเก็บตอนสร้างลิงก์ (เจ้าของสั่ง 11 ส.ค. 2569) */
  positionName: string | null;
  province: string | null;
  responsibleName: string | null;
  specificType: string | null;
  /** 'rm' = ฟอร์มทั่วไป · 'global' = ฟอร์มที่แนบเอกสารได้ */
  formType: string;
  status: RecruitPostingStatus;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  links: RecruitPostingLink[];
  /** จำนวนใบสมัครทั้งหมดของประกาศนี้ */
  applicationCount?: number;
};

/**
 * ผู้รับผิดชอบของลิงก์เลือกจากสายงานเหล่านี้ (เจ้าของ 19 พ.ย. 2569 "พวกนี้มีเจ้าหน้าที่สรรหารับผิดชอบ" ·
 * ตอบต่อ "หมายถึงให้มีชื่อเจ้าหน้าที่สรรหาด้วย" = ทีม Online เดิม + สายสรรหา)
 * ฟอร์ม Gen link โหลด `/api/app-user-names?lane=` ทีละสาย · API ตรวจด้วยชุดเดียวกัน (`resolveLinkResponsible`)
 */
export const LINK_RESPONSIBLE_LANES = ['recruiter', 'online'] as const;
/** API ตอบ 400 ข้อความนี้เมื่อ id ที่ส่งมาไม่ใช่เจ้าหน้าที่ในรายชื่อ (ขึ้นต้น "ต้องเลือก" = ตัวจับ 400 ของ recruit-postings) */
export const LINK_RESPONSIBLE_INVALID = 'ต้องเลือกเจ้าหน้าที่สรรหาจากรายชื่อ';

/** เส้นทางสาธารณะของลิงก์ — ใช้ทั้งตอนสร้างและตอน resolve */
export function applyLinkPath(code: string): string {
  return `/apply/p/${encodeURIComponent(code)}`;
}

/**
 * ตรวจข้อมูลก่อนสร้างประกาศ — คืนข้อความผิดพลาด หรือ null เมื่อผ่าน
 * ใช้ทั้งฝั่งฟอร์ม (กันกดส่งทั้งที่ยังไม่ครบ) และฝั่ง API (กันยิงตรง)
 */
export function validatePostingInput(input: {
  jobId?: string | null;
  standaloneKind?: string | null;
  departmentCode?: string | null;
  title?: string | null;
}): string | null {
  const title = (input.title || '').trim();
  if (!title) return 'ต้องระบุหัวข้อประกาศ';
  if (title.length > 200) return 'หัวข้อประกาศยาวเกิน 200 ตัวอักษร';

  const hasJob = !!(input.jobId || '').trim();
  if (hasJob) return null;

  // ประกาศลอย — ต้องบอกว่าเป็นกล่องประเภทไหน และอยู่ BU ไหน
  if (!isStandalonePostingKind(input.standaloneKind)) {
    return 'ประกาศที่ไม่ผูกใบขอ ต้องเลือกประเภทกล่อง';
  }
  if (!isAppDepartmentCode(input.departmentCode)) {
    // ไม่มีใบขอให้ดึง BU มา ถ้าปล่อยว่างจะกลายเป็นประกาศที่ทุกแผนกเห็น
    // · 24 พ.ย. 2569 ต้องเป็น BU จริง (เดิมหน้าเว็บใส่ LBD ให้เองเมื่อกล่องใหม่ ⇒ "รับสมัครพนักงานสวน" ไปอยู่ LBD 8 คน)
    return 'ประกาศที่ไม่ผูกใบขอ ต้องเลือก BU';
  }
  return null;
}

/**
 * ผู้รับผิดชอบของลิงก์ (เจ้าของ 28 ต.ค. 2569 "บอกเพิ่มหน่อยว่าลิงก์นี้ใครรับผิดชอบ · มันจะมีคนอื่นสร้างด้วย")
 * = คนที่กดสร้างลิงก์ (ระบบรู้จากบัญชีที่ล็อกอิน) → ลิงก์เก่า: ผู้รับผิดชอบของประกาศ → คนสร้างประกาศ (ตัดโดเมนอีเมล)
 */
/**
 * ชื่อบนบรรทัด "Gen link ล่าสุด … โดย …" ของการ์ดกล่องลอย (เจ้าของ 2 พ.ย. 2569)
 * 19 พ.ย. 2569 (เจ้าของ "ตอน gen link เพิ่มให้สามารถเลือกคนรับผิดชอบด้วยเลย"): `link.createdByName` จาก API
 * = ผู้รับผิดชอบที่เลือกตอน Gen › คนกด (`linkOwnerSql`) ⇒ บรรทัดนี้บอกผู้รับผิดชอบของลิงก์ · ไม่ใช่ผู้รับผิดชอบของประกาศ (QA 2 พ.ย.)
 * ลิงก์เก่า (ก่อน 28 ต.ค. 2569) ใช้คนสร้างประกาศได้เฉพาะลิงก์ที่สร้างพร้อมประกาศ (ห่างไม่เกิน 5 นาที) · ไม่รู้ = null (ไม่เดาชื่อ)
 */
export function postingLinkCreator(
  link: Pick<RecruitPostingLink, 'createdByName' | 'createdAt'>,
  posting: Pick<RecruitPosting, 'createdByName' | 'createdAt'> | null | undefined,
): string | null {
  const strip = (v: string | null | undefined) => {
    const t = v?.trim();
    return t ? (t.includes('@') ? t.split('@')[0] : t) : null;
  };
  const byLink = strip(link.createdByName);
  if (byLink) return byLink;
  if (!posting) return null;
  const gap = Math.abs(new Date(link.createdAt).getTime() - new Date(posting.createdAt).getTime());
  return Number.isFinite(gap) && gap <= 5 * 60_000 ? strip(posting.createdByName) : null;
}

export function postingLinkOwner(
  link: Pick<RecruitPostingLink, 'createdByName'>,
  posting: Pick<RecruitPosting, 'responsibleName' | 'createdByName'> | null | undefined,
): string | null {
  const byLink = link.createdByName?.trim();
  if (byLink) return byLink.includes('@') ? byLink.split('@')[0] : byLink;
  const resp = posting?.responsibleName?.trim();
  if (resp) return resp;
  const creator = posting?.createdByName?.trim();
  return creator ? creator.split('@')[0] : null;
}
