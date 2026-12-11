import { normalizeAppDepartmentCode } from '../../src/lib/departmentCodes.js';
import { loadAiAgePolicy } from '../_lib/aiAgePolicyStore.js';
import { makeLimiter } from '../_lib/limiter.js';
import { checkFunctionAccess } from '../_lib/roleFunctionGrants.js';
import { loadNoCallByApplication } from '../_lib/applicantNoCall.js';
import { cancelApplication, isUndefinedTable, loadCancellations, restoreApplication } from '../_lib/applicationCancellations.js';
import { loadIrecruitDups, type IrecruitDup } from '../_lib/irecruitDuplicates.js';
import { loadIrecruitImportStatus } from '../_lib/irecruitApplicantImport.js';
import { recordApplicationConsent } from '../_lib/applicationConsent.js';
import { PDPA_CONSENT_REQUIRED_MESSAGE_STAFF } from '../../src/lib/pdpaConsent.js';
import { dbQuery, dbTransaction } from '../_lib/postgres.js';
import {
  withRbac,
  sendError,
  handleApiError,
  type ApiRes,
  type AuthedReq,
} from '../_lib/http.js';
import { readJsonBody, getString } from '../_lib/body.js';
import type { UserRole } from '../_lib/auth.js';
import { tableInAppSchema } from '../_lib/schema.js';
import { auditFromAuthed } from '../_lib/audit.js';
import { getSiamrajUnitRequestById, loadScopedJobIdSet } from '../_lib/siamrajUnitRequests.js';
import { publicJobPositionLabel } from '../../src/lib/unitRequestDisplay.js';
import { publicJobTitle } from '../../src/lib/publicJobTitle.js';
import type { JobRequest } from '../../src/types/index.js';
import { loadUserDepartmentScope } from '../_lib/departmentScope.js';
import {
  isApplicationInWriteScope,
  loadApplicationScopeRowOrNull,
  staffEntryDepartment,
} from '../_lib/applicationScope.js';
import { CALLED_SQL, IRECRUIT_LIST_SINCE, bucketCondition, isOverviewBucket, type OverviewBucket } from '../_lib/applicantOverviewSql.js';
import { backlogIds, isBacklogBucket } from './recruit-overview.js';
import { loadMatchingBuScope } from '../_lib/departmentScope.js';
import { pickDashboardBuSet } from '../_lib/homeBuSql.js';
import {
  applicationOriginColumn,
  applicationOriginExpr,
  isApplicationOrigin,
} from '../_lib/applicationOriginSql.js';
import {
  isSelectionStatus,
  normalizePrepChecklist,
  type SelectionStatus,
} from '../../src/lib/selectionProgress.js';
import { isCallChoice } from '../../src/lib/callChoiceGuard.js';
import {
  STAFF_INSERT_COLUMNS,
  STAFF_INSERT_VALUES,
  parseStaffApplication,
  staffInsertParams,
} from '../../src/lib/staffApplicationInput.js';
import { repeatStaffMessage } from '../../src/lib/applicationRepeat.js';
import { loadApplyCounts } from '../_lib/applicationApplyCount.js';
import { lockAndFindRepeat } from '../_lib/applicationRepeatGuard.js';
import { serverTimer } from '../_lib/serverTiming.js';
import { RM_PAGE_ROWS_TTL_MS, closedDaysOf, loadBoardJobs, pageSizeOf, parseRmListState, shortCache } from '../_lib/rmListPage.js';
import { attachAssignments, readUnitRequestListThroughCache } from './siamraj-unit-requests.js';
import { attachUnitSector } from '../_lib/unitSectorStore.js';
import { listSiamrajClosedRequests } from '../_lib/siamrajUnitRequests.js';
import { buildRmListModel } from '../../src/lib/rmListModel.js';
import { buildRmJobLookups } from '../../src/lib/rmLookups.js';
import { CONTACT_CHIPS, EMPTY_RM_FILTERS } from '../../src/lib/recruitRm.js';
import type { PublicApplication } from '../../src/lib/publicApplicationsApi.js';
import { boxBuFor, boxPostingBus, ensureStandaloneEntryPosting, parseStandaloneKind } from '../_lib/standaloneEntryPosting.js';
import {
  PROFILE_KEYS,
  changedProfilePatch,
  parseProfilePatch,
  profileDraftOf,
  profileFullName,
  type ProfilePatch,
} from '../../src/lib/applicantProfileEdit.js';
import { loadProgressByJobs, saveProgress } from '../_lib/selectionProgressStore.js';
import {
  cleanRmLicenseTypes,
  isRmSpecificType,
  normalizeRmPhone,
} from '../../src/lib/recruitRmMasters.js';
import {
  loadAppointmentByPhone,
  loadLatestAiAnswerByApplication,
  loadGreetingHeard,
  loadLatestCallOutcomeByPhone,
  loadLatestCallStateByPhone,
} from '../_lib/applicantCallOutcomes.js';
import { loadContactAppointments, loadLatestContactResults } from '../_lib/applicationContacts.js';
import { loadLatestAttendanceByApplication } from '../_lib/applicationAttendance.js';
import { loadAppointmentHistory } from '../_lib/appointmentHistory.js';
import { isEarlierAppointment } from '../../src/lib/appointmentAttendance.js';
import { staffEntryDepartmentFor } from '../_lib/applicationDepartment.js';
import { loadLatestScreeningByApplication } from '../_lib/applicationScreening.js';
import { loadBoardPhoneSet } from '../_lib/applicationBoardLink.js';
import { toE164Thai } from '../_lib/thaiPhone.js';
import { logError, logWarn } from '../_lib/logger.js';
import { loadStaffDisplay } from '../_lib/staffDisplay.js';
import { channelImporterSql, linkOwnerSql, linkRecruiterSql } from '../_lib/recruitPostings.js';

const tbl = tableInAppSchema('public_job_applications');
const queueTbl = tableInAppSchema('lumos_dispatch_queue');
const OUT_OF_SCOPE = 'ไม่มีสิทธิ์เข้าถึงใบสมัครของแผนกอื่น';

type ApplicationStatus = 'new' | 'contacted' | 'converted' | 'rejected';
const STATUSES: ApplicationStatus[] = ['new', 'contacted', 'converted', 'rejected'];

function isStatus(v: unknown): v is ApplicationStatus {
  return typeof v === 'string' && (STATUSES as string[]).includes(v);
}

type Row = {
  id: string;
  full_name: string;
  title_prefix: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string;
  age: number | null;
  gender: string | null;
  province: string | null;
  district: string | null;
  subdistrict: string | null;
  postal_code: string | null;
  weight_kg: string | number | null;
  height_cm: string | number | null;
  education: string | null;
  referral_source: string | null;
  document_filename: string | null;
  document_mime: string | null;
  has_document: boolean;
  job_id: string | null;
  job_title: string | null;
  unit_name: string | null;
  position_interest: string | null;
  note: string | null;
  status: string;
  admin_note: string | null;
  line_id: string | null;
  specific_type: string | null;
  responsible_name: string | null;
  /** ผู้รับผิดชอบของลิงก์ที่สมัครเข้ามา (ทีม Online · `POSTING_OWNER_SQL`) · schema เก่า = undefined */
  posting_owner_name?: string | null;
  /** คนที่กดนำเข้า/คีย์ใบนี้เอง (ชื่อเล่น · `IMPORTER_SQL`) — ใบที่มาทางลิงก์/สมัครเอง/Scrap/iRecruit = null */
  importer_name?: string | null;
  standalone_kind?: string | null;
  standalone_kind_label?: string | null;
  /** เจ้าหน้าที่สรรหาที่เลือกไว้ตอน Gen link (`linkRecruiterSql` · ไม่ได้เลือก = null) — ผู้สรรหาของผู้สมัครกล่องลอย */
  link_recruiter_name?: string | null;
  /** BU ของใบ + ที่ตั้งงานของกล่องลอย (24 พ.ย. 2569) · ชั้นคอลัมน์เก่า = undefined */
  department_code?: string | null;
  posting_province?: string | null;
  posting_location?: string | null;
  channel_label: string | null;
  license_types: string[] | null;
  created_by_name: string | null;
  created_at: string | Date;
  claimed_by: string | null;
  claimed_by_name: string | null;
  claimed_at: string | Date | null;
  is_lead: boolean | null;
  lead_by?: string | null;
  lead_by_name: string | null;
  lead_at: string | Date | null;
  /** ที่มาของคนนี้ (derived — ดู applicationOriginSql) · schema เก่าไม่มี = undefined */
  origin?: string | null;
  /** ขั้นในกระบวนการจ้าง + เช็คลิสต์เตรียมเข้างาน (migration 094) */
  selection_status?: string | null;
  /** เวลาที่กดโทร (095) — ฐานที่ยังไม่รัน migration จะไม่มีสามฟิลด์นี้ */
  dialed_first_at?: string | Date | null;
  dialed_last_at?: string | Date | null;
  dial_count?: number | null;
  prep_checklist?: unknown;
  /** วงจรกันชื่อดอง (migration 104) — ฐานที่ยังไม่รันจะไม่มีห้าฟิลด์นี้ */
  unclaimed_at?: string | Date | null;
  unclaimed_from_name?: string | null;
  call_choice?: string | null;
  call_choice_at?: string | Date | null;
  call_choice_by_name?: string | null;
};

