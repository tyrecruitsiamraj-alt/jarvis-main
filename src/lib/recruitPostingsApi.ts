import { apiFetch, HttpError } from '@/lib/apiFetch';
import { readErrorMessage, readJsonSafe } from '@/lib/api';
import type { JobRequest } from '@/types';
import type {
  RecruitChannel,
  RecruitChannelMatch,
  RecruitPosting,
  RecruitPostingLink,
} from '@/lib/recruitPostings';

export async function fetchRecruitChannels(includeInactive = false): Promise<RecruitChannel[]> {
  const r = await apiFetch(`/api/recruit/channels${includeInactive ? '?all=1' : ''}`);
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดช่องทางไม่สำเร็จ'));
  const data = await readJsonSafe<RecruitChannel[]>(r);
  return Array.isArray(data) ? data : [];
}

/** ช่องทางหลักอย่างเดียว + จำนวนลูก (ทรีเต็มใหญ่เกินกว่าจะโหลดทุกครั้ง) */
export async function fetchRecruitChannelRoots(includeInactive = false): Promise<RecruitChannel[]> {
  const r = await apiFetch(`/api/recruit/channels?roots=1${includeInactive ? '&all=1' : ''}`);
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดช่องทางไม่สำเร็จ'));
  const data = await readJsonSafe<RecruitChannel[]>(r);
  return Array.isArray(data) ? data : [];
}

/** ค้นหาช่องทาง (ค้นทั้งชื่อช่องย่อยและชื่อช่องหลัก) */
export async function searchRecruitChannels(
  q: string,
  options: { includeInactive?: boolean; limit?: number } = {},
): Promise<RecruitChannelMatch[]> {
  const params = new URLSearchParams({ q });
  if (options.includeInactive) params.set('all', '1');
  if (options.limit) params.set('limit', String(options.limit));
  const r = await apiFetch(`/api/recruit/channels?${params.toString()}`);
  if (!r.ok) throw new Error(await readErrorMessage(r, 'ค้นหาช่องทางไม่สำเร็จ'));
  const data = await readJsonSafe<RecruitChannelMatch[]>(r);
  return Array.isArray(data) ? data : [];
}

/** ช่องทางรองของพ่อหนึ่งตัว แบ่งหน้า */
export async function fetchRecruitChannelChildren(
  parentId: string,
  options: { includeInactive?: boolean; limit?: number; offset?: number; q?: string } = {},
): Promise<{ items: RecruitChannel[]; total: number }> {
  const params = new URLSearchParams({ parent: parentId });
  if (options.includeInactive) params.set('all', '1');
  if (options.limit) params.set('limit', String(options.limit));
  if (options.offset) params.set('offset', String(options.offset));
  if (options.q) params.set('childQ', options.q);
  const r = await apiFetch(`/api/recruit/channels?${params.toString()}`);
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดช่องทางรองไม่สำเร็จ'));
  const data = await readJsonSafe<{ items: RecruitChannel[]; total: number }>(r);
  return { items: Array.isArray(data?.items) ? data.items : [], total: Number(data?.total) || 0 };
}


/** มุมมอง "ช่องทางหลัก" ของหน้าจัดช่องทาง — แบ่งหน้า + ค้นหาฝั่งเซิร์ฟเวอร์ */
export async function fetchRecruitChannelRootsPage(
  options: { includeInactive?: boolean; limit?: number; offset?: number; q?: string } = {},
): Promise<{ items: RecruitChannel[]; total: number }> {
  const params = new URLSearchParams({ view: 'roots' });
  if (options.includeInactive) params.set('all', '1');
  if (options.limit) params.set('limit', String(options.limit));
  if (options.offset) params.set('offset', String(options.offset));
  if (options.q) params.set('q', options.q);
  const r = await apiFetch(`/api/recruit/channels?${params.toString()}`);
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดช่องทางหลักไม่สำเร็จ'));
  const data = await readJsonSafe<{ items: RecruitChannel[]; total: number }>(r);
  return { items: Array.isArray(data?.items) ? data.items : [], total: Number(data?.total) || 0 };
}

/**
 * มุมมอง "ช่องทางรอง" ของหน้าจัดช่องทาง — ข้ามพ่อได้ (parentId ว่าง = ทุกพ่อ)
 * ⚠️ ของจริง 4,345 แถว ห้ามโหลดหมด — ต้องส่ง limit/offset ทุกครั้ง
 */
export async function fetchRecruitChannelSecondary(
  options: {
    parentId?: string | null;
    includeInactive?: boolean;
    limit?: number;
    offset?: number;
    q?: string;
  } = {},
): Promise<{ items: RecruitChannel[]; total: number }> {
  const params = new URLSearchParams({ view: 'children' });
  if (options.parentId) params.set('parent', options.parentId);
  if (options.includeInactive) params.set('all', '1');
  if (options.limit) params.set('limit', String(options.limit));
  if (options.offset) params.set('offset', String(options.offset));
  if (options.q) params.set('q', options.q);
  const r = await apiFetch(`/api/recruit/channels?${params.toString()}`);
  if (!r.ok) throw new Error(await readErrorMessage(r, 'โหลดช่องทางรองไม่สำเร็จ'));
  const data = await readJsonSafe<{ items: RecruitChannel[]; total: number }>(r);
  return { items: Array.isArray(data?.items) ? data.items : [], total: Number(data?.total) || 0 };
}