function toNum(v: string | number | null): number | undefined {
  if (v == null) return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function toIso(value: string | Date): string {
  if (value instanceof Date) return value.toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

/**
 * แปลงแถวเป็น payload — เรื่อง "เก็บไปติดต่อ" (13 ส.ค. 2569) ส่งเฉพาะ:
 *   claimed        = มีคนเก็บแล้ว (boolean — ทุกคนรู้ได้ว่า "ถูกเก็บแล้ว" เพื่อนับจำนวน)
 *   claimed_by_me  = คนเก็บคือ viewer
 *   claimed_by_name = **เฉพาะของตัวเอง** — เจ้าของสั่ง "คนอื่นจะไม่เห็นชื่อคนที่เก็บไป"
 */
function toApplication(r: Row, viewerId?: string, showClaimer = false) {
  const claimed = Boolean(r.claimed_by);
  const mine = claimed && !!viewerId && r.claimed_by === viewerId;
  return {
    claimed,
    claimed_by_me: mine,
    // `showClaimer` = แท็บการติดต่อปุ่ม "ทุกคน" (เจ้าของ 10 พ.ย. 2569 "ใครเก็บไปแล้วยังไม่โทรบ้าง" · Choice
    // "คอลัมน์บอกว่าใครเก็บ") — คำสั่งล่าสุดทับ "คนอื่นจะไม่เห็นชื่อ" (13 ส.ค.) เฉพาะมุมนี้ · ลิสต์ปกติยังซ่อนเหมือนเดิม
    claimed_by_name: mine || showClaimer ? (r.claimed_by_name ?? undefined) : undefined,
    // เวลาที่ฉันเก็บ (เฉพาะของตัวเอง) — ให้หน้าเว็บรู้ว่าเก็บหลังผลโทร "ไม่สนใจ" ไหม (5 ต.ค. 2569)
    claimed_at: mine && r.claimed_at ? toIso(r.claimed_at) : undefined,
    // Lead เป็นสถานะระดับระบบ (ไม่ใช่ของใครคนหนึ่ง) — ชื่อคนปัดจึงส่งให้ทุกคนเห็นได้
    // ต่างจาก claim ที่เจ้าของสั่งว่า "คนอื่นจะไม่เห็นชื่อคนที่เก็บไป"
    is_lead: Boolean(r.is_lead),
    // แท็บการติดต่อ = ของใครของมัน (Journey 4 ต.ค. 2569) — Lead ของคนอื่นถูกกรองที่คิวรีแล้ว
    lead_by_me: Boolean(r.is_lead) && !!viewerId && r.lead_by === viewerId,
    lead_by_name: r.lead_by_name ?? undefined,
    lead_at: r.lead_at ? toIso(r.lead_at) : undefined,
    id: r.id,
    full_name: r.full_name,
    title_prefix: r.title_prefix || undefined,
    first_name: r.first_name || undefined,
    last_name: r.last_name || undefined,
    phone: r.phone,
    // เบอร์ใช้กับระบบโทรได้ไหม — คำนวณจาก phone ตรง ๆ (สูตรเดียวกับ generated column
    // ของ migration 087 · มีเทสต์ parity ล็อก) จะได้ไม่ต้องเพิ่ม fallback tier ของ select
    // · false = โชว์ชิป "เบอร์ใช้โทรไม่ได้" + นับเข้ากล่อง "เบอร์โทรผิด" บน dashboard
    phone_callable: toE164Thai(r.phone) !== null,
    age: r.age ?? undefined,
    gender: r.gender || undefined,
    province: r.province || undefined,
    district: r.district || undefined,
    subdistrict: r.subdistrict || undefined,
    postal_code: r.postal_code || undefined,
    weight_kg: toNum(r.weight_kg),
    height_cm: toNum(r.height_cm),
    education: r.education || undefined,
    referral_source: r.referral_source || undefined,
    document_filename: r.document_filename || undefined,
    document_mime: r.document_mime || undefined,
    has_document: r.has_document === true,
    job_id: r.job_id || undefined,
    job_title: r.job_title || undefined,
    unit_name: r.unit_name || undefined,
    position_interest: r.position_interest || undefined,
    note: r.note || undefined,
    status: r.status,
    admin_note: r.admin_note || undefined,
    line_id: r.line_id || undefined,
    specific_type: r.specific_type || undefined,
    responsible_name: r.responsible_name || undefined,
    posting_owner_name: r.posting_owner_name || undefined,
    importer_name: r.importer_name || undefined,
    standalone_kind: r.standalone_kind || undefined,
    standalone_kind_label: r.standalone_kind_label || undefined,
    link_recruiter_name: r.link_recruiter_name || undefined,
    department_code: r.department_code?.trim().toUpperCase() || undefined,
    posting_province: r.posting_province || undefined,
    posting_location: r.posting_location || undefined,
    channel_label: r.channel_label || undefined,
    license_types: r.license_types && r.license_types.length > 0 ? r.license_types : undefined,
    created_by_name: r.created_by_name || undefined,
    /**
     * "คนนี้มาจากไหน" (เจ้าของสั่ง 16 ส.ค.) — สมัครเอง / AI หาให้ / เจ้าหน้าที่คีย์
     * ⚠️ ค่าที่ไม่รู้จัก (schema เก่ายังไม่มีคอลัมน์นี้) ส่ง undefined **ห้ามเดาเป็น
     * 'self_apply'** — "ไม่รู้" ต้องต่างจาก "รู้ว่าเขามาเอง" ไม่งั้นป้ายโกหก
     */
    origin: isApplicationOrigin(r.origin) ? r.origin : undefined,
    /**
     * ขั้นในกระบวนการจ้าง (094) — **คนละตัวกับ `status`** ข้างบน
     * ค่าที่ไม่รู้จัก/ยังไม่ตั้ง = undefined (ไม่เดาให้เป็นขั้นแรก)
     */
    selection_status: isSelectionStatus(r.selection_status) ? r.selection_status : undefined,
    prep_checklist: normalizePrepChecklist(r.prep_checklist),
    /**
     * เวลาที่ **เจ้าหน้าที่กดโทร** (095) — คนละอันกับ `last_call_at` ที่ handler แนบ
     * ทีหลัง (ผลโทรล่าสุดของเบอร์ จากคิว AI + ถังคนโทร) · อันนั้นมีค่าต่อเมื่อมีผลแล้ว
     * อันนี้มีตั้งแต่ยกหูครั้งแรก แม้จะไม่ติด
     */
    dialed_first_at: r.dialed_first_at ? toIso(r.dialed_first_at) : undefined,
    dialed_last_at: r.dialed_last_at ? toIso(r.dialed_last_at) : undefined,
    dial_count: Number(r.dial_count) || 0,
    /**
     * วงจรกันชื่อดอง (104) — `unclaimed_at` มีค่า + ยังไม่เลือกวิธี = อยู่กอง "เลือกวิธีโทร"
     * ⚠️ ชื่อคนที่โดนถอด (`unclaimed_from_name`) ส่งให้ทุกคนเห็นได้ ต่างจาก
     * `claimed_by_name` ที่ซ่อนไว้ให้เจ้าตัว — เจ้าของสั่งให้การดองเป็นเรื่องที่หัวหน้าเห็น
     * ค่า call_choice ที่ไม่รู้จักส่ง undefined (ห้ามเดา — ป้ายบนจอจะโกหก)
     */
    unclaimed_at: r.unclaimed_at ? toIso(r.unclaimed_at) : undefined,
    unclaimed_from_name: r.unclaimed_from_name || undefined,
    call_choice: isCallChoice(r.call_choice) ? r.call_choice : undefined,
    call_choice_at: r.call_choice_at ? toIso(r.call_choice_at) : undefined,
    call_choice_by_name: r.call_choice_by_name || undefined,
    created_at: toIso(r.created_at),
  };
}

/**
 * explicit columns (never select document_bytes — it is fetched on demand)
 *
 * 🔴 **ทุกคิวรีที่ใช้ `{{cols}}` ต้องตั้ง alias `a` ให้ตาราง** — ชุดนี้มีคอลัมน์ derived
 * (`applicationOriginColumn('a')`) ที่อ้าง `a.job_id` / `a.phone_e164` / `a.created_at`
 * ลืม alias = `missing FROM-clause entry for table "a"` แล้ว **ทั้ง endpoint ตาย 500**
 * ไม่ใช่แค่คอลัมน์นั้นหาย · เจอจริง 16 ส.ค. 2569: claim / lead / แก้เบอร์ / เปลี่ยนสถานะ
 * พังพร้อมกันหมดหลังเพิ่มคอลัมน์ origin (มีเทสต์ guard คุมแล้ว)
 */
/**
 * ช่องทางของใบสมัคร — เจ้าหน้าที่คีย์เอง = `channel_label` ของใบ · สมัครผ่านลิงก์ = ช่องทางของลิงก์ที่กด
 * (เจ้าของ 4 ต.ค. 2569: *"รายชื่อต้องบอกช่องทางด้วย ที่เขาเจนไปมาจากนี้ๆ"*) — เดิมใบที่มาทางลิงก์ไม่มีช่องทางเลย
 * ⚠️ อ้าง `a.link_id` — คอลัมน์นี้ใส่ตอนสมัครผ่าน /apply มาตั้งแต่ก่อน 074 จึงมีทุกฐาน
 */
const CHANNEL_LABEL_SQL = `coalesce(nullif(a.channel_label, ''), (select l.channel_label from ${tableInAppSchema('recruit_posting_links')} l where l.id = a.link_id)) as channel_label`;

/**
 * ผู้รับผิดชอบของลิงก์ที่คนนี้สมัครเข้ามา = ทีม Online (เจ้าของ 16 ต.ค. 2569: *"ผู้รับผิดชอบ ก็ทีม online อะ ว่าน เจมส์"*)
 * ผู้รับผิดชอบที่ตั้งไว้ตอน Gen link → ไม่ได้ตั้ง = คนสร้างลิงก์ (ชื่อเล่นหน้าผู้ใช้งาน · ช่องเดียวกับ "ผู้สร้างช่องทาง" ของ iRecruit)
 * 🔴 สมัครผ่านหน้าประกาศโดยไม่ผ่านลิงก์ = คนที่กดประกาศใบขอนั้น (`job_public_releases.released_by` · เจ้าของ "หน้าประกาศก็ดูสิ่ใครส่งขึ้นไป")
 * ใบที่ไม่รู้ทั้งคู่ (iRecruit/คีย์เองใช้ `responsible_name` ของใบ) = null · ⚠️ อ้าง `a.posting_id` / `a.job_id` (มีตั้งแต่ 063 ทุกฐาน)
 */
// 28 ต.ค. 2569 (เจ้าของ "ช่องผู้รับผิดชอบในใบประวัติให้ตรงกับลิงก์"): ผ่านลิงก์/ประกาศ = ตัวตัดสินเดียวกับรายการลิงก์ (`linkOwnerSql`)
const POSTING_OWNER_SQL = `coalesce(
    ${linkOwnerSql('a.link_id', 'a.posting_id')},
    (select coalesce(nullif(btrim(ru.nickname), ''), nullif(btrim(ru.full_name), ''))
       from ${tableInAppSchema('job_public_releases')} r
       left join ${tableInAppSchema('users')} ru on ru.id::text = r.released_by::text
      where a.posting_id is null and r.job_id = a.job_id)
  ) as posting_owner_name`;

/**
 * คนนำเข้าของใบที่เจ้าหน้าที่นำเข้า Excel / คีย์เอง = ชื่อเล่นของบัญชีที่กด (`created_by_name` เก็บอีเมล)
 * เจ้าของ 1 ธ.ค. 2569 "คนนำเข้าคือคนที่ไปทำ…" + Choice "คนที่กดนำเข้า" — เดิมใช้ชื่อในไฟล์ (`responsible_name`) ขึ้นชื่อเต็ม
 * เช่น "Pakorn karnchanachai" แทน "เจมส์" (พ.ย. ราว 2,600 คน) · ผู้กดที่ไม่ใช่บัญชีผู้ใช้ (So Scraping · iRecruit) = null → ใช้ชื่อคนสั่งเดิม
 */
const IMPORTER_SQL = `coalesce(
    (select coalesce(nullif(btrim(iu.nickname), ''), nullif(btrim(iu.full_name), ''))
       from ${tableInAppSchema('users')} iu
      where a.link_id is null and a.created_by_name like '%@%' and lower(iu.email) = lower(btrim(a.created_by_name)) limit 1),
    -- Scrap / iRecruit: คนสั่งเขียนเป็นชื่อเต็ม (เช่น "ปกรณ์ กาญจนไชย") → ชื่อเล่นของบัญชีที่ชื่อเต็มตรงกัน · ไม่ตรง = ใช้ชื่อเดิม
    (select nullif(btrim(iu.nickname), '')
       from ${tableInAppSchema('users')} iu
      where a.link_id is null and a.created_by_name not like '%@%' and nullif(btrim(a.responsible_name), '') is not null
        and lower(btrim(iu.full_name)) = lower(btrim(a.responsible_name)) limit 1),
    -- ไม่มีคนกด (TikTok Live / LINE Broadcast / สมัครเอง) = คนนำเข้าที่ตั้งไว้ที่ช่องทาง (205 · เจ้าของ 2 ธ.ค. 2569)
    ${channelImporterSql('a')}
  ) as importer_name`;

/**
 * ประเภทกล่องลอยของประกาศที่คนนี้สมัครเข้ามา (เจ้าของ 16 พ.ย. 2569 "ทำกล่องลอยให้เหมือนการ์ดใบขอ")
 * — ปุ่ม "ดูรายชื่อ" บนการ์ดกล่องลอยกรองด้วยค่านี้ · ประกาศผูกใบขอ = null · ⚠️ อ้าง `a.posting_id` (มีตั้งแต่ 063)
 */
const STANDALONE_KIND_SQL = `(select p.standalone_kind from ${tableInAppSchema('recruit_postings')} p where p.id = a.posting_id and p.job_id is null) as standalone_kind,
  (select coalesce(k.label, p.standalone_kind) from ${tableInAppSchema('recruit_postings')} p
     left join ${tableInAppSchema('recruit_posting_kinds')} k on k.code = p.standalone_kind
    where p.id = a.posting_id and p.job_id is null) as standalone_kind_label,
  ${linkRecruiterSql('a.link_id')} as link_recruiter_name,
  a.department_code,
  (select p.province from ${tableInAppSchema('recruit_postings')} p where p.id = a.posting_id and p.job_id is null) as posting_province,
  (select p.location_text from ${tableInAppSchema('recruit_postings')} p where p.id = a.posting_id and p.job_id is null) as posting_location`;
// ↑ BU ของใบ (ตัวกรอง BU หน้าผู้สมัคร) + ที่ตั้งงานของกล่องลอย (ป้ายความใกล้ `applicantArea.ts`) — เจ้าของ 24 พ.ย. 2569

/**
 * ป้าย "ปล่อยจาก …" = ชื่อเล่น ไม่ใช่อีเมล (เจ้าของ 25 พ.ย. 2569 · กติกา `STAFF_NAME_SQL`) — ค่าที่จดไว้เป็นอีเมลของคนเก็บ
 * จับบัญชีด้วยอีเมล → ชื่อเล่น › ชื่อในบัญชี › ส่วนหน้า @ · ค่าที่ไม่ใช่อีเมล (เช่น "… (ปิดบัญชีแล้ว)") คงเดิม
 */
const UNCLAIMED_FROM_NAME_SQL = `case when a.unclaimed_from_name like '%@%' then coalesce(
    (select coalesce(nullif(btrim(uu.nickname), ''), nullif(btrim(uu.full_name), ''))
       from ${tableInAppSchema('users')} uu where lower(uu.email) = lower(btrim(a.unclaimed_from_name)) limit 1),
    nullif(split_part(btrim(a.unclaimed_from_name), '@', 1), '')) else a.unclaimed_from_name end as unclaimed_from_name`;

/**
 * คนที่กด "ส่ง AI" = ชื่อเล่น (เจ้าของ 2 ธ.ค. 2569 Choice "ไม่กัน แต่บอกว่า AI ส่งโดยใคร") — ค่าที่จดเป็นอีเมลของคนกด
 * กติกาเดียวกับ `UNCLAIMED_FROM_NAME_SQL` · ระบบส่งเอง = null (หน้าเว็บขึ้น "ระบบ")
 */
const CALL_CHOICE_BY_SQL = `case when a.call_choice_by_name like '%@%' then coalesce(
    (select coalesce(nullif(btrim(cu.nickname), ''), nullif(btrim(cu.full_name), ''))
       from ${tableInAppSchema('users')} cu where lower(cu.email) = lower(btrim(a.call_choice_by_name)) limit 1),
    nullif(split_part(btrim(a.call_choice_by_name), '@', 1), '')) else a.call_choice_by_name end as call_choice_by_name`;

const LIST_COLUMNS = `
  id, full_name, title_prefix, first_name, last_name, phone, age, gender,
  province, district, subdistrict, postal_code,
  weight_kg, height_cm, education, referral_source,
  document_filename, document_mime, (document_bytes is not null) as has_document,
  job_id, job_title, unit_name, position_interest, note, status, admin_note,
  line_id, specific_type, responsible_name, ${CHANNEL_LABEL_SQL}, license_types, created_by_name,
  created_at,
  claimed_by, claimed_by_name, claimed_at,
  is_lead, lead_by, lead_by_name, lead_at,
  selection_status, prep_checklist,
  dialed_first_at, dialed_last_at, dial_count,
  unclaimed_at, ${UNCLAIMED_FROM_NAME_SQL}, call_choice, call_choice_at, ${CALL_CHOICE_BY_SQL},
  ${POSTING_OWNER_SQL},
  ${IMPORTER_SQL},
  ${STANDALONE_KIND_SQL},
  ${applicationOriginColumn('a')}
`;

/**
 * ชุดคอลัมน์แบบยังไม่รัน **104** (วงจรกันชื่อดอง) แต่รุ่นก่อนครบแล้ว
 *
 * ⚠️ ต้องมีชั้นนี้แยก — ถอยข้ามไปชั้น `NO_LEAD` จะ null ฟิลด์ Lead/origin/094/095
 * ที่ฐานมีข้อมูลจริงทิ้ง (กับดักเดิมข้อเดียวกับตอนเขียน 079/083)
 */
const LIST_COLUMNS_NO_CHOICE = `
  id, full_name, title_prefix, first_name, last_name, phone, age, gender,
  province, district, subdistrict, postal_code,
  weight_kg, height_cm, education, referral_source,
  document_filename, document_mime, (document_bytes is not null) as has_document,
  job_id, job_title, unit_name, position_interest, note, status, admin_note,
  line_id, specific_type, responsible_name, ${CHANNEL_LABEL_SQL}, license_types, created_by_name,
  created_at,
  claimed_by, claimed_by_name, claimed_at,
  is_lead, lead_by, lead_by_name, lead_at,
  selection_status, prep_checklist,
  dialed_first_at, dialed_last_at, dial_count,
  null::timestamptz as unclaimed_at, null::text as unclaimed_from_name,
  null::text as call_choice, null::timestamptz as call_choice_at,
  null::text as call_choice_by_name,
  ${POSTING_OWNER_SQL},
  ${IMPORTER_SQL},
  ${STANDALONE_KIND_SQL},
  ${applicationOriginColumn('a')}
`;

/**
 * ชุดคอลัมน์แบบรัน 074+079 แล้วแต่**ยังไม่รัน 083** (คอลัมน์ Lead)
 *
 * ⚠️ ต้องมีชั้นนี้แยก ไม่ใช่ถอยไปชั้นล่างสุด — ฐานแต่ละ environment อยู่คนละอายุ
 * (ตอนเขียน 083: local รันครบ · server จริงยังไม่รันแม้แต่ 080) ถอยข้ามชั้น
 * จะ null ฟิลด์ 079 ที่ฐานมีข้อมูลจริงทิ้ง — กับดักเดิมจากตอนเขียน 079 เป๊ะ
 */
const LIST_COLUMNS_NO_LEAD = `
  id, full_name, title_prefix, first_name, last_name, phone, age, gender,
  province, district, subdistrict, postal_code,
  weight_kg, height_cm, education, referral_source,
  document_filename, document_mime, (document_bytes is not null) as has_document,
  job_id, job_title, unit_name, position_interest, note, status, admin_note,
  line_id, specific_type, responsible_name, channel_label, license_types, created_by_name,
  created_at,
  claimed_by, claimed_by_name, claimed_at,
  false as is_lead, null::text as lead_by, null::text as lead_by_name, null::timestamptz as lead_at,
  null::text as standalone_kind, null::text as standalone_kind_label, null::text as link_recruiter_name
`;

/**
 * ชุดคอลัมน์แบบรัน 074 แล้วแต่**ยังไม่รัน 079** (คอลัมน์ "เก็บไปติดต่อ") —
 * ฟิลด์ 074 ต้องยังมาจริง ถอยไปชุด legacy ล่างไม่ได้ (มันจะ null ฟิลด์ 074 ทิ้ง
 * ทั้งที่ฐานมีข้อมูล — เจอกับดักนี้ตอนเขียน 079: ฐานจริงอยู่กึ่งกลางพอดี)
 */
const LIST_COLUMNS_NO_CLAIM = `
  id, full_name, title_prefix, first_name, last_name, phone, age, gender,
  province, district, subdistrict, postal_code,
  weight_kg, height_cm, education, referral_source,
  document_filename, document_mime, (document_bytes is not null) as has_document,
  job_id, job_title, unit_name, position_interest, note, status, admin_note,
  line_id, specific_type, responsible_name, channel_label, license_types, created_by_name,
  created_at,
  null::uuid as claimed_by, null::text as claimed_by_name, null::timestamptz as claimed_at,
  false as is_lead, null::text as lead_by, null::text as lead_by_name, null::timestamptz as lead_at,
  null::text as standalone_kind, null::text as standalone_kind_label, null::text as link_recruiter_name
`;

/**
 * ชุดคอลัมน์แบบยังไม่ได้รัน migration 074
 *
 * ⚠️ **ห้ามลบ** จนกว่าจะแน่ใจว่าทุก environment รัน 074 แล้ว — ฐาน local ของเจ้าของ
 * ชี้ production ตัวเดียวกัน ถ้าโค้ดขึ้นก่อน migration แล้ว select คอลัมน์ที่ยังไม่มี
 * บอร์ดรับสมัคร (dialog รายชื่อผู้สมัคร) จะพังทั้งหน้า ไม่ใช่แค่ฟีเจอร์ใหม่ไม่ทำงาน
 * (แพตเทิร์นเดียวกับ JOB_SUMMARY_SQL_LEGACY ใน api/_lib/lumosDispatch.ts)
 */
const LIST_COLUMNS_LEGACY = `
  id, full_name, title_prefix, first_name, last_name, phone, age, gender,
  province, district, subdistrict, postal_code,
  weight_kg, height_cm, education, referral_source,
  document_filename, document_mime, (document_bytes is not null) as has_document,
  job_id, job_title, unit_name, position_interest, note, status, admin_note,
  null::text as line_id, null::text as specific_type, null::text as responsible_name,
  null::text as channel_label, null::text[] as license_types, null::text as created_by_name,
  created_at,
  null::uuid as claimed_by, null::text as claimed_by_name, null::timestamptz as claimed_at,
  false as is_lead, null::text as lead_by, null::text as lead_by_name, null::timestamptz as lead_at,
  null::text as standalone_kind, null::text as standalone_kind_label, null::text as link_recruiter_name
`;

/** 42703 undefined_column — โค้ดใหม่ขึ้นก่อน migration 074 */
function isUndefinedColumn(e: unknown): boolean {
  return (
    typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === '42703'
  );
}

/**
 * ยิงด้วยคอลัมน์ชุดใหม่ก่อน · ยังไม่ migrate ค่อยถอยไปชุดเก่า (คอลัมน์ใหม่เป็น null)
 * `{{claimWhere}}` = เงื่อนไขที่อ้างคอลัมน์ claim (079) — ชุด legacy แทนด้วย true
 * เพราะคอลัมน์ยังไม่มีให้อ้าง (ยังไม่มีใครเก็บได้ = ไม่ต้องซ่อนใคร)
 */
/**
 * `?view=appointments&scope=all` — แท็บติดตามนัดหมาย ปุ่ม "ทุกคน" (QA รอบ 2 ข้อ 4 · เจ้าของ Choice 10 ต.ค. 2569
 * "ปุ่ม ของฉัน / ทุกคน") · เจอจริง: admin เห็นนัด 1 ใบ ภาพรวมนับ 8 (6 ใบเป็นของหัวหน้าคนหนึ่งที่เก็บไว้)
 *
 * 🔴 "ของใครของมัน" ยังเป็นค่าเริ่มเสมอ (กันสองคนโทรหาคนเดียวกัน) — ผ่อนได้เฉพาะ:
 * - ทุกบัญชีที่ล็อกอิน (21 ต.ค. 2569 · เดิม supervisor ขึ้นไป) · ไม่ส่ง role = ลิสต์เดิม
 * - ขอมาตรง ๆ ทั้งสองค่า · ไม่ปนกับมุมมองที่มีเงื่อนไขของตัวเอง (`job_id` · `lead=1` · `bucket`)
 * อ่านอย่างเดียว — ลงผลมา/ไม่มาบนนัดของคนอื่นผ่านอยู่แล้ว (application-attendance เช็คแค่ BU)
 */
/**
 * แท็บการติดต่อปุ่ม "ทุกคน" (เจ้าของ 10 พ.ย. 2569 "อยากดู … ใครเก็บไปแล้วยังไม่โทรบ้าง")
 * สิทธิ์ใคร = ฟังก์ชัน `contact_view_all` (ค่าเริ่ม Admin + Supervisor · เจ้าของ 10 พ.ย. 2569 "เฉพาะคนที่ฉันกำหนดเท่านั้น")
 * ผู้เรียกเช็ค `checkFunctionAccess` ต่อ (ไม่มีสิทธิ์ = 403) · สิทธิ์ BU ข้างในยังอยู่ · ได้เฉพาะใบที่มีคนเก็บ (เก็บไปโทร หรือ Lead)
 */
/** ใบจาก iRecruit ที่สมัครก่อนเวลานี้ไม่ขึ้นหน้าผู้สมัคร (เจ้าของ 10 พ.ย. 2569) */
export { IRECRUIT_LIST_SINCE };
const BACKLOG_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function wantsEveryoneContact(query: Record<string, unknown> | undefined, role: UserRole | undefined): boolean {
  if (!role) return false;
  const q = query ?? {};
  if (getString(q.view) !== 'contact' || getString(q.scope) !== 'all') return false;
  return !getString(q.job_id) && getString(q.lead) !== '1' && !getString(q.bucket);
}

export function wantsEveryoneAppointments(
  query: Record<string, unknown> | undefined,
  role: UserRole | undefined,
): boolean {
  // ทุกบัญชีที่ล็อกอิน (เจ้าของ 21 ต.ค. 2569 "ให้เห็นไปหมดเลย") — เดิม supervisor ขึ้นไป · สิทธิ์ BU ข้างในยังอยู่
  if (!role) return false;
  const q = query ?? {};
  if (getString(q.view) !== 'appointments' || getString(q.scope) !== 'all') return false;
  return !getString(q.job_id) && getString(q.lead) !== '1' && !getString(q.bucket);
}

/**
 * ประกอบคิวรีลิสต์ใบสมัคร — แยกออกมาเป็นฟังก์ชันล้วนเพื่อให้เทสต์จับได้
 *
 * ⚠️ **จำนวน param ที่ส่งลง pg ต้องเท่ากับ `$n` สูงสุดที่ SQL อ้างเสมอ**
 * ไม่งั้นได้ `bind message supplies 2 parameters, but prepared statement requires 1`
 * แล้ว **ทั้ง endpoint ตาย 500** · บั๊กจริงที่เจ้าของเจอเอง 13 ส.ค. 2569
 * ("โหลดรายชื่อผู้สมัครไม่สำเร็จ") — เดิม push viewerId ทุกครั้งแต่ใส่เงื่อนไข claim
 * ลง WHERE เฉพาะตอนไม่มี jobId → มุมมองรายใบ (dialog บนกล่องงาน) เปิดไม่ได้เลยสักใบ
 *
 * กติกาที่ต้องคงไว้: feed รวมซ่อนใบที่ **คนอื่น** เก็บไปแล้ว · มุมมองรายใบ **ไม่ซ่อน**
 * (dialog ต้องนับได้ว่า "ถูกเก็บแล้ว N คน" — ชื่อคนเก็บถูกตัดที่ toApplication อยู่แล้ว)
 */
/**
 * 🔴 ดึงครบทุกใบ ไม่ตัดที่ 500 (เจ้าของ 15 ต.ค. 2569 "แก้เลย ให้ดึงครบทุกใบ ไม่ตัดที่ 500")
 * เดิม `limit 500` แถวล่าสุด — ระบบมี 894 ใบ (ดึง iRecruit 311 ใบวันเดียว) ⇒ ~394 ใบเก่าหายจากแท็บผู้สมัคร
 * ทั้งที่การ์ดยังนับ (เจอจริง: KYE "ผู้สมัคร 1 คน" กดเข้าไปไม่เจอใบ) · หน้าเว็บกรอง/แบ่งหน้าเองจากก้อนเดียว
 * ตัวเลขนี้คือ **ราวกันตกเท่านั้น** (กันคิวรีหนีจนเครื่องค้าง) ไม่ใช่การตัดรายชื่อ — ถึงเมื่อไหร่ล็อกเตือน (ดูที่ผู้เรียก)
 */
export const APPLICATIONS_LIST_MAX = 20000;

/** ผลนัดล่าสุดของใบคือ "ไม่มา" (ตัวเดียวกับ `loadLatestAttendanceByApplication`: เรียงวันนัด แล้วเวลาบันทึก) */
const LATEST_NO_SHOW_SQL = (a: string) => `coalesce((select r.result from ${tableInAppSchema('application_appointment_results')} r
     where r.application_id = ${a}.id order by r.appointment_at desc, r.created_at desc limit 1) = 'no_show', false)`;

export function buildApplicationsListQuery(input: {
  jobId?: string | null;
  scopedJobIds: Set<string> | null;
  viewerId: string;
  /** รหัสแผนกของผู้ใช้ (null = เห็นทุกแผนก) — ใช้คู่กับ department_code บนใบสมัคร */
  /** BU ในสิทธิ์ของผู้ดู (หลาย BU ได้ · 26 ต.ค. 2569) */
  viewerDepartment?: string[] | null;
  /**
   * `?lead=1` — ดู **คลังสำรอง (Lead)** แทนรายชื่อทำงาน (เจ้าของเคาะ 12 ส.ค. 2569:
   * "ปัดแล้วหายจากทุกแท็บ + มีตัวกรองเรียกคืนดู") · ไม่ส่ง = ลิสต์ปกติที่ซ่อน Lead
   */
  leadView?: boolean;
  /**
   * `?bucket=` — drill-down จากกล่อง Dashboard (S5/S6) · เงื่อนไข SQL ดิบจาก
   * `bucketCondition()` ใน applicantOverviewSql.ts **เท่านั้น** (ไม่มี param · อ้าง alias a)
   * — นิยามเดียวกับตัวนับ เลขบนกล่องจึงเท่ากับจำนวนแถวที่กดเข้ามาเห็นเสมอ
   */
  bucketWhere?: string | null;
  /**
   * แท็บติดตามนัดหมาย ปุ่ม "ทุกคน" — ผู้เรียกต้องผ่าน `wantsEveryoneAppointments` (เช็คสิทธิ์) มาแล้วเท่านั้น
   * ดูเหตุผลที่ฟังก์ชันนั้น · ไม่ส่ง/false = ลิสต์เดิมทุกตัวอักษร
   */
  everyoneAppointments?: boolean;
  /** แท็บการติดต่อ "ทุกคน" — ผ่าน `wantsEveryoneContact` มาแล้วเท่านั้น · ได้แต่ใบที่มีคนเก็บ */
  everyoneContact?: boolean;
  /**
   * drill-down `?bucket=` ของ Admin/หัวหน้า = ทุกคน ไม่ใช่ "ของฉัน" (เจ้าของ 18 พ.ย. 2569 กดการ์ด "นัดเลยวันแล้ว 74" จากภาพรวม
   * แล้ว "ไม่เห็นเจอไรเลย" — การ์ดนับทุกคน แต่ลิสต์ซ่อนใบที่คนอื่นเก็บ) · สิทธิ์ BU ข้างบนยังอยู่ครบ
   */
  everyoneBucket?: boolean;
  /**
   * `?first=N` — ส่งเฉพาะ N ใบล่าสุดก่อน (เจ้าของ 2 ธ.ค. 2569 "หน้าผู้สมัคร หน้าการติดต่อ โหลดช้ามาก" → Choice "หน้าแรกก่อน ที่เหลือตามหลัง")
   * หน้าเว็บขอชุดแรกเพื่อขึ้นแถวทันที แล้วขอชุดเต็มตามหลัง · ไม่ส่ง = ทั้งหมดเหมือนเดิม (เพดาน APPLICATIONS_LIST_MAX)
   */
  first?: number | null;
}): {
  sql: string;
  params: unknown[];
  claimWhere: string;
  legacyClaimWhere: string;
  leadWhere: string;
} {
  const listLimit = input.first && input.first > 0 ? Math.min(Math.floor(input.first), APPLICATIONS_LIST_MAX) : APPLICATIONS_LIST_MAX;
  const { jobId, scopedJobIds, viewerId, viewerDepartment } = input;
  const params: unknown[] = [];
  // ใบที่ดึงจาก iRecruit นับตั้งแต่ ต.ค. 2569 (เจ้าของ 10 พ.ย. 2569 "เยอะเกิน เก่าๆเขาคงไม่โทร") — ก.ย. 90 ใบไม่ขึ้นหน้าผู้สมัคร
  // ตัดที่ server ⇒ ชิป "iRecruit" กับรายชื่อนับชุดเดียวกัน · ใบที่คนคีย์/กรอกเองไม่โดน
  const conds: string[] = [`not (created_by_name = 'iRecruit' and created_at < timestamptz '${IRECRUIT_LIST_SINCE}')`];
  const everyone =
    input.everyoneAppointments === true && !jobId && !input.leadView && !input.bucketWhere;
  if (jobId) {
    params.push(jobId);
    conds.push(`job_id = $${params.length}`);
  } else if (scopedJobIds) {
    // ⚠️ **คลังกลาง: ใบขอปิดแล้วรายชื่อต้องไม่หาย** (เจ้าของเคาะ 13 ส.ค. 2569)
    // `scopedJobIds` สร้างจาก **ใบขอที่เปิดอยู่เท่านั้น** — ยึดตัวเดียวแปลว่าพอใบขอปิด
    // คนที่ถูกล็อก BU มองไม่เห็นใบสมัครนั้นอีกเลยทั้งระบบ · จึงยอมรับอีกทาง:
    // ใบที่ **จำแผนกของตัวเองไว้** (migration 082) และตรงกับแผนกผู้ใช้ ก็เห็นได้
    // สิทธิ์ไม่ได้ผ่อน — ยังเป็นแผนกเดียวกันเป๊ะ แค่ไม่ผูกกับ "ใบขอยังเปิดอยู่ไหม"
    params.push([...scopedJobIds]);
    const byJob = `job_id = any($${params.length}::text[])`;
    if (viewerDepartment) {
      params.push(viewerDepartment);
      // ใบที่ไม่ผูกใบขอและไม่มีแผนก = คลังกลาง ทุกแผนกเห็น (เจ้าของ 10 พ.ย. 2569 เฉพาะ iRecruit →
      // 2 ธ.ค. 2569 "ทำให้เห็นเลยไอที่ไม่ระบุ" ทุกที่มา) · ตัวเดียวกับด่านเขียน `isUnassignedPoolRow`
      conds.push(
        `(${byJob} or department_code = any($${params.length}::text[]) or (job_id is null and nullif(btrim(department_code), '') is null))`,
      );
    } else {
      conds.push(byJob);
    }
  }
  if (input.everyoneContact === true && !jobId && !input.leadView && !input.bucketWhere) {
    /**
     * การติดต่อของทุกคน — ข้าม "ของใครของมัน" เฉพาะใบที่มีคนเก็บแล้ว (เก็บไปโทร หรือ Lead) · สิทธิ์ BU ข้างบนยังอยู่ครบ
     * 🔴 ห้ามเอาไปใช้กับแท็บอื่น — ใบที่คนอื่นเก็บจะโผล่ในแท็บผู้สมัคร (หน้าเว็บแยกชุดนี้ไว้ใช้เฉพาะแท็บการติดต่อ)
     */
    conds.push(`(claimed_by is not null or coalesce(is_lead, false))`);
    return {
      sql: `select {{cols}} from ${tbl} a ${conds.length ? `where ${conds.join(' and ')}` : ''}
        order by created_at desc limit ${listLimit}`,
      params,
      claimWhere: 'true',
      legacyClaimWhere: 'true',
      leadWhere: 'true',
    };
  }
  if (input.everyoneBucket === true && input.bucketWhere && !jobId && !input.leadView) {
    conds.push(input.bucketWhere);
    return {
      sql: `select {{cols}} from ${tbl} a ${conds.length ? `where ${conds.join(' and ')}` : ''}
        order by created_at desc limit ${listLimit}`,
      params,
      claimWhere: 'true',
      legacyClaimWhere: 'true',
      leadWhere: 'true',
    };
  }
  if (everyone) {
    /**
     * นัดหมายของทุกคน — ข้ามเงื่อนไข "ของใครของมัน" (claim + Lead) **เฉพาะแถวที่เป็นนัดแล้ว** · สิทธิ์ BU ข้างบนยังอยู่ครบ
     *
     * นิยาม "แถวนัด" = `status = 'converted'` — ตัวเดียวกับที่แท็บใช้เอง (`RM_TAB_STATUSES.appointments` ใน
     * src/lib/recruitRm.ts) ⇒ "ทุกคน" ครอบ "ของฉัน" เสมอ และไม่มีแถวที่ดึงมาแล้วถูกหน้าเว็บทิ้ง
     * เลขตรงกับภาพรวม (`appointmentBacklogSql` ใน recruit-overview.ts): ภาพรวมห้ามอ่าน status (กติกาข้อ 5 ของ
     * applicantOverviewSql.ts) จึงอ่าน "บันทึกติดต่อล่าสุดนัดได้" (`HAS_APPOINTMENT_SQL`) ซึ่งคือแถวเดียวกับที่
     * `createContactLog` ใช้ตั้ง converted ⇒ สองนิยามชี้ใบชุดเดียวกัน ต่างกันได้แค่
     * (1) ใบ Lead — ประชากรของภาพรวมไม่นับ Lead (หน้านี้นับ เพราะเป็นนัดจริงที่ต้องบันทึกผล)
     * (2) นัดที่มาจากคนถือ (hold) อย่างเดียว · (3) status ที่คนเปลี่ยนเองผ่าน PATCH
     * จำกัด 500 แถวยังอยู่ แต่นับเฉพาะแถวนัด — ใบสมัครอื่นเบียดนัดหลุดจากลิสต์ไม่ได้
     * 🔴 ห้ามเอาไปใช้กับแท็บอื่น/ลิสต์ปกติ — ใบที่คนอื่นเก็บจะโผล่ในแท็บผู้สมัคร แล้วกด "เก็บไปโทรเอง" ได้ 409
     */
    // + คนที่ผลนัดล่าสุดคือ "ไม่มา" (กลับแท็บผู้สมัครไปแล้ว) — ชิป "ไม่มา" นับได้และกดดูชื่อได้ (QA 5 ธ.ค. 2569 · เจ้าของ Choice "นับจากผลนัด + กดดูรายชื่อได้")
    conds.push(`(status = 'converted' or ${LATEST_NO_SHOW_SQL('a')})`);
    return {
      sql: `select {{cols}} from ${tbl} a ${conds.length ? `where ${conds.join(' and ')}` : ''}
        order by created_at desc limit ${listLimit}`,
      params,
      claimWhere: 'true',
      legacyClaimWhere: 'true',
      leadWhere: 'true',
    };
  }
  let claimWhere = 'true';
  let legacyClaimWhere = 'true';
  let viewerParam = '';
  if (!jobId) {
    params.push(viewerId);
    viewerParam = `$${params.length}`;
    claimWhere = `(claimed_by is null or claimed_by::text = $${params.length})`;
    // legacy ต้องยังอ้าง param เดิมครบ (เหตุผลเดียวกับข้างบน)
    legacyClaimWhere = `($${params.length} = $${params.length})`;
    conds.push('{{claimWhere}}');
  }
  /**
   * ⚠️ **Lead ซ่อนทุกแท็บ ไม่ใช่แค่แท็บเดียว** — แท็บของหน้า RM เป็นตัวกรองฝั่งหน้าเว็บ
   * ที่หั่นลิสต์ก้อนเดียวกัน จึงต้องกรองที่ต้นทาง (คิวรีนี้) ไม่ใช่ที่ตัวกรองแต่ละแท็บ
   *
   * ⚠️ เงื่อนไขนี้อ้าง **param ผู้ดูตัวเดียวกับ claimWhere** (4 ต.ค. 2569) — ชุด legacy แทนด้วย `true`/`false` ได้
   * เพราะ legacyClaimWhere ยังอ้าง param นั้นอยู่ (กติกา "ส่ง param เท่ากับที่อ้าง")
   */
  /**
   * ⚠️ เปลี่ยน 14 ส.ค. 2569 (เจ้าของสั่ง): "เก็บ Lead → รายชื่อไปอยู่ที่การติดต่อแทน"
   * (เดิม Lead หายจากทุกแท็บไปคลังสำรอง ?lead=1)
   * - default list (RmWorkspace) → **ส่ง Lead มาด้วย** (`true`) แล้วให้ isInRmTab
   *   ฝั่งหน้าเว็บแบ่ง Lead เข้าแท็บ "การติดต่อ" (คู่กับ claim)
   * - dialog กล่องงาน (jobId) → **ยังซ่อน Lead** (เก็บ Lead แล้วออกจากที่สนใจ ไปการติดต่อ)
   * - ?lead=1 ยังใช้ได้ (แสดงเฉพาะ Lead) เผื่อดูอย่างเดียว แม้เอาปุ่มออกจากหน้าแล้ว
   */
  /**
   * 🔴 Lead = ของใครของมัน (เจ้าของ 4 ต.ค. 2569 · Choice "ซ่อนไปเลย"): Lead ของคนอื่นหายจากรายชื่อเรา
   * แบบเดียวกับใบที่คนอื่นเก็บไปโทร (claimWhere) — กันสองคนโทรหาคนเดียวกัน · อ้าง param เดียวกับ claimWhere
   */
  const leadWhere = jobId
    ? 'not is_lead'
    : input.leadView
      ? `(is_lead and lead_by::text = ${viewerParam})`
      : `(not is_lead or lead_by::text = ${viewerParam})`;
  conds.push('{{leadWhere}}');
  // drill-down จากกล่อง dashboard — เงื่อนไขอ้าง alias `a` จึงต้องตั้ง alias ที่ FROM
  if (input.bucketWhere) conds.push(input.bucketWhere);
  return {
    sql: `select {{cols}} from ${tbl} a ${conds.length ? `where ${conds.join(' and ')}` : ''}
        order by created_at desc limit ${listLimit}`,
    params,
    claimWhere,
    legacyClaimWhere,
    leadWhere,
  };
}

async function queryWithLegacyFallback(
  sql: string,
  params: unknown[],
  claimWhere = 'true',
  // ⚠️ legacy ต้อง**ยังใช้ param ครบทุกตัว** — pg นับ param ที่ส่งมากับที่ SQL อ้างต้องเท่ากัน
  // ('bind message supplies N parameters') จึงแทนด้วยเงื่อนไข no-op ที่อ้าง param เดิม
  legacyClaimWhere = 'true',
  leadWhere = 'true',
): Promise<Row[]> {
  // ไล่ห้าชั้นตามอายุ schema: +104 → 074+079+083 → 074+079 → 074 เท่านั้น → ก่อน 074
  // (กลืนเฉพาะ 42703 คอลัมน์หาย — error อื่นโยนต่อ ตามกติกาข้อ 9)
  //
  // ⚠️ ชั้นที่ยังไม่มีคอลัมน์ Lead ใช้ `true` แทนเงื่อนไข — ยังไม่มีใครปัด Lead ได้
  // = ไม่มีใครต้องถูกซ่อน · แต่ถ้าเป็นมุมมอง "คลังสำรอง" จะได้ทุกแถวแทนที่จะได้ศูนย์
  // จึงต้องส่ง `false` มาแทน (ดูจุดเรียกใน handler)
  const fill = (cols: string, cw: string, lw: string) =>
    sql
      .replace(/\{\{cols\}\}/g, cols)
      .replace(/\{\{claimWhere\}\}/g, cw)
      .replace(/\{\{leadWhere\}\}/g, lw);
  try {
    const { rows } = await dbQuery<Row>(fill(LIST_COLUMNS, claimWhere, leadWhere), params);
    return rows;
  } catch (e) {
    if (!isUndefinedColumn(e)) throw e;
  }
  try {
    const { rows } = await dbQuery<Row>(fill(LIST_COLUMNS_NO_CHOICE, claimWhere, leadWhere), params);
    return rows;
  } catch (e) {
    if (!isUndefinedColumn(e)) throw e;
  }
  const legacyLead = leadWhere.startsWith('(is_lead') ? 'false' : 'true';
  try {
    const { rows } = await dbQuery<Row>(fill(LIST_COLUMNS_NO_LEAD, claimWhere, legacyLead), params);
    return rows;
  } catch (e) {
    if (!isUndefinedColumn(e)) throw e;
  }
  try {
    const { rows } = await dbQuery<Row>(
      fill(LIST_COLUMNS_NO_CLAIM, legacyClaimWhere, legacyLead),
      params,
    );
    return rows;
  } catch (e) {
    if (!isUndefinedColumn(e)) throw e;
  }
  const { rows } = await dbQuery<Row>(fill(LIST_COLUMNS_LEGACY, legacyClaimWhere, legacyLead), params);
  return rows;
}

/** GET /api/job-applications
 *   ?job_id=<id>  → applicants submitted for that job (newest first)
 *   ?counts=1     → { counts: { [job_id]: n } } for badge display on the board
 *   ?view=appointments&scope=all → นัดหมายของทุกคน (supervisor ขึ้นไป · ดู wantsEveryoneAppointments)
 */
/**
 * POST /api/job-applications — เจ้าหน้าที่คีย์ใบสมัครเข้ามาเอง (ฟอร์ม "เพิ่มข้อมูลผู้สมัคร")
 *
 * ระบบเดิมมีฟอร์มนี้เพราะคนโทรเข้ามาสมัครทางโทรศัพท์ ไม่ได้กรอกลิงก์เอง
 *
 * ⚠️ **ลงตารางเดียวกับใบสมัครจากลิงก์** (`public_job_applications`) ไม่แยกตารางใหม่
 * ไม่งั้นหน้า RM/บอร์ดต้องนับสองที่แล้วยอดไม่ตรงกัน · `created_by_name` เป็นตัวบอกว่า
 * ใบนี้เจ้าหน้าที่คีย์ (มีค่า) หรือผู้สมัครกรอกเอง (null)
 *
 * `job_id` (เพิ่ม 20 ส.ค. 2569 — เจ้าของสั่ง: *"กรณีโทรมาไม่ได้กรอก ในกล่องงานสามารถ
 * เพิ่มผู้สมัครจากกล่องนั้น ๆ ได้"*):
 * - **ส่งมา** = ใบสมัครผูกใบขอนั้นทันที โผล่ในป๊อป "ดูรายชื่อ" ของใบ · คนที่ถูกล็อก BU
 *   คีย์ได้ถ้าใบขอนั้นอยู่ใน scope ตัวเอง (เช็คกับ scopedJobIds)
 * - **ไม่ส่ง** = "สมัครทั่วไป" ไม่ผูกงาน · คนล็อก BU คีย์ได้แล้ว (11 ต.ค. 2569) โดยใบจำแผนกของคนคีย์
 *   (`department_code` · 082) ⇒ คนในแผนกเดียวกันเห็นใบนั้น · ล็อกแต่ไม่รู้แผนก = ยังคีย์ไม่ได้
 * ⚠️ **ไม่ enqueue AI โทร** — เคสนี้คือคนโทรเข้ามาเองแล้ว จะส่ง AI ใช้ปุ่มในกล่องเหมือนเดิม
 */
async function createByStaff(req: AuthedReq, res: ApiRes) {
  const raw = await readJsonBody(req);
  if (typeof raw !== 'object' || raw === null) {
    return sendError(res, 400, 'Bad request', 'Invalid JSON body');
  }
  const b = raw as Record<string, unknown>;

  // กติกาชุดเดียวกับนำเข้า Excel (`staffApplicationInput.ts` · ข้อความ error เดิมทุกคำ)
  // ฟอร์มเพิ่มผู้สมัคร บังคับแค่ชื่อ + เบอร์ (21 ต.ค. 2569) · นำเข้า Excel ยังกติกาเดิม
  const parsed = parseStaffApplication(b, { minimal: true });
  if (!parsed.ok) return sendError(res, 400, 'Bad request', parsed.message);
  const v = parsed.value;
  // PDPA (148 · 15 ต.ค. 2569) — เจ้าหน้าที่ต้องยืนยันว่าผู้สมัครยินยอมแล้วก่อนคีย์
  if (b.pdpa_consent !== true) return sendError(res, 400, 'Bad request', PDPA_CONSENT_REQUIRED_MESSAGE_STAFF);
  // ทุกใบต้องมีช่องทาง (เจ้าของ 28 ต.ค. 2569 Choice "บังคับทุกทางเข้า")
  if (typeof b.channel_label !== 'string' || !b.channel_label.trim()) return sendError(res, 400, 'Bad request', 'เลือกช่องทางการรับสมัครก่อน');

  const scopedJobIds = await loadScopedJobIdSet(req.user);
  if (scopedJobIds && v.job_id && !scopedJobIds.has(v.job_id)) {
    return sendError(res, 403, 'Forbidden', 'ใบขอนี้อยู่นอกแผนกของคุณ');
  }
  // คนล็อก BU ประทับแผนกตัวเองลงใบ (11 ต.ค. 2569) — เดิมใบไม่ผูกใบขอโดน 403 เพราะคีย์แล้วมองไม่เห็นใบตัวเอง
  const entryDept = await staffEntryDepartment(req.user);
  if (!entryDept.ok) {
    return sendError(res, 403, 'Forbidden', 'บัญชีนี้ยังไม่ได้ตั้งแผนก คีย์ใบไม่ได้ — ให้แอดมินตั้งแผนกในหน้าผู้ใช้งานก่อน');
  }

  const staffName = req.user.email || null;
  /**
   * ส่ง AI โทร หรือไม่ส่ง (เจ้าของ 21 ต.ค. 2569 *"ให้เลือกด้วยว่าส่ง Ai หรือ ไม่ส่ง เพราะบางเคสเพิ่มเองเพราะคนโทรเข้ามา"*)
   * - `ai` = จดว่าเลือก AI · ตัวส่งซ้ำ (`applicationDispatchRetry`) ส่งให้เองตามรอบ (ผูกใบขอ = บทงาน · ไม่ผูก = บททักทาย)
   * - `manual` = Choice "เข้าแท็บการติดต่อของคนเพิ่ม" — เก็บให้คนคีย์ทันที (claim + call_choice manual) ⇒ AI ไม่โทร
   * - ไม่ส่งมา (ไคลเอนต์เก่า) = แบบเดิม
   * ทำในธุรกรรมเดียวกับ insert — ตัวส่งซ้ำต้องไม่เห็นใบนี้ในสภาพ "ยังไม่มีใครเลือก" แม้ชั่วขณะ
   */
  const callMode = b.call_mode === 'manual' || b.call_mode === 'ai' ? b.call_mode : null;
  // เลือกกล่องลอยในช่องตำแหน่ง (3 ธ.ค. 2569 · `standaloneEntryPosting.ts`) — ผูกใบขอแล้วไม่ใช้
  const standaloneKind = v.job_id ? null : parseStandaloneKind(b.standalone_kind);
  // BU ของกล่องลอย: ล็อก BU = BU ตัวเอง · ดูทุก BU = ต้องเลือกเอง (QA 5 ธ.ค. 2569 · กติกา 24 พ.ย. "ห้ามใส่ BU ให้เอง" · เดิมได้ BU ของประกาศล่าสุด)
  // BU = BU ของกล่อง · กล่องมีลิงก์หลาย BU ค่อยให้เลือก (11 ธ.ค. 2569 · `boxBuFor`)
  const { bu: boxBu, choices: boxBuChoices } = standaloneKind
    ? boxBuFor(await loadUserDepartmentScope(req.user), b.department_code, await boxPostingBus({ query: (sql: string, params?: unknown[]) => dbQuery(sql, params) } as never, standaloneKind))
    : { bu: null, choices: [] as string[] };
  if (standaloneKind && boxBuChoices.length === 0) return sendError(res, 403, 'Forbidden', 'บัญชีนี้ยังไม่มี BU — ให้แอดมินตั้ง BU ก่อน');
  if (standaloneKind && !boxBu) return sendError(res, 400, 'Bad request', 'เลือก BU ของกล่องก่อน', { fields: ['department_code'] });
  let noStandalonePosting = false;

  let rows: Row[];
  let repeat: Date | null = null;
  try {
    // 🔴 สมัครซ้ำต้องรอ 14 วัน (เจ้าของสั่ง 1 ต.ค. 2569 · ทุกทางเข้า) — ล็อกเบอร์ + เช็คในธุรกรรมเดียวกับ insert
    rows = await dbTransaction(async (client) => {
      const hit = await lockAndFindRepeat(client, { phone: v.phone });
      if (hit) {
        repeat = hit.lastAt;
        return [];
      }
      // ยังไม่มีลิงก์ของกล่องใน BU นี้ = สร้างที่เก็บชื่อให้เลย ไม่ต้อง Gen link ก่อน (11 ธ.ค. 2569)
      const posting = standaloneKind && boxBu ? await ensureStandaloneEntryPosting(client, standaloneKind, boxBu, { userId: req.user.sub ?? null, name: staffName }) : null;
      if (standaloneKind && !posting) {
        noStandalonePosting = true;
        return [];
      }
      let { rows: inserted } = await client.query<Row>(
        // 🔴 ต้องมี alias `a` — LIST_COLUMNS มีคอลัมน์ derived (origin) ที่อ้าง a.*
        // เดิมไม่มี alias → POST ตาย 500 'missing FROM-clause entry for table a'
        // ตั้งแต่เพิ่มคอลัมน์ origin 16 ส.ค. (บั๊กตระกูลเดียวกับที่เคยหลุดใน PATCH)
        `insert into ${tbl} as a (${STAFF_INSERT_COLUMNS})
       values (${STAFF_INSERT_VALUES})
       returning ${LIST_COLUMNS}`,
        staffInsertParams(v, staffName, await staffEntryDepartmentFor(v.job_id, entryDept.code)),
      );
      if (posting && inserted[0]) {
        // ใบอยู่กล่องไหน = posting_id (ชุดเดียวกับใบจากลิงก์) · BU = BU ของประกาศกล่องนั้น
        ({ rows: inserted } = await client.query<Row>(
          `update ${tbl} as a
              set posting_id = $2, department_code = coalesce(nullif(btrim($3), ''), a.department_code),
                  position_interest = coalesce(nullif(btrim(a.position_interest), ''), $4), updated_at = now()
            where a.id = $1
            returning ${LIST_COLUMNS}`,
          [inserted[0].id, posting.id, posting.department_code, posting.label],
        ));
      }
      if (callMode && inserted[0]) {
        const { rows: chosen } = await client.query<Row>(
          `update ${tbl} as a
              set call_choice = $2, call_choice_at = now(), call_choice_by_name = $3,
                  claimed_by = case when $2 = 'manual' then $4::uuid else a.claimed_by end,
                  claimed_by_name = case when $2 = 'manual' then $3 else a.claimed_by_name end,
                  claimed_at = case when $2 = 'manual' then now() else a.claimed_at end,
                  status = case when $2 = 'manual' and a.status = 'new' then 'contacted' else a.status end,
                  updated_at = now()
            where a.id = $1
            returning ${LIST_COLUMNS}`,
          [inserted[0].id, callMode, staffName, req.user.sub],
        );
        return chosen;
      }
      return inserted;
    });
  } catch (e) {
    // ⚠️ ยังไม่รัน migration 074 → **ไม่บันทึกแบบทิ้งฟิลด์** เพราะเจ้าหน้าที่จะคิดว่า
    // เก็บ LINE ID/ใบขับขี่ไว้แล้วทั้งที่หาย · บอกตรง ๆ ว่าต้องรัน migration ก่อน
    if (isUndefinedColumn(e)) {
      return sendError(
        res,
        503,
        'Migration required',
        'ฟอร์มนี้ต้องรัน migration 074 ก่อน (node scripts/migrate.mjs) — ยังบันทึกไม่ได้',
      );
    }
    throw e;
  }
  if (repeat) return sendError(res, 409, 'Conflict', repeatStaffMessage(repeat));
  if (noStandalonePosting) return sendError(res, 400, 'Bad request', 'กล่องนี้ถูกปิดใช้แล้ว — เลือกกล่องอื่น');
  const row = rows[0];
  if (!row) return sendError(res, 500, 'Server error', 'บันทึกไม่สำเร็จ');
  await recordApplicationConsent([String(row.id)], 'staff', staffName);

  await auditFromAuthed(req, {
    action: 'job_application.create_by_staff',
    entityType: 'job_application',
    entityId: row.id,
    after: { phone: v.phone, specific_type: v.specific_type, license_types: v.license_types, call_mode: callMode, standalone_kind: standaloneKind },
  });

  // บอกคนคีย์ว่าเบอร์นี้สมัครมาแล้วกี่ครั้ง (21 ต.ค. 2569) — รับใบตามกติกา 14 วันเหมือนเดิม
  const applyCount = (await loadApplyCounts([String(row.id)])).get(String(row.id)) ?? 1;
  return res.status(201).json({ item: { ...toApplication(row, req.user.sub), apply_count: applyCount } });
}

/**
 * "เก็บผู้สมัครไปติดต่อ" — เจ้าของสั่ง 13 ส.ค. 2569 (กล่องงาน → เลือก → โผล่แท็บการติดต่อ
 * เห็นเฉพาะคนเก็บ) · เก็บ = claimed_by/claimed_at + สถานะขยับเป็น contacted ถ้ายัง new
 * · คืน = ล้าง claim (เฉพาะคนที่เก็บเอง) — สถานะไม่ย้อนกลับเอง ไม่เดาแทนคน
 */
async function patchClaim(req: AuthedReq, res: ApiRes, id: string, claim: boolean) {
  let curRows: Array<{ claimed_by: string | null; status: string; job_id: string | null; department_code: string | null }>;
  try {
    ({ rows: curRows } = await dbQuery<{ claimed_by: string | null; status: string; job_id: string | null; department_code: string | null }>(
      `select claimed_by, status, job_id, department_code, created_by_name from ${tbl} where id = $1 limit 1`,
      [id],
    ));
  } catch (e) {
    // ยังไม่รัน 079 → บอกตรง ๆ (แพตเทิร์นเดียวกับฟอร์มเพิ่มผู้สมัคร/074 — ไม่เก็บแบบทิ้งข้อมูล)
    if (isUndefinedColumn(e)) {
      return sendError(
        res,
        503,
        'Migration required',
        'ปุ่มเก็บไปติดต่อต้องรัน migration 079 ก่อน (node scripts/migrate.mjs) — ยังใช้ไม่ได้',
      );
    }
    throw e;
  }
  const cur = curRows[0];
  if (!cur) return sendError(res, 404, 'Not found');

  // จำกัดตาม BU — patchClaim แตกแขนงก่อนถึงด่าน scope ของ patchStatus จึงต้องเช็คเองที่นี่
  // (ไม่งั้น staff แผนกอื่นยิง {id, claim:true} เก็บใบข้ามแผนก + ดัน new→contacted ได้ด้วย id)
  if (!(await isApplicationInWriteScope(req.user, cur))) {
    return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
  }

  if (claim) {
    if (cur.claimed_by && cur.claimed_by !== req.user.sub) {
      // DB ตัดสินการชนอีกชั้นด้วยเงื่อนไขใน UPDATE — ตรงนี้แค่ตอบให้อ่านรู้เรื่อง
      return sendError(res, 409, 'Conflict', 'มีเจ้าหน้าที่คนอื่นเก็บใบนี้ไปแล้ว');
    }
    const { rows } = await dbQuery<{ id: string }>(
      `update ${tbl}
          set claimed_by = $2, claimed_by_name = $3, claimed_at = now(),
              status = case when status = 'new' then 'contacted' else status end,
              updated_at = now()
        where id = $1 and (claimed_by is null or claimed_by = $2)
        returning id`,
      [id, req.user.sub, req.user.email || null],
    );
    if (rows.length === 0) return sendError(res, 409, 'Conflict', 'มีเจ้าหน้าที่คนอื่นเก็บใบนี้ไปแล้ว');
  } else {
    const { rows } = await dbQuery<{ id: string }>(
      `update ${tbl}
          set claimed_by = null, claimed_by_name = null, claimed_at = null, updated_at = now()
        where id = $1 and claimed_by = $2
        returning id`,
      [id, req.user.sub],
    );
    if (rows.length === 0) {
      return sendError(res, 403, 'Forbidden', 'คืนได้เฉพาะใบที่ตัวเองเก็บ');
    }
  }
  await auditFromAuthed(req, {
    action: claim ? 'job_application.claim' : 'job_application.unclaim',
    entityType: 'job_application',
    entityId: id,
    after: { claim },
  });
  const rows = await queryWithLegacyFallback(`select {{cols}} from ${tbl} a where a.id = $1`, [id]);
  if (!rows[0]) return sendError(res, 404, 'Not found');
  return res.status(200).json({ item: toApplication(rows[0], req.user.sub) });
}

/**
 * PATCH `{ id, selection_status?, prep_checklist?, unit_site_code?, unit_name? }`
 * — ขั้นในกระบวนการจ้าง + เช็คลิสต์
 *
 * ⚠️ **ไม่แตะ `status` เดิม** — คนละความหมาย (ดู selectionProgress.ts) เอาไปทับกัน
 * เมื่อไหร่ตัวเลขทุกหน้าที่นับจาก status เพี้ยนพร้อมกัน
 * ⚠️ `selection_status: null` = ล้างขั้น (ยังไม่ถึงขั้นไหน) — ต่างจากไม่ส่งฟิลด์มาเลย
 *
 * 🔴 **Phase 6.2: เขียนผ่าน `selectionProgressStore` (dual-write)** — ตารางกลาง 105
 * + คอลัมน์เดิม 094 · ตารางกลางคือแหล่งที่ระบบอ่านก่อน จึงทำให้คนจาก match
 * (ไม่มีใบสมัคร) ใช้ชุดสถานะเดียวกับผู้สมัครได้ · ของเดิมยังอยู่ครบ = ถอยกลับได้
 */
async function patchSelectionProgress(
  req: AuthedReq,
  res: ApiRes,
  id: string,
  b: Record<string, unknown>,
) {
  const hasStatus = b.selection_status !== undefined;
  const hasChecklist = b.prep_checklist !== undefined;
  const hasUnit = b.unit_site_code !== undefined || b.unit_name !== undefined;
  if (hasStatus && b.selection_status !== null && !isSelectionStatus(b.selection_status)) {
    return sendError(res, 400, 'Bad request', 'ขั้นไม่ถูกต้อง');
  }

  const scopeRow = await loadApplicationScopeRowOrNull(id);
  if (!scopeRow) return sendError(res, 404, 'Not found');
  if (!(await isApplicationInWriteScope(req.user, scopeRow))) {
    return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
  }

  const nextStatus = hasStatus ? (b.selection_status as SelectionStatus | null) : undefined;
  const nextChecklist = hasChecklist ? normalizePrepChecklist(b.prep_checklist) : undefined;

  // ต้องรู้เบอร์+ใบขอเพื่อเขียนตารางกลาง (คีย์คือ job_id + phone_e164)
  const { rows: keyRows } = await dbQuery<{ phone: string; job_id: string | null }>(
    `select phone, job_id from ${tbl} where id = $1 limit 1`,
    [id],
  );
  const key = keyRows[0];
  if (!key) return sendError(res, 404, 'Not found');

  const saved = await saveProgress({
    jobId: key.job_id ?? '',
    phone: key.phone,
    applicationId: id,
    ...(hasStatus ? { selectionStatus: nextStatus } : {}),
    ...(hasChecklist ? { prepChecklist: nextChecklist } : {}),
    ...(hasUnit
      ? {
          unitSiteCode: getString(b.unit_site_code) ?? null,
          unitName: getString(b.unit_name) ?? null,
        }
      : {}),
    actor: { id: req.user.sub, name: req.user.email ?? null },
  });

  /**
   * ใบที่ไม่ผูกใบขอ/ไม่มีเบอร์ใช้ตารางกลางไม่ได้ (คีย์ไม่ครบ) — ถอยไปเขียนคอลัมน์เดิม
   * เพื่อให้ปุ่มยังทำงานเหมือนก่อน Phase 6 ไม่ใช่ตอบ error ใส่หน้าคนใช้
   */
  if (!saved.ok) {
    await dbQuery(
      `update ${tbl}
          set selection_status = case when $2::boolean then $3 else selection_status end,
              prep_checklist = case when $4::boolean then $5::jsonb else prep_checklist end,
              updated_at = now()
        where id = $1`,
      [id, hasStatus, nextStatus ?? null, hasChecklist, nextChecklist ? JSON.stringify(nextChecklist) : null],
    );
  }

  const rows = await queryWithLegacyFallback(`select {{cols}} from ${tbl} a where a.id = $1`, [id]);
  const row = rows[0];
  if (!row) return sendError(res, 404, 'Not found');

  await auditFromAuthed(req, {
    action: 'job_application.selection_progress',
    entityType: 'job_application',
    entityId: id,
    after: {
      selection_status: nextStatus ?? null,
      prep_checklist: nextChecklist ?? null,
      central: saved.ok ? saved.centralWritten : false,
    },
  });
  const item = toApplication(row, req.user.sub) as Record<string, unknown>;
  // ค่าจากตารางกลางชนะค่าบนใบ (เป็นแหล่งใหม่) — จอต้องเห็นสิ่งที่เพิ่งบันทึกจริง
  if (saved.ok) {
    item.selection_status = saved.row.selectionStatus ?? undefined;
    item.prep_checklist = saved.row.prepChecklist;
    item.unit_site_code = saved.row.unitSiteCode ?? undefined;
    item.unit_name_progress = saved.row.unitName ?? undefined;
  }
  return res.status(200).json({ item });
}

/**
 * PATCH `{ id, lead }` — "เก็บ Lead" / "ลบ Lead"
 *
 * ต่างจาก claim ตรงที่ Lead เป็นสถานะ **ระดับระบบ**: ใครปัดก็หายจากรายชื่อของทุกคน
 * (ตามระบบเดิม iRecruit) จึงไม่มีการชนแบบ 409 — คนหลังเขียนทับได้ · `lead_by`
 * เก็บไว้เพื่อสาวกลับว่าใครปัด ไม่ได้เอาไปคุมว่าใครเห็น
 *
 * ⚠️ **ไม่แตะ `status`** — ต่างจาก claim ที่ขยับ new → contacted · การปัดเข้าคลังสำรอง
 * ไม่ได้แปลว่าคุยกับเขาแล้ว การเดาแทนคนตรงนี้จะทำให้ยอด funnel เพี้ยน
 */
async function patchLead(req: AuthedReq, res: ApiRes, id: string, lead: boolean) {
  // จำกัดตาม BU ก่อนเสมอ — กันปัดใบสมัครของแผนกอื่นด้วยการเดา id (กติกาเดียวกับ patchStatus)
  // ต้องยอมใบที่จำแผนกตัวเองไว้ด้วย (082) ไม่งั้นใบขอปิดแล้วกดไม่ได้ทั้งที่แผนกตัวเอง
  const { rows: beforeRows } = await dbQuery<{ job_id: string | null; department_code: string | null }>(
    `select job_id, department_code, created_by_name from ${tbl} where id = $1 limit 1`,
    [id],
  );
  const before = beforeRows[0];
  if (!before) return sendError(res, 404, 'Not found');
  if (!(await isApplicationInWriteScope(req.user, before))) {
    return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
  }

  const operator =
    (req.user as { full_name?: string; username?: string }).full_name ||
    (req.user as { username?: string }).username ||
    null;
  try {
    await dbQuery(
      lead
        ? `update ${tbl}
              set is_lead = true, lead_by = $2, lead_by_name = $3, lead_at = now(),
                  updated_at = now()
            where id = $1`
        : `update ${tbl}
              set is_lead = false, lead_by = null, lead_by_name = null, lead_at = null,
                  updated_at = now()
            where id = $1`,
      lead ? [id, req.user.sub, operator] : [id],
    );
  } catch (e) {
    // ยังไม่รัน 083 → บอกตรง ๆ ไม่เงียบ (แพตเทิร์นเดียวกับ claim/079)
    if (isUndefinedColumn(e)) {
      return sendError(
        res,
        503,
        'Migration required',
        'ปุ่มเก็บ Lead ต้องรัน migration 083 ก่อน (node scripts/migrate.mjs) — ยังใช้ไม่ได้',
      );
    }
    throw e;
  }

  await auditFromAuthed(req, {
    action: lead ? 'job_application.lead_add' : 'job_application.lead_remove',
    entityType: 'job_application',
    entityId: id,
    after: { lead },
  });
  const rows = await queryWithLegacyFallback(`select {{cols}} from ${tbl} a where a.id = $1`, [id]);
  if (!rows[0]) return sendError(res, 404, 'Not found');
  return res.status(200).json({ item: toApplication(rows[0], req.user.sub) });
}

/**
 * แก้เบอร์โทรของใบสมัคร — ทางแก้ใบที่ติดธง "เบอร์ใช้โทรไม่ได้" (migration 087)
 * เบอร์ใหม่ต้องเป็นมือถือที่แปลง E.164 ได้เท่านั้น (แก้แล้วต้องโทรได้จริง ไม่ใช่แก้ให้พ้นธง)
 * · phone_e164 เป็น generated column — อัปเดต phone แล้วฐานคำนวณให้เอง
 */
async function patchPhone(req: AuthedReq, res: ApiRes, id: string, rawPhone: string) {
  const digits = rawPhone.replace(/\D/g, '');
  const e164 = toE164Thai(digits);
  if (!e164) {
    return sendError(res, 400, 'Bad request', 'เบอร์ต้องเป็นมือถือ 10 หลัก (ขึ้นต้น 0) ถึงจะใช้กับระบบโทรได้');
  }
  // เก็บรูปไทย 0XXXXXXXXX เหมือน intake (คอลัมน์ phone ทั้งตารางเป็นรูปนี้)
  const normalized = digits.startsWith('66') ? `0${digits.slice(2)}` : digits;

  const { rows: beforeRows } = await dbQuery<{
    phone: string;
    job_id: string | null;
    department_code: string | null;
  }>(`select phone, job_id, department_code, created_by_name from ${tbl} where id = $1 limit 1`, [id]);
  const before = beforeRows[0];
  if (!before) return sendError(res, 404, 'Not found');
  if (!(await isApplicationInWriteScope(req.user, before))) {
    return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
  }

  // 🔴 แก้เป็นเบอร์ที่สมัครเข้ามาภายใน 14 วัน (ใบอื่น) = ติดกติกาสมัครซ้ำ — บอกเจ้าหน้าที่ ไม่บันทึก
  const repeat = await dbTransaction(async (client) => {
    const hit = await lockAndFindRepeat(client, { phone: normalized, excludeId: id });
    if (hit) return hit.lastAt;
    await client.query(`update ${tbl} set phone = $2, updated_at = now() where id = $1`, [id, normalized]);
    return null;
  });
  if (repeat) return sendError(res, 409, 'Conflict', repeatStaffMessage(repeat));

  // เบอร์คือกุญแจจับคู่ผลโทร/ล็อกทั้งระบบ — ต้องมีร่องรอยว่าใครแก้จากอะไรเป็นอะไร
  await auditFromAuthed(req, {
    action: 'job_application.phone_fix',
    entityType: 'job_application',
    entityId: id,
    before: { phone: before.phone },
    after: { phone: normalized },
  });

  const rows = await queryWithLegacyFallback(`select {{cols}} from ${tbl} a where a.id = $1`, [id]);
  if (!rows[0]) return sendError(res, 404, 'Not found');
  return res.status(200).json({ item: toApplication(rows[0], req.user.sub) });
}

/**
 * "กดโทร" — จดเวลาที่เจ้าหน้าที่หยิบสายโทรออก (migration 095 · เจ้าของสั่ง 17 ส.ค. 2569
 * ข้อ 5 ของงานสรรหา: *"ต้องกดรูปโทรศัพท์เพื่อ stamp เวลาว่าโทรกี่โมง และโทรวันไหน"*)
 *
 * ⚠️ **คนละเวลากับที่มีอยู่แล้ว 2 อัน** — `claimed_at` คือตอนเก็บเข้าถัง · เวลาใน
 * `application_contact_logs` คือตอนบันทึกผล · คนที่โทรแล้วไม่ติดจึงไม่เคยมีร่องรอย
 * ว่าเคยโทร และวัด "เวลารอโทร" ไม่ได้จริง
 *
 * ⚠️ `dialed_first_at` เขียนครั้งเดียวด้วย coalesce — ห้ามมี reset ที่ไหนล้าง
 * (กติกาเดียวกับ stamps 088) กดซ้ำได้ ครั้งหลังขยับแค่ `dialed_last_at` + นับเพิ่ม
 * ฐานที่ยังไม่รัน 095 → 42703 ตอบ 503 บอกให้รัน migration (ของเดิมไม่พัง)
 */
async function patchDial(req: AuthedReq, res: ApiRes, id: string) {
  const { rows: beforeRows } = await dbQuery<{
    job_id: string | null;
    department_code: string | null;
  }>(`select job_id, department_code, created_by_name from ${tbl} where id = $1 limit 1`, [id]);
  const before = beforeRows[0];
  if (!before) return sendError(res, 404, 'Not found');
  if (!(await isApplicationInWriteScope(req.user, before))) {
    return sendError(res, 403, 'Forbidden', 'ใบสมัครนี้อยู่นอกแผนกของคุณ');
  }

  try {
    const { rows } = await dbQuery<{
      id: string;
      dialed_first_at: string | null;
      dialed_last_at: string | null;
      dial_count: number;
    }>(
      `update ${tbl}
          set dialed_first_at = coalesce(dialed_first_at, now()),
              dialed_last_at  = now(),
              dial_count      = coalesce(dial_count, 0) + 1,
              updated_at      = now()
        where id = $1
        returning id, dialed_first_at, dialed_last_at, dial_count`,
      [id],
    );
    const row = rows[0];
    if (!row) return sendError(res, 404, 'Not found');

    await auditFromAuthed(req, {
      action: 'application.dial',
      entityType: 'public_job_application',
      entityId: id,
      after: { dialed_last_at: row.dialed_last_at, dial_count: row.dial_count },
    });

    return res.status(200).json({
      id: row.id,
      dialed_first_at: row.dialed_first_at,
      dialed_last_at: row.dialed_last_at,
      dial_count: Number(row.dial_count) || 0,
    });
  } catch (e) {
    if (!isUndefinedColumn(e)) throw e;
    return sendError(
      res, 503, 'Service unavailable',
      'ยังไม่ได้รัน migration 095 — สั่ง node scripts/migrate.mjs ก่อน',
    );
  }
}

/**
 * GET `?detail_of=<id>` — ของประกอบป๊อปรายละเอียดผู้สมัคร (เจ้าของสั่ง 1 ต.ค. 2569 · แบบรูป iRecruit)
 *
 * - `history`  = ใบสมัครอื่นของเบอร์เดียวกัน (แท็บ "ประวัติการสมัคร") — กรองสิทธิ์ BU รายใบ
 * - `aiCalls`  = สายจาก AI ของใบนี้ (`lumos_dispatch_queue` person_ref `app-<id>`)
 * - `staffCalls` = สายที่คนถือไปโทร (`candidate_call_holds` ของใบนี้) + ผลที่บันทึก
 *
 * 🔴 อ่านอย่างเดียว ไม่เขียนอะไรเลย · ตาราง/คอลัมน์ยังไม่ migrate ⇒ ส่วนนั้นเป็นรายการว่าง ไม่ใช่ 500
 * ⚠️ คีย์เทียบเบอร์ = `phone_e164` (คนเดียวมีหลายใบ แต่เบอร์มีเบอร์เดียว — กติกาเดียวกับล็อกโทร)
 */
async function getApplicationDetailExtras(req: AuthedReq, res: ApiRes, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return sendError(res, 400, 'Bad request', 'id ไม่ถูกต้อง');
  const { rows: baseRows } = await dbQuery<{
    id: string;
    phone_e164: string | null;
    job_id: string | null;
    department_code: string | null;
  }>(`select id, phone_e164, job_id, department_code, created_by_name from ${tbl} where id = $1 limit 1`, [id]);
  const base = baseRows[0];
  if (!base) return sendError(res, 404, 'Not found');
  if (!(await isApplicationInWriteScope(req.user, base))) {
    return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
  }

  const soft = async <T,>(run: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await run();
    } catch (e) {
      const code = typeof e === 'object' && e !== null && 'code' in e ? (e as { code: string }).code : '';
      if (code === '42P01' || code === '42703') return [];
      throw e;
    }
  };

  const history = await soft(async () => {
    if (!base.phone_e164) return [];
    const { rows } = await dbQuery<{
      id: string;
      created_at: string | Date;
      job_id: string | null;
      department_code: string | null;
      job_title: string | null;
      unit_name: string | null;
      position_interest: string | null;
      status: string;
      channel_label: string | null;
    }>(
      `select id, created_at, job_id, department_code, created_by_name, job_title, unit_name, position_interest,
              status, channel_label
         from ${tbl}
        where phone_e164 = $1
        order by created_at desc
        limit 50`,
      // ใบนี้ด้วย (21 ต.ค. 2569 เจ้าของ "สมัคร 2 ครั้ง แต่ประวัติการสมัครขึ้น 1 ครั้ง") — นับตรงกับป้าย "สมัคร N ครั้ง"
      [base.phone_e164],
    );
    const visible: Array<Record<string, unknown>> = [];
    for (const r of rows) {
      if (await isApplicationInWriteScope(req.user, r)) {
        visible.push({
          id: r.id,
          created_at: toIso(r.created_at),
          job_title: r.job_title,
          unit_name: r.unit_name,
          position_interest: r.position_interest,
          status: r.status,
          channel_label: r.channel_label,
          is_current: r.id === id,
        });
      }
    }
    return visible;
  });

  const aiCalls = await soft(async () => {
    const { rows } = await dbQuery<{
      id: number;
      status: string;
      created_at: string | Date;
      first_result_at: string | Date | null;
      last_result_at: string | Date | null;
      last_outcome: string | null;
      attempt_count: number | null;
      next_attempt_at: string | Date | null;
    }>(
      `select id, status, created_at, first_result_at, last_result_at, last_outcome, attempt_count, next_attempt_at
         from ${queueTbl}
        where person_ref = $1
        order by created_at desc
        limit 50`,
      [`app-${id}`],
    );
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      created_at: toIso(r.created_at),
      result_at: r.last_result_at ? toIso(r.last_result_at) : r.first_result_at ? toIso(r.first_result_at) : null,
      outcome: r.last_outcome,
      attempts: r.attempt_count ?? 1,
      next_attempt_at: r.next_attempt_at ? toIso(r.next_attempt_at) : null,
    }));
  });

  const staffCalls = await soft(async () => {
    const { rows } = await dbQuery<{
      id: string;
      held_at: string | Date;
      held_by_name: string | null;
      released_at: string | Date | null;
      release_reason: string | null;
      result_outcome: string | null;
      result_note: string | null;
    }>(
      `select id, held_at, held_by_name, released_at, release_reason, result_outcome, result_note
         from ${tableInAppSchema('candidate_call_holds')}
        where candidate_ref = $1 and source = 'application'
        order by held_at desc
        limit 50`,
      [id],
    );
    return rows.map((r) => ({
      id: r.id,
      held_at: toIso(r.held_at),
      held_by_name: r.held_by_name,
      released_at: r.released_at ? toIso(r.released_at) : null,
      release_reason: r.release_reason,
      outcome: r.result_outcome,
      note: r.result_note,
    }));
  });

  /**
   * ทุกครั้งที่กดปุ่มโทร (`application.dial` ใน audit_logs — จดพร้อมบัญชีคนกดตั้งแต่ 095)
   * เจ้าของ 21 ต.ค. 2569: *"หน้าการติดต่อเวลากดปุ่มโทร ก็ต้องมีบอกแบบนี้เหมือนกัน"* (iRecruit "โทรหาผู้สมัครโดย …")
   * ชื่อ = ชื่อเล่นจากหน้าผู้ใช้งาน → ชื่อเต็ม → ชื่อที่จดตอนกด
   */
  const dialCalls = await soft(async () => {
    const { rows } = await dbQuery<{ id: string; created_at: string | Date; by_name: string | null }>(
      `select a.id, a.created_at,
              coalesce(nullif(btrim(u.nickname), ''), nullif(btrim(u.full_name), ''), nullif(btrim(a.user_name), '')) as by_name
         from ${tableInAppSchema('audit_logs')} a
         left join ${tableInAppSchema('users')} u on u.id = a.user_id
        where a.entity_type = 'public_job_application' and a.entity_id = $1 and a.action = 'application.dial'
        order by a.created_at desc
        limit 100`,
      [id],
    );
    return rows.map((r) => ({ id: r.id, at: toIso(r.created_at), by_name: r.by_name }));
  });

  // ประวัตินัดหมายข้ามทุกใบของเบอร์นี้ (24 พ.ย. 2569) — ใบที่ผู้ดูมีสิทธิ์เท่านั้น (ชุดเดียวกับประวัติการสมัคร)
  const appointmentHistory = await soft(async () =>
    (await loadAppointmentHistory([id, ...history.map((h) => String(h.id))])).map((r) => ({ ...r, is_current: r.application_id === id })),
  );

  return res.status(200).json({ history, aiCalls, staffCalls, dialCalls, appointmentHistory });
}

/**
 * PATCH `{ id, profile: {...} }` — แก้ข้อมูลผู้สมัครจากป๊อปรายละเอียด (เจ้าของสั่ง 1 ต.ค. 2569)
 *
 * เจ้าของ: *"แก้ไขได้แต่ถ้าบันทึกก็เก็บ Log ด้วยว่าใครแก้ไข แต่ไม่ต้องโชว์ Log"*
 * ⇒ จด audit `job_application.profile_edit` (ค่าก่อน/หลังเฉพาะช่องที่เปลี่ยน + คนแก้จาก token)
 *   ไม่มีจอไหนอ่าน log นี้ · ไม่มีอะไรเปลี่ยน = ไม่เขียนและไม่จด
 *
 * ⚠️ ตรวจด้วยตัวเดียวกับหน้าเว็บ (`parseProfilePatch`) · SQL ประกอบจาก `PROFILE_KEYS` (whitelist) เท่านั้น
 * ⚠️ เบอร์ไม่อยู่ในนี้ (คีย์ของล็อกโทร/คิว) · ไม่แตะ `status` · ชื่อเปลี่ยน ⇒ คำนวณ `full_name` ใหม่
 *    แบบฟอร์มสมัครสาธารณะ (คำนำหน้าติดชื่อ)
 */