export async function createRecruitChannel(input: {
  parentId?: string | null;
  name: string;
}): Promise<RecruitChannel> {
  const r = await apiFetch('/api/recruit/channels', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'เพิ่มช่องทางไม่สำเร็จ'));
  return (await readJsonSafe<RecruitChannel>(r)) as RecruitChannel;
}

export async function updateRecruitChannel(
  id: string,
  patch: { name?: string; isActive?: boolean; parentId?: string | null; defaultImporterUserId?: string | null },
): Promise<void> {
  const r = await apiFetch('/api/recruit/channels', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, ...patch }),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'แก้ช่องทางไม่สำเร็จ'));
}

export async function deleteRecruitChannel(id: string): Promise<void> {
  const r = await apiFetch(`/api/recruit/channels?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'ลบช่องทางไม่สำเร็จ'));
}

export async function fetchRecruitPostings(options: {
  jobId?: string | null;
  standaloneOnly?: boolean;
  /** ลิงก์รวมต่อช่องทาง (การ์ดกล่องงาน · `collapsePostingLinks`) — ห้ามใช้กับป๊อปที่ต้องการลิงก์จริง */
  slim?: boolean;
} = {}): Promise<RecruitPosting[]> {
  const params = new URLSearchParams();
  if (options.jobId) params.set('jobId', options.jobId);
  if (options.standaloneOnly) params.set('standalone', '1');
  if (options.slim) params.set('slim', '1');
  const qs = params.toString();
  const r = await apiFetch(`/api/recruit/postings${qs ? `?${qs}` : ''}`);
  // พก status มาด้วย — หน้ากล่องงานต้องแยก "ไม่มีสิทธิ์" ออกจาก "ต่อไม่ติด" (ดู HttpError)
  if (!r.ok) throw new HttpError(r.status, await readErrorMessage(r, 'โหลดประกาศไม่สำเร็จ'));
  const data = await readJsonSafe<RecruitPosting[]>(r);
  return Array.isArray(data) ? data : [];
}

export type CreatePostingBody = {
  jobId?: string | null;
  standaloneKind?: string | null;
  departmentCode?: string | null;
  title: string;
  detail?: string | null;
  locationText?: string | null;
  salaryText?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  /** ข้อมูลที่ระบบเดิมเก็บตอนสร้างลิงก์ (ดู src/lib/recruitRmMasters.ts) */
  positionName?: string | null;
  province?: string | null;
  responsibleName?: string | null;
  /** ผู้รับผิดชอบของลิงก์ทุกอันที่สร้างรอบนี้ + ของประกาศ (19 พ.ย. 2569) · API ตรวจว่าเป็นเจ้าหน้าที่จริง · ไม่ส่ง = คนกด */
  responsibleUserId?: string | null;
  specificType?: string | null;
  formType?: string | null;
  /** ฟอร์มสมัคร (27 พ.ย. 2569 · ตั้งค่า › แบบฟอร์มใบสมัคร) · null = ฟอร์มมาตรฐาน */
  applyFormId?: number | null;
  channels?: Array<{ channelId?: string | null; label?: string | null; fbGroupId?: string | null }>;
};

export async function createRecruitPosting(body: CreatePostingBody): Promise<RecruitPosting> {
  const r = await apiFetch('/api/recruit/postings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'สร้างประกาศไม่สำเร็จ'));
  return (await readJsonSafe<RecruitPosting>(r)) as RecruitPosting;
}

export async function addPostingLink(
  postingId: string,
  input: {
    channelId?: string | null;
    channelLabel?: string | null;
    fbGroupId?: string | null;
    note?: string | null;
    /** ผู้รับผิดชอบของลิงก์ (19 พ.ย. 2569) · ไม่ส่ง = คนกด */
    responsibleUserId?: string | null;
  },
): Promise<RecruitPostingLink> {
  const r = await apiFetch('/api/recruit/postings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postingId, ...input }),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'เพิ่มลิงก์ไม่สำเร็จ'));
  return (await readJsonSafe<RecruitPostingLink>(r)) as RecruitPostingLink;
}

/** เนื้อหาประกาศที่แก้ได้ — BU/ใบขอแก้ไม่ได้ (ดู api/_lib/recruitPostings.ts) */
export type UpdatePostingBody = {
  title?: string;
  detail?: string | null;
  locationText?: string | null;
  salaryText?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
};

/** แก้เนื้อหาประกาศที่มีอยู่ — คืนประกาศหลังแก้ (พร้อมลิงก์/ยอดผู้สมัคร) */
export async function updateRecruitPosting(
  id: string,
  patch: UpdatePostingBody,
): Promise<RecruitPosting> {
  const r = await apiFetch('/api/recruit/postings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, ...patch }),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'แก้ประกาศไม่สำเร็จ'));
  return (await readJsonSafe<RecruitPosting>(r)) as RecruitPosting;
}

/** ย้าย BU ของประกาศลอย + ผู้สมัครที่มาจากประกาศนี้ (24 พ.ย. 2569) — คืนประกาศหลังย้าย + จำนวนผู้สมัครที่ย้าย */
export async function moveRecruitPostingBu(id: string, departmentCode: string): Promise<{ posting: RecruitPosting; moved: number }> {
  const r = await apiFetch('/api/recruit/postings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, departmentCode }),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'ย้าย BU ไม่สำเร็จ'));
  const d = (await readJsonSafe<RecruitPosting & { movedApplications?: number }>(r)) as RecruitPosting & { movedApplications?: number };
  return { posting: d, moved: Number(d?.movedApplications) || 0 };
}

export async function setPostingStatus(id: string, status: 'open' | 'closed'): Promise<void> {
  const r = await apiFetch('/api/recruit/postings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, status }),
  });
  if (!r.ok) throw new Error(await readErrorMessage(r, 'เปลี่ยนสถานะไม่สำเร็จ'));
}

export type PublicPostingInfo = {
  postingId: string;
  linkId: string;
  jobId: string | null;
  title: string;
  detail: string | null;
  locationText: string | null;
  salaryText: string | null;
  contactName: string | null;
  contactPhone: string | null;
  status: 'open' | 'closed';
  channelLabel: string | null;
  /** ฟอร์มมีช่องแนบเอกสาร (เลือกตอน Gen link · 23 พ.ย. 2569) · ไม่มีค่า = ไม่มีช่อง */
  attachDocuments?: boolean;
  /** ช่องเสริมของฟอร์มที่เลือกตอน Gen link (27 พ.ย. 2569) · [] = ฟอร์มมาตรฐาน */
  applyFields?: import('./applyForms').ApplyFormField[];
  /** คำถามของกล่อง แบบ Google Form (203 · 30 พ.ย. 2569) */
  boxQuestions?: import('./boxForm').BoxQuestion[];
  /** ใบงานรูปเดียวกับการ์ดหน้า /apply (6 ต.ค. 2569) · null = ใบไม่ผ่านด่าน/ไม่มีใบ ⇒ ใช้การ์ดประกาศ */
  job?: JobRequest | null;
  /** BU ของประกาศเปิด "ลิงก์สมัครพาไปแชต LINE" (207 · 4 ธ.ค. 2569) ⇒ หน้าลิงก์เปิดแชต OA แทนฟอร์ม · null = ฟอร์มเดิม */
  lineOaUrl?: string | null;
};

/** เปิดลิงก์สาธารณะ — ไม่ต้องล็อกอิน */
export async function fetchPublicPostingByCode(code: string): Promise<PublicPostingInfo | null> {
  const r = await apiFetch(`/api/public/apply-link?code=${encodeURIComponent(code)}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(await readErrorMessage(r, 'เปิดลิงก์ไม่สำเร็จ'));
  return (await readJsonSafe<PublicPostingInfo>(r)) as PublicPostingInfo;
}

/**
 * กลุ่ม Facebook ยอดทั้งหมด: คลิก · กรอก (เจ้าของ 10 พ.ย. 2569) — `byId` = `soGroupLinkKey` · `byName` = ชื่อกลุ่มตัวเล็ก (ลิงก์เก่าไม่มีรหัส)
 * โหลดครั้งเดียวต่อหน้า · null = อ่านไม่ได้ (ไม่ขึ้นเลข ไม่ขึ้น 0)
 */
export type FbGroupStat = { clicks: number; apps: number };
export type FbGroupStats = { byId: Record<string, FbGroupStat>; byName: Record<string, FbGroupStat> };
let fbGroupStatsOnce: Promise<FbGroupStats | null> | null = null;
export function fetchFbGroupStats(): Promise<FbGroupStats | null> {
  fbGroupStatsOnce ??= apiFetch('/api/recruit/postings?group_stats=1')
    .then(async (r) => (r.ok ? (((await readJsonSafe(r)) as { stats?: FbGroupStats | null } | null)?.stats ?? null) : null))
    .catch(() => null);
  return fbGroupStatsOnce;
}

/** สถิติของกลุ่มหนึ่ง — รหัสกลุ่มก่อน ไม่มีค่อยใช้ชื่อ (รวมกันถ้ามีทั้งสอง: ลิงก์ใหม่มีรหัส ลิงก์เก่ามีแต่ชื่อ) */
export function fbGroupStatOf(stats: FbGroupStats, key: string, name: string | null): FbGroupStat {
  const a = stats.byId[key];
  const b = name ? stats.byName[name.trim().toLowerCase()] : undefined;
  return { clicks: (a?.clicks ?? 0) + (b?.clicks ?? 0), apps: (a?.apps ?? 0) + (b?.apps ?? 0) };
}