async function patchProfile(req: AuthedReq, res: ApiRes, id: string, raw: unknown) {
  type Before = {
    title_prefix: string | null;
    first_name: string | null;
    last_name: string | null;
    full_name: string | null;
    gender: string | null;
    age: number | null;
    line_id: string | null;
    province: string | null;
    district: string | null;
    education: string | null;
    license_types: string[] | null;
    weight_kg: string | number | null;
    height_cm: string | number | null;
    note: string | null;
    job_id: string | null;
    department_code: string | null;
    recruiter_name: string | null;
    responsible_name: string | null;
    specific_type: string | null;
  };
  const { rows: beforeRows } = await dbQuery<Before>(
    `select title_prefix, first_name, last_name, full_name, gender, age, line_id, province, district,
            education, license_types, weight_kg, height_cm, note, job_id, department_code, created_by_name,
            recruiter_name, responsible_name, specific_type
       from ${tbl} where id = $1 limit 1`,
    [id],
  );
  const before = beforeRows[0];
  if (!before) return sendError(res, 404, 'Not found');
  // จำกัดตาม BU ก่อนเสมอ — กันแก้ใบของแผนกอื่นด้วยการเดา id (กติกาเดียวกับ patchStatus)
  if (!(await isApplicationInWriteScope(req.user, before))) {
    return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
  }

  const parsed = parseProfilePatch(raw, before.license_types ?? []);
  if (!parsed.ok) return sendError(res, 400, 'Bad request', parsed.message);
  const changes: ProfilePatch = changedProfilePatch(before, parsed.patch);
  const keys = PROFILE_KEYS.filter((k) => k in changes);

  if (keys.length > 0) {
    const sets: string[] = [];
    const params: unknown[] = [id];
    for (const key of keys) {
      let v = (changes as Record<string, unknown>)[key];
      // ใบขับขี่ว่าง = null (แบบเดียวกับตอนคีย์ใบใหม่) ไม่ใช่ array ว่าง
      if (key === 'license_types') v = Array.isArray(v) && v.length > 0 ? v : null;
      params.push(v);
      sets.push(`${key} = $${params.length}`);
    }
    // ตำแหน่งงาน (27 ต.ค. 2569) — ผูกใบขอใหม่ ⇒ ชื่อตำแหน่ง/หน่วยงานมาจากใบขอ ERP (ตัวเดียวกับฟอร์มเพิ่มผู้สมัคร)
    //   ใบขอต้องอยู่ในสิทธิ์ BU ของคนแก้ · ล้าง = ยังไม่ระบุ (หาล่วงหน้า) · สาย AI ที่ส่งไปแล้วของใบเดิมไม่ถูกแตะ
    if ('job_id' in changes) {
      const jobId = changes.job_id ?? null;
      let jobTitle: string | null = null;
      let unitName: string | null = null;
      let interest: string | null = null;
      if (jobId) {
        const job = (await getSiamrajUnitRequestById(jobId, await loadUserDepartmentScope(req.user))) as JobRequest | null;
        if (!job) return sendError(res, 404, 'Not found', 'ไม่เจอใบขอนี้ หรือใบปิดไปแล้ว');
        jobTitle = publicJobPositionLabel(job) || null;
        unitName = job.unit_name?.trim() || null;
        interest = publicJobTitle(job) || null;
      }
      params.push(jobTitle);
      sets.push(`job_title = $${params.length}`);
      params.push(unitName);
      sets.push(`unit_name = $${params.length}`);
      if (interest) {
        params.push(interest);
        sets.push(`position_interest = $${params.length}`);
      }
    }
    const nameChanged = keys.some((k) => k === 'title_prefix' || k === 'first_name' || k === 'last_name');
    let fullName: string | null = null;
    if (nameChanged) {
      // ใบเก่าที่ไม่มีชื่อ/นามสกุลแยก ⇒ ใช้ส่วนที่แตกจากชื่อเต็มเป็นค่าตั้ง (ไม่ทำชื่อหาย)
      const base = profileDraftOf(before);
      fullName = profileFullName(
        'title_prefix' in changes ? changes.title_prefix : before.title_prefix,
        changes.first_name ?? base.first_name,
        changes.last_name ?? base.last_name,
      );
      params.push(fullName);
      sets.push(`full_name = $${params.length}`);
    }
    await dbQuery(
      `update ${tbl} set ${sets.join(', ')}, updated_at = now() where id = $1 returning id`,
      params,
    );

    const beforeLog: Record<string, unknown> = {};
    const afterLog: Record<string, unknown> = {};
    for (const key of keys) {
      beforeLog[key] = (before as Record<string, unknown>)[key] ?? null;
      afterLog[key] = (changes as Record<string, unknown>)[key] ?? null;
    }
    if (fullName !== null) {
      beforeLog.full_name = before.full_name;
      afterLog.full_name = fullName;
    }
    await auditFromAuthed(req, {
      action: 'job_application.profile_edit',
      entityType: 'job_application',
      entityId: id,
      before: beforeLog,
      after: afterLog,
    });
  }

  const rows = await queryWithLegacyFallback(`select {{cols}} from ${tbl} a where a.id = $1`, [id]);
  if (!rows[0]) return sendError(res, 404, 'Not found');
  return res.status(200).json({ item: toApplication(rows[0], req.user.sub), changed: keys });
}

/**
 * PATCH `{ id, move_bu }` — ย้าย BU ของผู้สมัครที่ไม่ผูกใบขอ (เจ้าของ Choice 8 ธ.ค. 2569
 * "คงทุก BU เห็น + คนกดย้าย BU เอง" · ไม่มี BU ราว 500 คน ส่วนใหญ่ดึงจาก iRecruit)
 * ระบบไม่เดา BU ให้ (กติกา 24 พ.ย.) · ผูกใบขอ = BU ตามใบขอ ย้ายไม่ได้ · ต้องเขียนใบนี้ได้ + มีสิทธิ์ BU ปลายทาง
 * ย้ายแล้วคนที่ไม่เห็น BU ปลายทางจะมองไม่เห็นคนนี้อีก (ตั้งใจ) · จด audit ค่าก่อน/หลัง
 */
async function patchMoveBu(req: AuthedReq, res: ApiRes, id: string, raw: unknown) {
  const toBu = normalizeAppDepartmentCode(typeof raw === 'string' ? raw : null);
  if (!toBu) return sendError(res, 400, 'Bad request', 'ต้องเลือก BU');
  const { rows } = await dbQuery<{ job_id: string | null; department_code: string | null }>(
    `select job_id, department_code, created_by_name from ${tbl} where id = $1 limit 1`,
    [id],
  );
  const cur = rows[0];
  if (!cur) return sendError(res, 404, 'Not found');
  if (!(await isApplicationInWriteScope(req.user, cur))) return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
  if (cur.job_id) return sendError(res, 409, 'Conflict', 'ผู้สมัครที่ผูกใบขอ ใช้ BU ตามใบขอ ย้ายไม่ได้');
  const dept = await loadUserDepartmentScope(req.user);
  if (dept.mode !== 'all' && !(dept.mode === 'code' && dept.codes.includes(toBu))) {
    return sendError(res, 403, 'Forbidden', `ย้ายไป ${toBu} ไม่ได้ ไม่มีสิทธิ์ BU นี้`);
  }
  const from = (cur.department_code ?? '').trim().toUpperCase() || null;
  if (from !== toBu) {
    // job_id is null ซ้ำในคำสั่ง — กันใบที่เพิ่งถูกผูกใบขอระหว่างกด
    const upd = await dbQuery<{ id: string }>(
      `update ${tbl} set department_code = $2, updated_at = now() where id = $1 and job_id is null returning id`,
      [id, toBu],
    );
    if (upd.rows.length === 0) return sendError(res, 409, 'Conflict', 'ผู้สมัครที่ผูกใบขอ ใช้ BU ตามใบขอ ย้ายไม่ได้');
    await auditFromAuthed(req, {
      action: 'job_application.move_bu',
      entityType: 'job_application',
      entityId: id,
      before: { department_code: from },
      after: { department_code: toBu },
    });
  }
  const out = await queryWithLegacyFallback(`select {{cols}} from ${tbl} a where a.id = $1`, [id]);
  if (!out[0]) return sendError(res, 404, 'Not found');
  return res.status(200).json({ item: toApplication(out[0], req.user.sub), from, to: toBu });
}

/**
 * ยกเลิกข้อมูลผู้สมัคร (ซ่อนจากรายชื่อหลัก) / กู้คืน — Choice ของเจ้าของ 4 ต.ค. 2569
 * จำกัดตาม BU เหมือนทุก action · บันทึก audit ว่าใครกด (ประวัติไม่โชว์บนจอ)
 */
async function patchCancelled(req: AuthedReq, res: ApiRes, id: string, cancelled: boolean, rawReason: unknown) {
  const { rows } = await dbQuery<{ job_id: string | null; department_code: string | null; full_name: string }>(
    `select job_id, department_code, created_by_name, full_name from ${tbl} where id = $1 limit 1`,
    [id],
  );
  const cur = rows[0];
  if (!cur) return sendError(res, 404, 'Not found');
  if (!(await isApplicationInWriteScope(req.user, cur))) return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
  const reason = typeof rawReason === 'string' && rawReason.trim() ? rawReason.trim().slice(0, 300) : null;
  try {
    if (cancelled) {
      await cancelApplication({ id, byUserId: req.user.sub ?? null, byName: req.user.email ?? null, reason });
    } else {
      await restoreApplication(id);
    }
  } catch (e) {
    if (isUndefinedTable(e)) {
      return sendError(res, 503, 'Migration required', 'ปุ่มยกเลิกข้อมูลต้องรัน migration 135 ก่อน — ยังใช้ไม่ได้');
    }
    throw e;
  }
  await auditFromAuthed(req, {
    action: cancelled ? 'job_application.cancel' : 'job_application.restore',
    entityType: 'job_application',
    entityId: id,
    after: { cancelled, reason },
  });
  return res.status(200).json({ ok: true, cancelled });
}

async function patchStatus(req: AuthedReq, res: ApiRes) {
  const raw = await readJsonBody(req);
  if (typeof raw !== 'object' || raw === null) {
    return sendError(res, 400, 'Bad request', 'Invalid JSON body');
  }
  const b = raw as Record<string, unknown>;
  const id = getString(b.id);
  if (!id) return sendError(res, 400, 'Bad request', 'id required');

  // "เก็บไปติดต่อ / คืน" — action แยกจากการแก้สถานะ/โน้ต
  if (typeof b.claim === 'boolean') return patchClaim(req, res, id, b.claim);
  // "เก็บ Lead / ลบ Lead" — ปัดออกจากรายชื่อทำงาน (ดู migration 083)
  if (typeof b.lead === 'boolean') return patchLead(req, res, id, b.lead);
  // แก้เบอร์ (ใบที่ติดธงเบอร์ใช้โทรไม่ได้ — migration 087)
  if (typeof b.phone === 'string') return patchPhone(req, res, id, b.phone);
  // ขั้นในกระบวนการจ้าง + เช็คลิสต์ (094) — action แยก ไม่ปนกับ status เดิม
  if (b.selection_status !== undefined || b.prep_checklist !== undefined) {
    return patchSelectionProgress(req, res, id, b);
  }
  // "กดโทร" — จดเวลาที่หยิบสายโทรออก (095)
  if (b.dial === true) return patchDial(req, res, id);
  // แก้ข้อมูลผู้สมัครจากป๊อปรายละเอียด (1 ต.ค. 2569) — เก็บ log ว่าใครแก้ ไม่โชว์บนจอ
  if (b.profile !== undefined) return patchProfile(req, res, id, b.profile);
  // ยกเลิกข้อมูลผู้สมัคร / กู้คืน (135 · 4 ต.ค. 2569) — ซ่อนจากรายชื่อหลัก AI ไม่โทรเอง
  if (typeof b.cancelled === 'boolean') return patchCancelled(req, res, id, b.cancelled, b.cancel_reason);
  // ย้าย BU ของผู้สมัครที่ไม่ผูกใบขอ (Choice 8 ธ.ค. 2569)
  if (b.move_bu !== undefined) return patchMoveBu(req, res, id, b.move_bu);

  const hasStatus = b.status !== undefined;
  const hasNote = b.admin_note !== undefined;
  if (!hasStatus && !hasNote) {
    return sendError(res, 400, 'Bad request', 'ต้องระบุ status หรือ admin_note');
  }
  if (hasStatus && !isStatus(b.status)) {
    return sendError(res, 400, 'Bad request', 'สถานะไม่ถูกต้อง');
  }
  const adminNote =
    b.admin_note === null || b.admin_note === ''
      ? null
      : typeof b.admin_note === 'string'
        ? b.admin_note.trim().slice(0, 2000)
        : null;

  const { rows: beforeRows } = await dbQuery<{
    status: string;
    admin_note: string | null;
    job_id: string | null;
    department_code: string | null;
  }>(`select status, admin_note, job_id, department_code, created_by_name from ${tbl} where id = $1 limit 1`, [id]);
  const before = beforeRows[0];
  if (!before) return sendError(res, 404, 'Not found');

  // จำกัดตาม BU — กันเปลี่ยนสถานะ/โน้ตใบสมัครของงานแผนกอื่นด้วยการเดา id
  // (ยอมใบที่จำแผนกตัวเองไว้ด้วย — ใบขอปิดแล้วต้องยังกดได้ถ้าเป็นแผนกตัวเอง)
  if (!(await isApplicationInWriteScope(req.user, before))) {
    return sendError(res, 403, 'Forbidden', OUT_OF_SCOPE);
  }

  const rows = await queryWithLegacyFallback(
    `
    update ${tbl} a
    set status = coalesce($2, status),
        admin_note = case when $3::boolean then $4 else admin_note end,
        updated_at = now()
    where a.id = $1
    returning {{cols}}
    `,
    [id, hasStatus ? (b.status as string) : null, hasNote, adminNote],
  );
  const row = rows[0];
  if (!row) return sendError(res, 404, 'Not found');

  await auditFromAuthed(req, {
    action: 'job_application.update',
    entityType: 'job_application',
    entityId: row.id,
    before: { status: before.status, admin_note: before.admin_note },
    after: { status: row.status, admin_note: row.admin_note },
  });

  return res.status(200).json({ item: toApplication(row, req.user.sub) });
}

/** ตอบไม่ได้เพราะสิทธิ์ — ตัวโหลดรายชื่อโยนออกมาให้เส้นที่เรียกตอบเป็น 403 */
class ListAccessError extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * รายชื่อผู้สมัคร (ใบที่คนดูเห็น) + ข้อมูลเติมทุกขั้น — แยกออกมาจาก GET (3 ธ.ค. 2569) ให้โหมดทีละหน้า (`view=page`) ใช้ตัวเดียวกัน
 * `query` = พารามิเตอร์ชุดเดียวกับ GET เดิม (job_id · lead · bucket · cancelled · view/scope · first)
 */
async function loadListItems(
  req: AuthedReq,
  query: Record<string, unknown> | undefined,
  scopedJobIds: Set<string> | null,
  st: ReturnType<typeof serverTimer>,
) {
    const jobId = getString(query?.job_id);
    if (jobId && scopedJobIds && !scopedJobIds.has(jobId)) {
      throw new ListAccessError(403, 'Forbidden', OUT_OF_SCOPE);
    }
    // แผนกของผู้ใช้ — คู่กับ department_code บนใบสมัคร ทำให้ใบขอปิดแล้วรายชื่อยังอยู่
    const deptScope = await loadUserDepartmentScope(req.user);
    // การติดต่อ "ทุกคน" เฉพาะ role ที่เปิดสิทธิ์ `contact_view_all` (ค่าเริ่ม Admin + Supervisor · เจ้าของ 10 พ.ย. 2569)
    const everyoneContact = wantsEveryoneContact(query, req.user.role);
    if (everyoneContact) {
      const access = await checkFunctionAccess(req.user.role, 'contact_view_all');
      if (!access.ok) throw new ListAccessError(403, 'Forbidden', 'ไม่มีสิทธิ์ดูรายชื่อการติดต่อของทุกคน');
    }
    // การ์ด "ต้องทำ" ของภาพรวม (?bucket=waiting_staff|uncalled_now|overdue_now) — คนชุดเดียวกับเลขบนการ์ด (เจ้าของ 18 พ.ย. 2569)
    // id มาจากตัวนับของการ์ดเอง (`backlogIds`) · BU ชุดเดียวกับภาพรวม (`?bu=`) · id ตรวจรูปแบบก่อนต่อ SQL
    const bucketParam = getString(query?.bucket);
    let backlogWhere: string | null = null;
    if (isBacklogBucket(bucketParam)) {
      const picked = pickDashboardBuSet(await loadMatchingBuScope(req.user), query?.bu);
      const ids = (await backlogIds(bucketParam, picked.buSet)).filter((id) => BACKLOG_ID_RE.test(id));
      backlogWhere = ids.length ? `a.id = any(array[${ids.map((id) => `'${id}'`).join(',')}]::uuid[])` : 'false';
    }
    const q = buildApplicationsListQuery({
      jobId,
      scopedJobIds,
      viewerId: req.user.sub,
      viewerDepartment: deptScope.mode === 'code' ? deptScope.codes : null,
      leadView: getString(query?.lead) === '1',
      // drill-down จากกล่อง dashboard — รับเฉพาะชื่อถังที่รู้จัก (เงื่อนไขมาจาก
      // bucketCondition ที่เดียว ห้ามรับ SQL จาก client)
      bucketWhere: backlogWhere ?? (isOverviewBucket(bucketParam) ? bucketCondition(bucketParam as OverviewBucket) : null),
      // แท็บติดตามนัดหมาย "ทุกคน" — สิทธิ์ตัดสินที่นี่ (staff ส่งมา = ลิสต์เดิม)
      everyoneAppointments: wantsEveryoneAppointments(query, req.user.role),
      everyoneContact,
      everyoneBucket: req.user.role === 'admin' || req.user.role === 'supervisor',
      first: (() => { const n = Number(getString(query?.first)); return Number.isFinite(n) && n > 0 ? Math.min(n, 1000) : null; })(),
    });
    const showClaimer = everyoneContact;
    const rows = await queryWithLegacyFallback(
      q.sql,
      q.params,
      q.claimWhere,
      q.legacyClaimWhere,
      q.leadWhere,
    );
    st.mark('main');
    /**
     * ใบที่ "ยกเลิกข้อมูลผู้สมัคร" (135) — ไม่อยู่ในรายชื่อหลักทุกแท็บ · `?cancelled=1` = ดูเฉพาะที่ยกเลิก (กู้คืนได้)
     */
    if (rows.length >= APPLICATIONS_LIST_MAX) {
      logWarn('job-applications.list ถึงราวกันตก — รายชื่อเก่าสุดไม่ได้ถูกส่ง', { max: APPLICATIONS_LIST_MAX });
    }
    const allItems = rows.map((r) => toApplication(r, req.user.sub, showClaimer));
    // "เก็บโดย …" ให้เป็นชื่อเล่น ไม่ใช่อีเมล (บางใบจดอีเมลไว้) — เฉพาะปุ่ม "ทุกคน"
    if (showClaimer) {
      const displayOf = await loadStaffDisplay();
      for (const item of allItems) {
        const rec = item as Record<string, unknown>;
        for (const k of ['claimed_by_name', 'lead_by_name'] as const) {
          const v = typeof rec[k] === 'string' ? (rec[k] as string).trim() : '';
          if (v.includes('@')) rec[k] = displayOf(v.toLowerCase()) ?? v;
        }
      }
    }
    const cancels = await loadCancellations(allItems.map((i) => i.id));
    st.mark('cancel');
    const wantCancelled = getString(query?.cancelled) === '1';
    const items = allItems.filter((i) => cancels.has(i.id) === wantCancelled);
    // ซ้ำกับ iRecruit (143) — ป้าย "ซ้ำ iRecruit" บนแท็บผู้สมัคร · AI ไม่โทรเองใบพวกนี้
    const irDups = await loadIrecruitDups(items.map((i) => i.id)).catch(() => new Map<string, IrecruitDup>());
    st.mark('irdup');
    for (const item of items) {
      const d = irDups.get(item.id);
      if (d) (item as Record<string, unknown>).irecruit_dup_at = d.appliedAt;
    }
    for (const item of items) {
      const c = cancels.get(item.id);
      if (c) {
        const rec = item as Record<string, unknown>;
        rec.cancelled_at = c.at;
        rec.cancelled_by_name = c.byName;
        rec.cancel_reason = c.reason;
      }
    }

    /**
     * 🔴 ข้อมูลประกอบทุกก้อนเริ่มพร้อมกัน (QA 5 ธ.ค. 2569 "แก้ได้เลยไหม" — เปิดหน้าผู้สมัคร/การติดต่อครั้งแรก 3.8–5.6 วิ
     * เพราะ 14 ก้อนข้างล่างรอกันทีละก้อน ทั้งที่ไม่ได้ใช้ผลของกันและกัน) · จำกัดทีละ 4 ก้อน กันช่องต่อฐาน (PG_MAX 10) เต็ม
     * ที่แนบลงแถวยังเหมือนเดิมทุกบรรทัด (ใช้ผลจาก `pre` แทนเรียกใหม่) · ก้อนไหนล้ม = โยนตอน await ในบล็อกเดิม (catch ของเดิมรับ)
     */
    const runLimited = makeLimiter(4);
    const pre = {
      outcome: runLimited(() => loadLatestCallOutcomeByPhone(items.map((i) => i.phone))),
      callState: runLimited(() => loadLatestCallStateByPhone(items.map((i) => i.phone))),
      answers: runLimited(() => loadLatestAiAnswerByApplication(items.map((i) => i.id))),
      irStatus: runLimited(() => loadIrecruitImportStatus(items.filter((i) => i.created_by_name === 'iRecruit').map((i) => i.id))),
      applyCounts: runLimited(() => loadApplyCounts(items.map((i) => i.id))),
      heard: runLimited(() => loadGreetingHeard(items)),
      apptByPhone: runLimited(() => loadAppointmentByPhone(items.map((i) => i.phone))),
      apptByApp: runLimited(() => loadContactAppointments(items.map((i) => i.id))),
      progress: runLimited(() => loadProgressByJobs(items.filter((it) => it.job_id).map((it) => ({ jobId: String(it.job_id), phone: it.phone })))),
      contactResults: runLimited(() => loadLatestContactResults(items.map((i) => i.id))),
      noCall: runLimited(() => loadNoCallByApplication(items.map((i) => String(i.id)))),
      attendance: runLimited(() => loadLatestAttendanceByApplication(items.map((i) => i.id))),
      screening: runLimited(() => loadLatestScreeningByApplication(items.map((i) => i.id))),
      boardPhones: runLimited(() => loadBoardPhoneSet()),
      // เหตุที่ตัวส่งยังไม่ส่ง AI — ปุ่มบนจอเปลี่ยนได้ จึงดึงสดทุกครั้ง (ไม่เตรียมล่วงหน้า) แค่ดึงพร้อมก้อนอื่น
      blocks: runLimited(() =>
        dbQuery<{ id: string; ai_block_reason: string; ai_block_at: Date | string | null }>(
          `select id::text, ai_block_reason, ai_block_at from ${tbl} where id = any($1::uuid[]) and ai_block_reason is not null`,
          [items.map((i) => i.id)],
        ).then((r) => r.rows),
      ),
    };

    // แนบผลโทรล่าสุดต่อคน — แท็บ "รายชื่อที่สนใจ" ของกล่องงานใช้ตัวนี้กรอง
    // (เจ้าของเคาะ 13 ส.ค. 2569: สนใจ = ตอบสนใจ **ตอนโทร** ไม่ใช่สถานะใบสมัคร)
    // ⚠️ คิวรีเดียวสำหรับทั้งลิสต์ · ล้มก็ไม่ทำให้รายชื่อหาย แค่ไม่มีผลโทรให้กรอง
    try {
      const byPhone = await pre.outcome;
      st.mark('outcome');
      if (byPhone.size > 0) {
        for (const item of items) {
          const hit = byPhone.get(toE164Thai(item.phone || '') || '');
          if (hit) {
            (item as Record<string, unknown>).last_call_outcome = hit.outcome;
            (item as Record<string, unknown>).last_call_at = hit.at;
            (item as Record<string, unknown>).last_call_by = hit.by;
          }
        }
      }
      /**
       * สถานะสายล่าสุด (21 ก.ย. 2569) — **ต่างจากผลโทรข้างบน**
       * ผลโทรมีเฉพาะสายที่จบแล้ว · อันนี้บอกได้ตั้งแต่ "รออยู่ในคิว / AI รับไปโทรแล้ว"
       * ซึ่งเป็นสิ่งที่เจ้าของสั่งให้แท็บ "รายชื่อ" ของกล่องงานรายงานแบบหน้าติดตาม
       */
      const stateByPhone = await pre.callState;
      st.mark('callstate');
      if (stateByPhone.size > 0) {
        for (const item of items) {
          const hit = stateByPhone.get(toE164Thai(item.phone || '') || '');
          if (hit) {
            const rec = item as Record<string, unknown>;
            rec.last_call_status = hit.status;
            // ป้าย "รอ AI โทร" บอกครบ (14 ต.ค. 2569) — โทรไปแล้วกี่ครั้ง · โทรซ้ำเมื่อไร · ผลรอบก่อน
            rec.last_call_attempts = hit.attempts ?? null;
            rec.last_call_next_at = hit.nextAt ?? null;
            rec.last_call_followup = hit.followup ?? null;
            rec.last_call_prev_outcome = hit.lastOutcome ?? null;
            rec.last_call_push_state = hit.pushState ?? null;
            rec.last_call_import_status = hit.importStatus ?? null;
            rec.last_call_sent_at = hit.sentAt ?? null;
            rec.last_call_queue_ahead = hit.queueAhead ?? null;
          }
        }
      }
      // คำตอบที่ผู้สมัครตอบ AI (ถังผล + เวลา · 30 ก.ย. 2569) — คอลัมน์ "คำตอบกับ AI" ของแท็บผู้สมัคร
      const answers = await pre.answers;
      st.mark('answers');
      for (const item of items) {
        const hit = answers.get(item.id);
        if (hit) (item as Record<string, unknown>).ai_answer = hit;
      }
      // สถานะใน iRecruit ของรายชื่อที่ดึงมา (158 · 21 ต.ค. 2569) — ทีมโทรใน iRecruit ⇒ บอกว่าค้างหรือทำแล้ว
      const irStatus = await pre.irStatus;
      st.mark('irstatus');
      for (const item of items) {
        const st = irStatus.get(item.id);
        if (st) (item as Record<string, unknown>).irecruit_status = st;
      }
      // เคยสมัครมากี่ครั้ง (เบอร์เดียวกัน · 21 ต.ค. 2569 เจ้าของ "บอกเลยคนนี้เคยสมัครมากี่ครั้ง") — ป้ายบนแถว
      const applyCounts = await pre.applyCounts;
      st.mark('applycount');
      for (const item of items) {
        const n = applyCounts.get(item.id);
        if (n) (item as Record<string, unknown>).apply_count = n;
      }
      // "บอก AI" จากสายทักทายทั่วไป (15 ต.ค. 2569) — ป้ายบนแถว ไม่เขียนทับใบ
      const heard = await pre.heard;
      st.mark('heard');
      for (const item of items) {
        const hit = heard.get(item.id);
        if (hit) (item as Record<string, unknown>).ai_heard = hit;
      }
      // วันนัดสัมภาษณ์ — มาได้ 2 ทาง (แท็บติดตามนัดหมายโชว์คอลัมน์นี้):
      // 1) ตกลงตอนโทร (call hold · migration 085 · คีย์เบอร์)
      // 2) บันทึกผลติดต่อ "สำเร็จ+นัดได้" (contact log · migration 086 · คีย์ใบ)
      // ⚠️ contact log ชนะ — เป็นการบันทึกที่เจาะจงใบนี้ตรง ๆ (มีสถานที่+ใบขอด้วย)
      const [apptByPhone, apptByApp] = await Promise.all([pre.apptByPhone, pre.apptByApp]);
      st.mark('appt');
      for (const item of items) {
        const fromLog = apptByApp.get(item.id);
        const fromCall = apptByPhone.get(toE164Thai(item.phone || '') || '');
        const at = fromLog?.at ?? fromCall;
        if (at) {
          (item as Record<string, unknown>).appointment_at = at;
          if (fromLog?.place) (item as Record<string, unknown>).appointment_place = fromLog.place;
          if (fromLog?.jobLabel) (item as Record<string, unknown>).appointment_job = fromLog.jobLabel;
          if (fromLog?.by) (item as Record<string, unknown>).appointment_by = fromLog.by;
        }
      }
      /**
       * ขั้นในกระบวนการจ้างจาก **ตารางกลาง** (105 · Phase 6.2) — ทับค่าบนใบสมัคร
       * เพราะตารางกลางคือแหล่งใหม่ที่คนจาก match ใช้ร่วมกัน · ตารางยังไม่ migrate
       * = Map ว่าง → ค่าบนใบสมัครยังทำงานเหมือนเดิม (ถอยกลับได้)
       * คีย์คือ (job_id, phone) — คิวรีเดียวทั้งลิสต์ (10 พ.ย. 2569 · เดิมยิงทีละใบขอ ~200 รอบ ≈ 2.6 วิ)
       */
      const progress = await pre.progress;
      st.mark('progress');
      if (progress.size > 0) {
        for (const it of items) {
          if (!it.job_id) continue;
          const hit = progress.get(`${String(it.job_id).trim()}|${toE164Thai(it.phone || '') || ''}`);
          if (!hit) continue;
          const rec = it as Record<string, unknown>;
          if (hit.selectionStatus) rec.selection_status = hit.selectionStatus;
          if (Object.keys(hit.prepChecklist).length > 0) rec.prep_checklist = hit.prepChecklist;
          if (hit.unitSiteCode) rec.unit_site_code = hit.unitSiteCode;
          if (hit.unitName) rec.unit_name_progress = hit.unitName;
        }
      }
      // ผลติดต่อล่าสุดที่เจ้าหน้าที่บันทึก (086) — Phase 5.11: `ok=false` = "ไม่สนใจ"
      // ⚠️ ส่งเวลามาด้วย เพราะฝั่งหน้าเว็บเทียบกับเวลาผลโทรว่าอันไหนใหม่กว่า
      const contactResults = await pre.contactResults;
      st.mark('contact');
      for (const item of items) {
        const hit = contactResults.get(item.id);
        if (hit) {
          (item as Record<string, unknown>).last_contact_ok = hit.ok;
          (item as Record<string, unknown>).last_contact_at = hit.at;
          if (hit.appointmentFailed) (item as Record<string, unknown>).last_appointment_failed = true;
          if (hit.reason) (item as Record<string, unknown>).last_contact_reason = hit.reason;
        }
      }
      // เหตุที่ตัวส่งอัตโนมัติยังไม่ส่ง AI (169 · 28 ต.ค. 2569 "ทำไมไม่โทร") — อ่านไม่ได้ = ไม่มีเหตุ (จอใช้คำเดิม)
      try {
        const blocks = await pre.blocks;
        st.mark('block');
        const byId = new Map(blocks.map((b) => [b.id, b]));
        for (const item of items) {
          const hit = byId.get(String(item.id));
          if (!hit) continue;
          (item as Record<string, unknown>).ai_block_reason = hit.ai_block_reason;
          // เวลาที่ตัวส่งจดเหตุ = เวลาเข้ากล่องส่ง AI ไม่ได้ (`rmBoxEnteredAt.ts` · 27 พ.ย. 2569)
          if (hit.ai_block_at) (item as Record<string, unknown>).ai_block_at = new Date(hit.ai_block_at).toISOString();
        }
      } catch (e) {
        if (!isUndefinedColumn(e)) logError('job-applications: ai_block_reason', e);
      }
      // ปุ่ม "ไม่โทร" (200 · 26 พ.ย. 2569) — จอย้ายใบไปกล่องของเหตุผล · ยังไม่รัน 200 = ไม่มีช่อง
      try {
        const noCall = await pre.noCall;
        st.mark('nocall');
        for (const item of items) {
          const hit = noCall.get(String(item.id));
          if (!hit) continue;
          (item as Record<string, unknown>).no_call_reason_id = hit.reasonId;
          (item as Record<string, unknown>).no_call_label = hit.label;
          (item as Record<string, unknown>).no_call_box = hit.box;
          (item as Record<string, unknown>).no_call_at = hit.at;
          (item as Record<string, unknown>).no_call_by_name = hit.by;
        }
      } catch (e) {
        if (!isUndefinedColumn(e)) logError('job-applications: no_call', e);
      }
      // คำตอบช่องเสริมของฟอร์ม (201 · 27 พ.ย. 2569 · `applyForms.ts`) — ป๊อปผู้สมัครโชว์ · ยังไม่รัน 201 = ไม่มีช่อง
      try {
        const { rows: extras } = await dbQuery<{ id: string; extra_answers: unknown }>(
          `select id::text as id, extra_answers from ${tableInAppSchema('public_job_applications')}
            where id = any($1::uuid[]) and extra_answers is not null`,
          [items.map((i) => String(i.id))],
        );
        st.mark('extras');
        const byId = new Map(extras.map((x) => [x.id, x.extra_answers]));
        for (const item of items) {
          const ans = byId.get(String(item.id));
          if (ans) (item as Record<string, unknown>).extra_answers = ans;
        }
      } catch (e) {
        if (!isUndefinedColumn(e)) logError('job-applications: extra_answers', e);
      }
      // ผลติดตามนัดล่าสุด (มา/ไม่มา/เลื่อน — migration 089) — แท็บนัดหมายโชว์ชิป/ปุ่ม
      const attendance = await pre.attendance;
      st.mark('attendance');
      for (const item of items) {
        const hit = attendance.get(item.id);
        if (!hit) continue;
        // ผลของนัดรอบก่อน (เลื่อนนัด/ไม่มาแล้วนัดใหม่) ไม่ใช่ผลของนัดปัจจุบัน — เจ้าของ 18 พ.ย. 2569
        // "ถ้าเลื่อนนัดแล้วมีวันที่ถัดไปก็เป็นเลื่อน" ⇒ นัดใหม่ยังรอลง มา/ไม่มา
        const current = (item as Record<string, unknown>).appointment_at;
        if (isEarlierAppointment(hit.appointmentAt, typeof current === 'string' ? current : null)) {
          if (hit.result === 'rescheduled') (item as Record<string, unknown>).rescheduled_from = hit.appointmentAt;
          continue;
        }
        (item as Record<string, unknown>).attendance_result = hit.result;
        (item as Record<string, unknown>).attendance_at = hit.createdAt;
      }
      // ผู้สรรหาของผู้สมัครรายคน (154 · 19 ต.ค. 2569 "ข้อมูลผู้สรรหา ทำให้แก้ไขได้") — ว่าง = ใช้ของใบขอ
      // แนบแยกจากชุดคอลัมน์หลัก (มีชั้นสำรองหลายรุ่นฐาน) · ยังไม่รัน 154 = ไม่แนบ ไม่ล้ม
      try {
        const { rows: rec } = await dbQuery<{ id: string; recruiter_name: string }>(
          `select id::text as id, recruiter_name from ${tbl}
            where id = any($1::uuid[]) and coalesce(btrim(recruiter_name), '') <> ''`,
          [items.map((i) => i.id)],
        );
        st.mark('recruiter');
        const recOf = new Map(rec.map((r) => [r.id, r.recruiter_name.trim()]));
        for (const item of items) {
          const hit = recOf.get(item.id);
          if (hit) (item as Record<string, unknown>).recruiter_name = hit;
        }
      } catch (e) {
        if (!isUndefinedColumn(e)) throw e;
      }
      // ผ่าน/ไม่ผ่าน หลังมาตามนัด (151 · 18 ต.ค. 2569) — แท็บนัดหมายโชว์ปุ่ม/ชิป
      const screening = await pre.screening;
      st.mark('screening');
      for (const item of items) {
        const hit = screening.get(item.id);
        if (hit) (item as Record<string, unknown>).screening_result = hit.result;
      }
      // "ได้ใบสมัครแล้ว" = ชื่อขึ้นบอร์ด ERP (16 ส.ค. · เส้นแบ่งสรรหา→คัดสรร)
      // จับคู่ด้วยเบอร์ E.164 · ERP อ่านไม่ได้ = null → ไม่แนบ flag (หน้าถือว่า "ยังไม่รู้")
      const boardPhones = await pre.boardPhones;
      st.mark('board');
      if (boardPhones) {
        for (const item of items) {
          const e164 = toE164Thai(item.phone || '');
          if (e164 && boardPhones.has(e164)) {
            (item as Record<string, unknown>).on_board = true;
          }
        }
      }
    } catch (e) {
      logError('job-applications: load call outcomes failed', e, { userId: req.user.sub });
    }
    return items;
}

/**
 * ═══ GET ?paged=1 — หน้าผู้สมัคร/การติดต่อ/นัดหมาย โหมดทีละหน้า (3 ธ.ค. 2569 · `api/_lib/rmListPage.ts`) ═══
 * ใบชุดเดียวกับ GET เดิม (`loadListItems` · พารามิเตอร์ lead/cancelled/view/scope เดิม) → ตัวคิดเดียวกับหน้าเว็บ (`rmListModel.ts`)
 * → ตอบเลขทุกชิป/แท็บ/แถบกรอง + แถวของหน้าที่ขอ · `all=1` = ทุกแถวที่กรองอยู่ (ส่งออก/พิมพ์) · `find=<id>` = ใบนั้นอยู่หน้าไหน
 */
// ใบต่อชุดก้อนละหลาย MB — จำได้ไม่เกิน 16 ชุดพร้อมกัน (หมดอายุ 60 วิ) กันหน่วยความจำ server บวม
const pageRowsCache = shortCache<Awaited<ReturnType<typeof loadListItems>>>(RM_PAGE_ROWS_TTL_MS, 16);
const boardJobsCache = shortCache<JobRequest[]>(60_000, 20);

async function listPage(req: AuthedReq, res: ApiRes, scopedJobIds: Set<string> | null) {
  const st = serverTimer();
  const q = (req.query ?? {}) as Record<string, unknown>;
  const pick = (k: string) => getString(q[k]);
  // ชุดใบที่โหลด = พารามิเตอร์ชุดเดิมของ GET (ไม่รับ job_id/bucket/first — สองโหมดนั้นเล็กอยู่แล้ว ใช้แบบเดิม)
  const rowsQuery: Record<string, unknown> = { lead: pick('lead'), cancelled: pick('cancelled'), view: pick('view'), scope: pick('scope') };
  const rowsKey = JSON.stringify([req.user.sub, req.user.role, rowsQuery, pick('rev')]);
  let items: Awaited<ReturnType<typeof loadListItems>>;
  try {
    // จดเวลาขั้นข้างในลงหัว Server-Timing ด้วย (ตอนคิดใหม่เท่านั้น) — วัดว่าดึงรายชื่อหรือข้อมูลประกอบช้า ก่อนทำคิดล่วงหน้า (5 ธ.ค. 2569)
    items = await pageRowsCache(rowsKey, () => loadListItems(req, rowsQuery, scopedJobIds, st));
  } catch (e) {
    if (e instanceof ListAccessError) return sendError(res, e.status, e.title, e.message);
    throw e;
  }
  st.mark('rows');
  const deptScope = await loadUserDepartmentScope(req.user);
  const closedDays = closedDaysOf(q.closed_days);
  const jobs = await boardJobsCache(JSON.stringify([deptScope, closedDays]), () =>
    loadBoardJobs(deptScope, closedDays, {
      listOpen: async (scope) => (await readUnitRequestListThroughCache({ limit: 500, departmentScope: scope })).value,
      listClosed: async (cq) => {
        const closed = await listSiamrajClosedRequests(cq);
        await attachAssignments(closed);
        await attachUnitSector(closed);
        return closed;
      },
    }),
  ).catch((e) => {
    // ใบขออ่านไม่ได้ = ไม่มีหัวข้อผู้สรรหา/BU/ความใกล้ (เหมือนหน้าเว็บตอนใบขอยังโหลดไม่ขึ้น) · รายชื่อยังขึ้น
    logError('job-applications paged: board jobs', e);
    return [] as JobRequest[];
  });
  st.mark('jobs');
  // อายุที่ AI ไม่โทร "ตาม BU" (ตั้งค่า) — กล่องอายุเกินต้องใช้ชุดเดียวกับตัวส่ง AI (QA 5 ธ.ค. 2569 · เดิมใช้ค่าที่ค้างในหน่วยความจำ)
  await loadAiAgePolicy().catch(() => undefined);
  const state = parseRmListState(pick('state'));
  const lookups = buildRmJobLookups(jobs);
  const model = buildRmListModel({
    rows: items as unknown as PublicApplication[],
    state,
    rmFilters: { ...EMPTY_RM_FILTERS, dateFrom: state.dateFrom, dateTo: state.dateTo },
    lookups: { recruiterOf: lookups.recruiterOf, areaOf: lookups.areaOf, buOf: lookups.buOf },
    now: new Date(),
    contactChipIds: CONTACT_CHIPS.map((c) => c.id),
  });
  st.mark('model');
  const size = pageSizeOf(q.size);
  const total = model.shown.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const findId = pick('find');
  const foundIndex = findId ? model.shown.findIndex((r) => r.id === findId) : -1;
  const askedPage = foundIndex >= 0 ? Math.floor(foundIndex / size) + 1 : Math.floor(Number(pick('page'))) || 1;
  const page = Math.min(Math.max(1, askedPage), pages);
  res.setHeader?.('Server-Timing', st.header());
  res.setHeader?.('Cache-Control', 'no-store');
  return res.status(200).json({
    total,
    page,
    size,
    loaded: items.length,
    filteredCount: model.filtered.length,
    tabCounts: model.tabCounts,
    listViewCounts: model.listViewCounts,
    facets: model.facets,
    contactChipCounts: model.contactChipCounts,
    appointmentBoard: model.appointmentBoard,
    appointmentPlaces: model.appointmentPlaces,
    elsewhere: model.elsewhere,
    dayRows: model.dayRows,
    rows: pick('all') === '1' ? model.shown : model.shown.slice((page - 1) * size, page * size),
    // ใบที่ขอให้หา (?open=) — อยู่ในชุดที่โหลดแต่ไม่อยู่ในชุดที่กรอง = ส่งใบมาให้เปิดป๊อปได้
    ...(findId ? { found: (items as unknown as PublicApplication[]).find((r) => r.id === findId) ?? null, foundShown: foundIndex >= 0 } : {}),
  });
}

async function handler(req: AuthedReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'POST') {
    try {
      return await createByStaff(req, res);
    } catch (e) {
      return handleApiError(res, e, 'job-applications POST', { userId: req.user.sub });
    }
  }

  if (method === 'PATCH') {
    try {
      return await patchStatus(req, res);
    } catch (e) {
      return handleApiError(res, e, 'job-applications PATCH', { userId: req.user.sub });
    }
  }

  if (method !== 'GET') {
    res.setHeader?.('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  res.setHeader?.('Cache-Control', 'no-store');

  try {
    // จำกัดตาม BU — ใบสมัครผูกกับ job_id ('siamraj-sql:<เลขใบขอ>') จึงกรองจากใบขอที่ผู้ใช้เห็นได้
    // (null = admin เห็นทุกแผนก) · ใบสมัครที่ไม่ระบุงาน (job_id null) ผูก BU ไม่ได้ → staff ไม่เห็น
    const scopedJobIds = await loadScopedJobIdSet(req.user);

    // ป๊อปรายละเอียดผู้สมัคร แท็บ "ประวัติการสมัคร" + "การโทร" (1 ต.ค. 2569) — อ่านอย่างเดียว
    const detailOf = getString(req.query?.detail_of);
    if (detailOf) return await getApplicationDetailExtras(req, res, detailOf);

    if (getString(req.query?.counts) === '1') {
      // ⚠️ ต้องกรอง `not is_lead` ให้ตรงกับ dialog กล่องงาน (?job_id= ใช้ leadWhere='not is_lead')
      // ไม่งั้นเก็บ Lead แล้วเลขบนการ์ด (8) ไม่ตรงกับที่กดเข้าไปเห็น (5) — เชื่อไม่ได้
      // ฐานที่ยังไม่รัน 083 (ไม่มีคอลัมน์ is_lead) → ถอยเป็นนับทั้งหมด (42703)
      // ไม่นับใบที่ "ยกเลิกข้อมูลผู้สมัคร" (135) — เลขบนการ์ดต้องเท่ารายชื่อที่กดเข้าไปเห็น
      const NOT_CANCELLED = `and not exists (select 1 from ${tableInAppSchema('application_cancellations')} x where x.application_id = ${tbl}.id)`;
      /**
       * 🔴 15 ต.ค. 2569 (เจ้าของ "ไม่นับใบที่ยกเลิกแล้ว"): ยอดอื่นบนการ์ดต้องไม่นับใบที่ยกเลิกข้อมูลเหมือน `counts`
       * เดิมกรองแค่ `counts` → ยกเลิกใบทดสอบแล้วการ์ดยัง "ส่ง AI แล้ว 2/2" (aiCounts/ที่มา/Lead นับใบที่ยกเลิกด้วย)
       * ยังไม่รัน 135 (ไม่มีตารางยกเลิก) = นับแบบเดิม
       */
      const notCancelledA = `and not exists (select 1 from ${tableInAppSchema('application_cancellations')} x where x.application_id = a.id)`;
      const withoutCancelled = async <T extends Record<string, unknown>>(sql: (f: string) => string): Promise<T[]> => {
        try {
          return (await dbQuery<T>(sql(notCancelledA))).rows;
        } catch (e) {
          if (!isUndefinedTable(e)) throw e;
          return (await dbQuery<T>(sql(''))).rows;
        }
      };
      const countsSql = (leadFilter: string, cancelFilter = NOT_CANCELLED) =>
        `select job_id, count(*)::text as n from ${tbl}
          where job_id is not null ${leadFilter} ${cancelFilter} group by job_id`;
      let rows: Array<{ job_id: string; n: string }>;
      try {
        ({ rows } = await dbQuery<{ job_id: string; n: string }>(countsSql('and not is_lead')));
      } catch (e) {
        if (isUndefinedTable(e)) {
          ({ rows } = await dbQuery<{ job_id: string; n: string }>(countsSql('and not is_lead', '')));
        } else {
          if (!isUndefinedColumn(e)) throw e;
          ({ rows } = await dbQuery<{ job_id: string; n: string }>(countsSql('', '')));
        }
      }
      const counts: Record<string, number> = {};
      for (const r of rows) {
        if (scopedJobIds && !scopedJobIds.has(r.job_id)) continue;
        counts[r.job_id] = Number(r.n);
      }

      /**
       * แยกยอดตาม **ที่มา** ต่อใบขอ (เจ้าของสั่ง 16 ส.ค. 2569: *"บอกในใบขอนั้น ๆ ว่า
       * AI หากี่คน สมัครใหม่มากี่คน"*) — นิยามเดียวกับชิปบนรายชื่อ (applicationOriginSql)
       * ⚠️ อ่านไม่ได้/schema เก่า = ไม่ส่ง `countsByOrigin` มาเลย ไม่ใช่ส่งศูนย์
       * (ศูนย์แปลว่า "ไม่มีคนกลุ่มนั้น" คนละเรื่องกับ "ยังบอกไม่ได้")
       */
      let countsByOrigin: Record<string, Record<string, number>> | undefined;
      try {
        const originRows = await withoutCancelled<{ job_id: string; origin: string; n: string }>(
          (f) => `select a.job_id, ${applicationOriginExpr('a')} as origin, count(*)::text as n
             from ${tbl} a
            where a.job_id is not null and not a.is_lead ${f}
            group by a.job_id, ${applicationOriginExpr('a')}`,
        );
        countsByOrigin = {};
        for (const r of originRows) {
          if (scopedJobIds && !scopedJobIds.has(r.job_id)) continue;
          if (!isApplicationOrigin(r.origin)) continue;
          (countsByOrigin[r.job_id] ||= {})[r.origin] = Number(r.n);
        }
      } catch (e) {
        if (!isUndefinedColumn(e)) throw e;
        countsByOrigin = undefined;
      }

      /**
       * ยอด **Lead** แยกอีกก้อน (เจ้าของเคาะ 17 ส.ค. 2569: *"แยกเป็นเลขที่สอง"*)
       *
       * ที่มา: ใบที่ถูกกด "เก็บ Lead" หายจากยอดบนการ์ดทั้งก้อน (ตัวนับข้างบนกรอง
       * `not is_lead` ให้ตรงกับ dialog) — การ์ดเลยขึ้น "ผู้สมัคร 0 คน" ทั้งที่มีคนจริง
       * แก้ด้วยการโชว์สองเลขข้างกัน ไม่ใช่ยุบรวม (ยุบรวม = เลขบนการ์ดไม่ตรงกับที่กด
       * เข้าไปเห็นอีกแบบ ซึ่งเป็นเหตุผลที่ตัวนับกรอง Lead ออกตั้งแต่แรก)
       * ⚠️ schema เก่าไม่มี `is_lead` → ไม่ส่งคีย์นี้เลย (คนละเรื่องกับ "ไม่มี Lead")
       */
      let leadCounts: Record<string, number> | undefined;
      try {
        const leadRows = await withoutCancelled<{ job_id: string; n: string }>(
          (f) => `select a.job_id, count(*)::text as n from ${tbl} a
            where a.job_id is not null and a.is_lead ${f} group by a.job_id`,
        );
        leadCounts = {};
        for (const r of leadRows) {
          if (scopedJobIds && !scopedJobIds.has(r.job_id)) continue;
          leadCounts[r.job_id] = Number(r.n);
        }
      } catch (e) {
        if (!isUndefinedColumn(e)) throw e;
        leadCounts = undefined;
      }

      /**
       * ยอด "ส่งให้ AI โทรแล้ว x จาก y คน" ต่อใบขอ (เจ้าของเคาะ 22 ก.ย. 2569 นิยามกล่องงานข้อ 6:
       * *"เข้ามาแล้วถูกส่งไปหา AI เพื่อให้ AI โทรหรือยัง"*)
       *
       * sent = ใบสมัครที่มีแถวในคิว Lumos (`person_ref = 'app-<id>'` — ตรงตัว ไม่พึ่งเบอร์
       * ที่อาจซ้ำข้ามใบ) · total = ใบสมัครที่นับบนการ์ด (job_id not null · not is_lead —
       * ชุดเดียวกับ `counts` ข้างบน ให้ x/y หารกับเลข "ผู้สมัคร N คน" ได้ตรง)
       * ⚠️ อ่านไม่ได้ = ไม่ส่งคีย์ (ห้ามส่งศูนย์ — ศูนย์ = "ยังไม่ส่งสักคน" คนละเรื่องกับ "ยังบอกไม่ได้")
       */
      let aiCounts: Record<string, { sent: number; total: number; called: number }> | undefined;
      try {
        // called = โทรแล้ว (AI หรือเจ้าหน้าที่ · หลักฐานชุดเดียวกับภาพรวม `CALLED_SQL`) — คอลัมน์ "คนกรอก" หน้าใบขอ
        // ขึ้น "โทรแล้ว/คนกรอก" (เจ้าของ 2 ธ.ค. 2569 Choice · เดิมพลาดเอาเลขโทรของ Scrap มาใส่ OPL6905114 ขึ้น 0/163)
        const aiRows = await withoutCancelled<{ job_id: string; total: string; sent: string; called: string }>(
          (f) => `select a.job_id,
                  count(*)::text as total,
                  count(*) filter (where exists (
                    select 1 from ${queueTbl} q where q.person_ref = 'app-' || a.id::text
                  ))::text as sent,
                  count(*) filter (where ${CALLED_SQL})::text as called
             from ${tbl} a
            where a.job_id is not null and not a.is_lead ${f}
            group by a.job_id`,
        );
        aiCounts = {};
        for (const r of aiRows) {
          if (scopedJobIds && !scopedJobIds.has(r.job_id)) continue;
          aiCounts[r.job_id] = { sent: Number(r.sent), total: Number(r.total), called: Number(r.called) };
        }
      } catch (e) {
        // queue table มีจริงเสมอ (คิวเดินอยู่) — จับเฉพาะ schema เก่าที่ยังไม่มีคอลัมน์
        if (!isUndefinedColumn(e)) throw e;
        aiCounts = undefined;
      }

      /**
       * ผู้สมัครต่อกล่องลอย (เจ้าของ 16 พ.ย. 2569 "ทำให้เลขบนการ์ดตรงกับที่กดเข้าไปเห็น") — กติกาเดียวกับ `counts`
       * (ไม่นับ Lead · ไม่นับใบที่ยกเลิก) + ไม่นับใบที่มีคนเก็บไปโทรแล้ว (อยู่แท็บการติดต่อ ไม่อยู่แท็บผู้สมัครที่ปุ่มพาไป)
       * + ชุดเดียวกับที่ปุ่ม "ดูรายชื่อ" กรอง: ใบไม่ผูกใบขอที่สมัครผ่านประกาศกล่องลอย
       * + สิทธิ์ BU แบบรายชื่อ (ใบไม่ผูกใบขอเห็นได้เมื่อ BU ของใบอยู่ในสิทธิ์) · อ่านไม่ได้ = ไม่ส่งคีย์ (การ์ดใช้ยอดเดิม)
       */
      let standaloneCounts: Record<string, number> | undefined;
      try {
        const deptScope = await loadUserDepartmentScope(req.user);
        const deptCodes = deptScope.mode === 'code' ? deptScope.codes : null;
        if (deptScope.mode === 'none') {
          standaloneCounts = {};
        } else {
          const kindRows = await withoutCancelled<{ kind: string; dept: string | null; n: string }>(
            (f) => `select p.standalone_kind as kind, a.department_code as dept, count(*)::text as n
               from ${tbl} a join ${tableInAppSchema('recruit_postings')} p on p.id = a.posting_id
              where p.job_id is null and p.standalone_kind is not null and a.job_id is null and not a.is_lead and a.claimed_by is null ${f}
              group by p.standalone_kind, a.department_code`,
          );
          standaloneCounts = {};
          for (const r of kindRows) {
            if (deptCodes && !(r.dept && deptCodes.includes(r.dept.trim().toUpperCase()))) continue;
            standaloneCounts[r.kind] = (standaloneCounts[r.kind] ?? 0) + Number(r.n);
          }
        }
      } catch (e) {
        if (!isUndefinedColumn(e)) throw e;
        standaloneCounts = undefined;
      }

      return res.status(200).json({
        counts,
        ...(standaloneCounts ? { standaloneCounts } : {}),
        ...(countsByOrigin ? { countsByOrigin } : {}),
        ...(leadCounts ? { leadCounts } : {}),
        ...(aiCounts ? { aiCounts } : {}),
      });
    }

    if (getString(req.query?.paged) === '1') return await listPage(req, res, scopedJobIds);
    // เวลาแต่ละขั้น → หัว Server-Timing (3 ธ.ค. 2569 หน้าผู้สมัครช้า)
    const st = serverTimer();
    let items: Awaited<ReturnType<typeof loadListItems>>;
    try {
      items = await loadListItems(req, req.query, scopedJobIds, st);
    } catch (e) {
      if (e instanceof ListAccessError) return sendError(res, e.status, e.title, e.message);
      throw e;
    }
    res.setHeader?.('Server-Timing', st.header());
    return res.status(200).json({ items });
  } catch (e) {
    return handleApiError(res, e, 'job-applications GET', { userId: req.user.sub });
  }
}

export default withRbac(handler, 'job-applications');
