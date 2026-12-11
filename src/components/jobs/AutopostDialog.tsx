import React from 'react';
import { Ban, ImagePlus, LoaderCircle, Send, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FieldSelect } from '@/components/shared/FieldSelect';
import { useOptionalAuthUser } from '@/contexts/AuthContext';
import { actorNameOf } from '@/lib/actorName';
import { cn } from '@/lib/utils';
import { DASH, FB_POST_BG, FB_POST_BG_TEXT, TONE } from '@/lib/designTokens';
import type { JobRequest } from '@/types';
import { useRecruiterContact } from '@/hooks/useRecruiterContact';
import { useBuLineId } from '@/lib/buLineIdsApi';
import { jobBoardCardTitle, jobUnitSectorOf } from '@/lib/unitRequestDisplay';
import { SoGroupFilterPicker } from '@/components/jobs/SoGroupPicker';
import { publicJobTitle } from '@/lib/publicJobTitle';
import { createRecruitPosting, fetchRecruitPostings } from '@/lib/recruitPostingsApi';
import { jobPostingBody } from '@/lib/recruitPostingDraft';
import { ensureSoGroupLinks } from '@/lib/soGroupLinks';
import { releaseJobsToPublic } from '@/lib/jobPublicReleaseApi';
import { AUTOPOST_LINK_PLACEHOLDER, savedPostTextOf } from '@/lib/postText';
import { unitRequestNoteKey } from '@/lib/siamrajUnitRequestsApi';
import { usePostTextSaveOnLeave } from '@/hooks/usePostTextSave';
import { applyLinkPath, type RecruitPosting } from '@/lib/recruitPostings';
import {
  composeJobSnapshot,
  createJobPostingRequest,
  fetchJobPostingState,
  fetchSoOptions,
  type JobPostingRequest,
} from '@/lib/jobPostingRequestsApi';
import {
  SO_ACCOUNT_STATUS_LABEL,
  SO_POST_REASON,
  soAccountOnWorker,
  soPostConfirmWarnings,
  soWorkersFor,
  soAccountSelectable,
  soGroupLabel,
  soGroupsOfAccount,
  jobBuOf,
  type SoGroupLink,
  soAccountsByBu,
  soAccountsOrdered,
  soGroupUsable,
  soVerifyWarningText,
  soAccountChoice,
  soAccountStatusText,
  soAddWithinCap,
  soDefaultAccount,
  soRejectReason,
  soConfirmWaitReason,
  soDefaultWorker,
  soGroupCap,
  soNoAccountReadyText,
  soWorkerOfflineText,
  type SoGroupSection,
  soPostSnapshot,
  soPostBgOf,
  SO_POST_BACKGROUNDS,
  SO_POST_BG_DEFAULT,
  soStatusView,
  soWarningText,
  type SoOptions,
  type SoPostMode,
  type SoPostStyle,
  SO_POST_STYLE_OPTIONS,
  SO_POST_STYLE_PARTS,
  soPostModeOf,
  soPostStyleFromValue,
  soPostStyleOf,
} from '@/lib/soScraping';
import { fetchLatestPostImage, postImageIdFromUrl, postImagePath, postImageUrl, uploadPostImage } from '@/lib/postImagesApi';
import SoStartLine from '@/components/jobs/SoStartLine';
import PhoneBoxStatusLine from '@/components/jobs/PhoneBoxStatusLine';
import SoStuckPanel from '@/components/jobs/SoStuckPanel';
import OrderPostButton from '@/components/jobs/OrderPostButton';
import { ApplyPathLine, PostCardSync } from '@/components/jobs/PostCardSync';
import { phoneBoxReasonText } from '@/lib/phoneBoxPosts';
import { AUTOPOST_CAPTION_MAX, autopostMissing, buildAutopostCaption, buildShortPostText, captionLeaks, SHORT_POST_MAX } from '@/lib/autopostCaption';

/**
 * ═══ ป๊อป Autopost — กดจากปุ่มบนการ์ดกล่องงาน (เจ้าของ 20 ต.ค. 2569 Choice "บนการ์ดกล่องงาน") ═══
 * Journey ที่เจ้าของเคาะ: เปิดกล่องงาน → กด Autopost → ป๊อป: ตัวอย่างแคปชั่น (แก้ได้) → ลิงก์ → Account → กลุ่ม → Worker → ส่ง
 * - แคปชั่นร่างจากของที่ทีมกรอกในป๊อปประกาศ (`buildAutopostCaption`) · ค่าที่บันทึก = ฉบับที่เห็นตอนกดส่ง
 * - ขาดช่องบังคับ (ตำแหน่ง · สถานที่ · ฐานเงินเดือน · วันเวลาทำงาน · ลิงก์สมัคร) = กดส่งไม่ได้ และบอกว่าขาดอะไร
 * - กลุ่ม = เฉพาะของบัญชีที่เลือก · เตือนกลุ่มที่ใบนี้เพิ่งสั่งไปใน 3 วัน (กันบัญชีโดนแบน)
 * - 26 ต.ค. 2569 (เอกสาร options API ของ So Scraping): บัญชี/กลุ่ม/เครื่องมาจาก So Scraping ดึงใหม่ทุกครั้งที่เปิด
 *   เลือกเครื่องเองไม่ได้ (session อยู่เครื่องเดียว) — โชว์เครื่อง + งานค้างข้างบัญชีแทน
 *   ถูกพัก / เครื่องออฟไลน์ = เลือกไม่ได้ ขึ้นกล่องเตือน · ครบโควต้า = เตือนก่อนส่ง กดส่งต่อได้
 *   กล่องเตือนอยู่ในป๊อปเดิม (กติกาห้ามซ้อนป๊อป) · ข้อความใช้ `warning` ของ So Scraping
 * 🔴 Jarvis ไม่โพสต์ Facebook เอง — เขียนคำขอให้ So Scraping · ห้ามซ้อน Dialog (เปิดจาก JobBoardView ไม่ใช่ในการ์ด)
 */
const NUM = new Intl.NumberFormat('th-TH');

/**
 * กล่องลอยสั่ง Autopost (เจ้าของ 2 ธ.ค. 2569 Choice "สั่ง Autopost ได้" · ทำ 8 ธ.ค. 2569)
 * เฉพาะบัญชีที่ส่งผ่าน phone-box (So Scraping หยิบงานด้วยเลขใบขอ ซึ่งกล่องไม่มี) · ข้อความร่างจากประกาศของกล่อง · ลิงก์กลุ่มละอันจากประกาศล่าสุดของกล่อง
 */
export type AutopostBox = { kind: string; label: string; bu: string | null; postings: RecruitPosting[] };

/** ใบขอเทียมของกล่อง — ใช้แค่ id/ชื่อ ส่วนที่ผูกใบขอจริง (ร่างข้อความ ประกาศใบขอ ข้อความที่บันทึก) ข้ามเมื่อเป็นกล่อง */
export function boxPseudoJob(box: AutopostBox): JobRequest {
  return { id: `standalone:${box.kind}`, title: box.label, request_no: null, public_post_text: null } as unknown as JobRequest;
}

/** ข้อความร่างของกล่อง = ชื่อ + รายละเอียดของประกาศล่าสุด + ลิงก์สมัคร */
export function boxAutopostCaption(posting: RecruitPosting | null, label: string, link: string): string {
  const parts = [posting?.title?.trim() || label, posting?.detail?.trim() || '', `สมัครงาน ${link}`].filter(Boolean);
  return parts.join('\n\n');
}

export default function AutopostDialog({
  job,
  box = null,
  onClose,
  onSent,
}: {
  job: JobRequest | null;
  box?: AutopostBox | null;
  onClose: () => void;
  onSent?: (item: JobPostingRequest) => void;
}) {
  return (
    <Dialog open={job !== null || box !== null} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto xl:max-w-7xl">
        {box ? (
          <>
            <DialogHeader>
              <DialogTitle>Autopost / Scrap · กล่องลอย {box.label}</DialogTitle>
              <DialogDescription>{box.bu ?? 'ยังไม่ได้เลือก BU'}</DialogDescription>
            </DialogHeader>
            {/* กล่องลอยสั่ง Scrap ด้วยเลขกล่อง (เจ้าของ 8 ธ.ค. 2569 "ใช้เลขกล่องแทนเลขใบขอ" · ทำ 9 ธ.ค.) — ฟอร์มเดียวกับใบขอ */}
            <OrderPostButton key={`standalone:${box.kind}`} job={boxPseudoJob(box)} box={box} defaultKind="autopost" onSent={onSent} />
          </>
        ) : null}
        {!box && job ? (
          <>
            <DialogHeader>
              <DialogTitle>Autopost / Scrap / โพสต์เอง · {jobBoardCardTitle(job)}</DialogTitle>
              <DialogDescription>{publicJobTitle(job)}</DialogDescription>
            </DialogHeader>
            {/* ฟอร์มเดียวกับหน้าใบขอ/ป๊อปประกาศ (เจ้าของ 3 พ.ย. 2569 "ไม่ใช่แค่หน้านี้ หมายถึงหน้างานสรรหาด้วย") · ปุ่มบนการ์ดเปิดมาที่ Autopost */}
            <OrderPostButton key={job.id} job={job} defaultKind="autopost" onSent={onSent} />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * ฟอร์ม Autopost — ใช้ในป๊อปของตัวเอง หรือ `embedded` ฝังในป๊อปประกาศ (`OrderPostButton` · เจ้าของ 21 ต.ค. 2569
 * Choice "เพิ่มปุ่ม Autopost ในป๊อปนี้") · ฝังแล้วไม่ใช้ DialogHeader — ห้ามซ้อน Dialog
 */
export function AutopostBody({
  job,
  onSent,
  onClose,
  embedded = false,
  onCaptionSaved,
  onPostTextSaved,
  onOrderChanged,
  box = null,
}: {
  job: JobRequest;
  /**
   * ข้อความโพสต์ (`post_text`) บันทึกลงฐานแล้ว — หน้าแม่แปะทับใบขอที่ถืออยู่ (9 ธ.ค. 2569 เจ้าของ "แก้แคปชั่นแล้วกดเข้ามาใหม่กลับเป็นเหมือนเดิม")
   * ไม่แปะ = สลับ Autopost/โพสต์เอง หรือสลับแท็บแล้วฟอร์มเกิดใหม่จากใบขอเก่าในหน่วยความจำ ข้อความที่แก้หาย
   */
  onPostTextSaved?: (text: string | null) => void;
  /** กล่องลอย — ดู `AutopostBox` */
  box?: AutopostBox | null;
  onSent?: (item: JobPostingRequest) => void;
  onClose: () => void;
  embedded?: boolean;
  /** ยกเลิกใบที่ค้างแล้ว — หน้าแม่เปลี่ยนป้ายสถานะตาม (ฉบับ 9 · 4 พ.ย. 2569) */
  onOrderChanged?: (item: JobPostingRequest) => void;
  /** กด "แก้ในการ์ดผู้สมัครด้วย" แล้ว (null = การ์ดกลับไปใช้ข้อมูลใบขอ) — การ์ดตัวอย่างเปลี่ยนตาม (8 ธ.ค. 2569) */
  onCaptionSaved?: (text: string | null) => void;
}) {
  const looked = useRecruiterContact(job.recruiter_contact ? null : job.recruiter_name);
  const contact = job.recruiter_contact ?? looked;
  /** ธุรกิจของใบขอ — หมวดกลุ่มที่กางไว้ (เจ้าของ 2 พ.ย. 2569) */
  const jobBu = box ? box.bu : jobBuOf(job);
  /** ราชการ/เอกชนของใบขอ — ติ๊กกลุ่มให้เฉพาะประเภทเดียวกัน (4 พ.ย. 2569) · กล่องลอยไม่มี */
  const jobSector = box ? null : jobUnitSectorOf(job);

  const [postings, setPostings] = React.useState<RecruitPosting[] | null>(null);
  const actor = actorNameOf(useOptionalAuthUser());
  const [opts, setOpts] = React.useState<SoOptions | null>(null);
  const [state, setState] = React.useState<{ latest: JobPostingRequest[]; recentGroups: string[] } | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  /**
   * แบบโพสต์ (เจ้าของ 8 ธ.ค. 2569 "มันควรให้เลือกว่าเอาข้อความแบบเต็ม หรือ แบบไม่เกิน 130 ตัวอักษร" · "แบบ โพสต์เอง อะ")
   * หน้าตาเดียวกับป๊อปโพสต์เอง: ช่องแบบโพสต์ (`SO_POST_STYLE_OPTIONS` 5 แบบ · 8 ธ.ค. 2569 เพิ่ม ข้อความสั้นอย่างเดียว / รูป + คอมเมนต์)
   * + รูป (ไม่แนบรูป / แนบรูป) เมื่อแบบนั้นรูปไม่บังคับ · ส่งไป So Scraping เป็น post_mode (`mode`)
   */
  const [postStyle, setPostStyle] = React.useState<SoPostStyle>('full');
  const [attachImage, setAttachImage] = React.useState(false);
  /** พื้นหลังสีของโพสต์ข้อความสั้น (เจ้าของ 9 ธ.ค. 2569 เลือกในป๊อป) · 0 = ไม่มีพื้นหลัง */
  const [postBg, setPostBg] = React.useState(SO_POST_BG_DEFAULT);
  const parts = SO_POST_STYLE_PARTS[postStyle];
  const mode: SoPostMode = soPostModeOf(postStyle, attachImage);
  /** รูปแนบโพสต์ (17 พ.ย. 2569 "คนอยากโพสต์พร้อมรูป") — ใช้เมื่อเลือก ข้อความ + รูป / รูปอย่างเดียว */
  const [imageId, setImageId] = React.useState<string | null>(null);
  // รูปล่าสุดของใบขอ (ใส่จากป๊อปโพสต์เองหรือรอบก่อน · 17 พ.ย. 2569) — ยังไม่มีรูปในป๊อปนี้ค่อยหยิบมา
  React.useEffect(() => {
    let alive = true;
    void fetchLatestPostImage(job.id).then((id) => {
      if (alive && id) setImageId((cur) => cur ?? id);
    });
    return () => {
      alive = false;
    };
  }, [job.id]);
  const [imageBusy, setImageBusy] = React.useState(false);
  const [imageError, setImageError] = React.useState<string | null>(null);
  const imageInputRef = React.useRef<HTMLInputElement>(null);
  const withImage = parts.image === 'required' || attachImage;
  const [accountId, setAccountId] = React.useState('');
  const [picked, setPicked] = React.useState<string[]>([]);
  /** กล่องเตือนในป๊อป — block = บัญชีที่เลือกไม่ได้ · info = เครื่องหลักออฟไลน์ · confirm = ถามก่อนส่ง */
  const [warn, setWarn] = React.useState<{ kind: 'block' | 'info' | 'confirm'; lines: string[] } | null>(null);
  /** เครื่องที่จะโพสต์ — ค่าเริ่ม = เครื่องหลักของบัญชี (เอกสารรอบ 2: พนักงานเลือกเองได้) */
  const [workerName, setWorkerName] = React.useState('');
  // ข้อความที่เคยแก้แล้วบันทึกไว้กับใบขอ = เปิดมาใช้ข้อความนั้น · 8 ธ.ค. 2569 แยกจากการ์ดผู้สมัครแล้ว (`savedPostTextOf`)
  const savedCaption = box ? null : savedPostTextOf(job);
  const [caption, setCaption] = React.useState(savedCaption ?? '');
  const [captionEdited, setCaptionEdited] = React.useState(Boolean(savedCaption));
  /** บันทึกข้อความเฉพาะตอนคนพิมพ์/กดใช้ข้อความร่าง — เปิดดูเฉย ๆ ไม่เขียนฐาน (บทเรียน 27 ก.ย. ฟอร์มเซฟเองตอนเปิดดู) */
  const [captionDirty, setCaptionDirty] = React.useState<{ text: string | null } | null>(null);
  const [captionSave, setCaptionSave] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  // คีย์เดียวกับที่ API อ่านกลับ — ใบขอล่วงหน้าใช้ siamraj-pre:<เลข> (13 พ.ย. 2569 แคปชั่น Bitkub เด้งกลับเพราะเคยบันทึกด้วยเลขเปล่า)
  // กล่องลอยไม่มีที่บันทึกข้อความต่อใบ — แก้ข้อความได้ แต่ไม่บันทึก
  const noteKey = box ? null : unitRequestNoteKey(job);
  const flushCaption = usePostTextSaveOnLeave(noteKey, captionDirty, onPostTextSaved);
  React.useEffect(() => {
    if (!captionDirty) return;
    if (!noteKey) return;
    const pending = captionDirty;
    const t = window.setTimeout(() => {
      setCaptionSave('saving');
      // เก็บเป็นข้อความโพสต์ (`post_text`) ไม่ใช่การ์ดผู้สมัคร — การ์ดเปลี่ยนเมื่อกด "แก้ในการ์ดผู้สมัครด้วย" (8 ธ.ค. 2569)
      flushCaption(pending)
        .then(() => {
          setCaptionSave('saved');
          setCaptionDirty((cur) => (cur === pending ? null : cur));
        })
        .catch(() => setCaptionSave('error'));
    }, 900);
    return () => window.clearTimeout(t);
  }, [captionDirty, noteKey, flushCaption]);
  const [busy, setBusy] = React.useState<'send' | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState<JobPostingRequest | null>(null);
  /** ใบที่เพิ่งยกเลิกในป๊อปนี้ (ค้างอยู่ → ยกเลิกแล้วสั่งใหม่) */
  const [cancelledOrder, setCancelledOrder] = React.useState<JobPostingRequest | null>(null);
  /** แถวใบล่าสุดจากฐานหลังกด "ส่งอีกครั้ง" ในกล่องค้าง (13 พ.ย. 2569) — แทนใบล่าสุดของใบขอ ป้าย/กล่องค้างจะได้ตรงฐาน */
  const [refreshedOrder, setRefreshedOrder] = React.useState<JobPostingRequest | null>(null);
  /** ใบที่เติมฟอร์มให้แล้ว — เติมครั้งเดียว คนแก้ต่อได้ */
  const [prefilledFrom, setPrefilledFrom] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    Promise.all([box ? Promise.resolve(box.postings) : fetchRecruitPostings({ jobId: job.id }), fetchSoOptions(job.request_no), fetchJobPostingState(job.id)])
      .then(([p, oRaw, s]) => {
        if (!alive) return;
        // กล่องลอย = บัญชีที่ส่งผ่าน phone-box เท่านั้น
        const o = box ? { ...oRaw, accounts: oRaw.accounts.filter((a) => a.phoneBox) } : oRaw;
        setPostings(p);
        setOpts(o);
        setState(s);
        const open = p.find((x) => x.status === 'open');
        // บัญชีตั้งต้น = บัญชีแรกที่ So Scraping แนะนำ (สเปค 6.1 · 3 พ.ย. 2569) ธุรกิจของใบขอก่อน · ไม่มี = ช่องว่าง + บอกเวลาที่ใช้ได้
        const acc = soDefaultAccount(o.accounts, jobBu);
        if (acc) {
          setAccountId(acc.id);
          // เครื่องตั้งต้น = เครื่องที่ So Scraping แนะนำ (ออนไลน์ คิวเบาสุด · สเปค 6.3) · ไม่มี = เครื่องหลักของบัญชี
          setWorkerName(soDefaultWorker(soWorkersFor(o, 'autopost'), 'post')?.name ?? acc.worker ?? '');
          // ไม่ติ๊กกลุ่มให้ — คนสั่งเลือกเอง (เจ้าของ 4 พ.ย. 2569 "ไม่ติ๊กกลุ่มให้เลย" · เดิมติ๊กตามสเปค 6.2)
        }
      })
      .catch((e) => alive && setLoadError(e instanceof Error ? e.message : 'โหลดข้อมูลไม่ได้'));
    return () => {
      alive = false;
    };
  }, [job.id, job.request_no, jobBu]);

  const openPosting = postings?.find((p) => p.status === 'open') ?? null;
  /**
   * ใบที่ยังไม่ประกาศ (เจ้าของ 3 พ.ย. 2569 Choice "ใช่ กด Autopost ทีเดียวจบ") — ข้อความใช้ตัวแทนลิงก์ไปก่อน
   * กดส่ง = ประกาศ + สร้างประกาศ/ลิงก์ให้ แล้วแทนตัวแทนด้วยลิงก์จริง (เปิดป๊อปดูเฉย ๆ ไม่เขียนฐาน)
   */
  /**
   * ไม่มีช่องเลือกลิงก์แล้ว (เจ้าของ 3 พ.ย. 2569 "ทำไมยังต้องเลือก … ฉันก็เลือกกลุ่มแล้วหนิ") — ข้อความใช้ตัวแทนลิงก์เสมอ
   * กดส่ง = แต่ละกลุ่มได้ลิงก์ของกลุ่ม (`ensureGroupLinks`) · apply_link กลางของใบสั่ง = ลิงก์ของกลุ่มแรก
   */
  const captionLink = AUTOPOST_LINK_PLACEHOLDER;
  const account = opts?.accounts.find((a) => a.id === accountId) ?? null;
  const accountGroups = React.useMemo(
    // กลุ่มที่โพสต์ได้บ่อยใน 30 วันขึ้นก่อน (เอกสาร: ใช้ posted เป็นหลัก)
    () =>
      opts && account
        ? [...soGroupsOfAccount(opts, account)].sort(
            (a, b) => (b.stats30d?.posted ?? 0) - (a.stats30d?.posted ?? 0) || soGroupLabel(a).localeCompare(soGroupLabel(b), 'th'),
          )
        : [],
    [opts, account],
  );
  const postWorkers = opts ? soWorkersFor(opts, 'autopost') : [];
  const worker = postWorkers.find((w) => w.name === workerName) ?? null;
  const recent = new Set(state?.recentGroups ?? []);
  /** ติ๊กกลุ่มได้ไม่เกินโพสต์ที่บัญชีเหลือวันนี้ (สเปค 6.2) — เกินแล้ว worker หยุดเองที่เพดาน กลุ่มที่เหลือไม่ได้โพสต์ */
  const cap = soGroupCap(account);
  /**
   * ใบล่าสุดของใบขอนี้ (เจ้าของ 4 พ.ย. 2569 ฉบับ 9 "ใบที่ค้างหรือไม่สำเร็จ ต้องสั่งใหม่ได้")
   * ค้าง (pending) = บอกเหตุ + ส่งอีกครั้ง / ยกเลิกแล้วสั่งใหม่ · กำลังทำ = รอ · ไม่สำเร็จ = บอกเหตุ + ปุ่ม "สั่งใหม่"
   * สั่งใหม่ = เติมข้อความ กลุ่ม โหมด จากใบเดิม · บัญชีตั้งต้นไม่ใช่บัญชีเดิม (เหตุที่ไม่สำเร็จบ่อยสุด: Facebook จำกัดการโพสต์)
   */
  const lastOrder = cancelledOrder ?? refreshedOrder ?? state?.latest.find((r) => r.request_type === 'content') ?? null;
  const stuckOrder = lastOrder?.status === 'pending' ? lastOrder : null;
  const runningOrder = lastOrder?.status === 'in_progress' ? lastOrder : null;
  const rejectedOrder = lastOrder?.status === 'rejected' ? lastOrder : null;
  const retryFrom = rejectedOrder ?? (cancelledOrder?.status === 'cancelled' ? cancelledOrder : null);
  const openOrder = stuckOrder ?? runningOrder;

  // แคปชั่นร่างใหม่ตามลิงก์ที่เลือก จนกว่าคนจะแก้เอง · แก้แล้ว = แทนเฉพาะลิงก์สมัครในข้อความ (syncCaptionLink)
  const lineId = useBuLineId(jobBuOf(job));
  const boxPosting = box ? (postings?.find((p) => p.status === 'open') ?? null) : null;
  const draft = React.useMemo(
    () => (box ? boxAutopostCaption(boxPosting, box.label, captionLink) : buildAutopostCaption(job, { contact, link: captionLink, lineId })),
    [box, boxPosting, job, contact, captionLink, lineId],
  );
  /**
   * รูป + ข้อความสั้น (เจ้าของ 8 ธ.ค. 2569 Choice "เลือกตอนสั่ง") — ข้อความสั้นร่างเดียวกับโพสต์เอง (`buildShortPostText`) แก้ได้
   * ไม่บันทึกกับใบขอ (อยู่ในใบสั่งโพสต์) · กล่องลอยส่งได้แค่ phone-box ⇒ ไม่มีร่าง
   */
  const shortDraft = React.useMemo(() => (box ? '' : buildShortPostText(job, { contact, caption })), [box, job, contact, caption]);
  const [shortText, setShortText] = React.useState('');
  const [shortEdited, setShortEdited] = React.useState(false);
  React.useEffect(() => {
    if (!shortEdited) setShortText(shortDraft);
  }, [shortDraft, shortEdited]);
  const shortMode = parts.shortText;
  React.useEffect(() => {
    if (!captionEdited) setCaption(draft);
    // ข้อความที่เคยแก้แล้วบันทึกไว้มีลิงก์ของรอบก่อน (3 พ.ย. 2569 รูปจากหน้างาน: ขึ้น "ข้อความต้องมีลิงก์สมัครที่เลือก" กดส่งไม่ได้)
    // ⇒ ลิงก์สมัครทุกอันในข้อความ = ลิงก์ที่เลือกอยู่เสมอ (รวมตัวแทนลิงก์)
    else setCaption((c) => syncCaptionLink(c, captionLink));
  }, [draft, captionLink, captionEdited]);
  /**
   * ใบขอที่หน้าแม่ถืออยู่ได้ข้อความใหม่ (แก้ในโพสต์เองแล้วสลับมา · 9 ธ.ค. 2569 เจ้าของ "กดเข้ามาใหม่กลับเป็นเหมือนเดิม")
   * ฟอร์มนี้ยังไม่ได้พิมพ์ = ใช้ข้อความใหม่ (ลิงก์สมัคร = ลิงก์ที่เลือกอยู่) · กำลังพิมพ์ (`captionDirty`) = ไม่ทับ
   */
  React.useEffect(() => {
    if (captionDirty) return;
    if (savedCaption === null) {
      setCaptionEdited(false);
      return;
    }
    const next = syncCaptionLink(savedCaption, captionLink);
    setCaption((c) => (c.trim() === next.trim() ? c : next));
    setCaptionEdited(true);
  }, [savedCaption]); // eslint-disable-line react-hooks/exhaustive-deps

  // ลิงก์ไม่ต้องมีก่อนแล้ว — กดส่งสร้างให้ (ใบที่ข้อมูลขาดยังกดส่งไม่ได้ · เจ้าของ 3 พ.ย. 2569 Choice)
  const missing = box ? (openPosting ? [] : ['ประกาศของกล่อง — กด Gen link ของกล่องก่อน']) : autopostMissing(job, { hasLink: true });
  const leaks = captionLeaks(caption);
  const problems = [
    ...missing.map((m) => `ขาด${m}`),
    ...(account ? [] : ['เลือกบัญชี Facebook']),
    ...(account && !soAccountSelectable(account.status) ? [soWarningText(account.name, account.status, account.warning)] : []),
    ...(picked.length === 0 ? ['เลือกกลุ่มอย่างน้อย 1 กลุ่ม'] : []),
    ...(cap !== null && picked.length > cap ? [`เลือกกลุ่มได้ไม่เกิน ${NUM.format(cap)} กลุ่ม (โพสต์ที่บัญชีนี้เหลือวันนี้)`] : []),
    ...(withImage && !imageId ? ['แนบรูป'] : []),
    // ข้อความสั้นอย่างเดียวส่ง phone-box ได้ (ข้อความล้วน) · แบบที่ต้องคอมเมนต์ไม่ได้
    ...(parts.caption === 'comment' && (box || account?.phoneBox) ? ['phone-box ยังคอมเมนต์ใต้โพสต์ไม่ได้ — เลือกบัญชีที่ไม่ใช่ phone-box'] : []),
    // phone-box ยังรับรูปไม่ได้ (8 ธ.ค. 2569 เคยส่งไปแค่ข้อความ รูปหายเงียบ) — บอกตรง ๆ จนกว่าทีม phone-box รับ image_url
    ...(withImage && (box || account?.phoneBox) ? ['phone-box ยังแนบรูปไม่ได้ — เลือก "ไม่แนบรูป" หรือบัญชีที่ไม่ใช่ phone-box'] : []),
    ...(shortMode && !shortText.trim() ? ['ใส่ข้อความสั้น'] : []),
    ...(shortMode && shortText.trim().length > SHORT_POST_MAX ? [`ข้อความสั้นเกิน ${SHORT_POST_MAX} ตัว`] : []),
    ...(parts.caption && !caption.trim() ? ['ใส่ข้อความประกาศ'] : []),
    ...(parts.caption && !caption.includes(captionLink) ? [`ข้อความต้องมี ${AUTOPOST_LINK_PLACEHOLDER}`] : []),
    ...leaks.map((l) => `ข้อความมี${l} — ลบออกก่อน`),
    ...(shortMode ? captionLeaks(shortText).map((l) => `ข้อความสั้นมี${l} — ลบออกก่อน`) : []),
    ...(caption.length > AUTOPOST_CAPTION_MAX ? [`ข้อความยาวเกิน ${NUM.format(AUTOPOST_CAPTION_MAX)} ตัวอักษร`] : []),
  ];

  /**
   * ลิงก์ของแต่ละกลุ่มที่ติ๊ก (เจ้าของ 2 พ.ย. 2569 "อยากรู้ว่ากลุ่มไหนได้คนมาเยอะ" · Choice 1 ลิงก์ = 1 กลุ่ม)
   * ชื่อลิงก์ชุดเดียวกับ Gen link ("Facebook · Facebook Group · <ชื่อกลุ่ม>") — มีแล้วใช้ตัวเดิม ไม่มีค่อยสร้าง (สั่งซ้ำไม่งอกลิงก์)
   * 4 พ.ย. 2569 ลิงก์เดิมหาด้วยรหัสกลุ่ม (`soGroupLinkOf`) ไม่ใช่ชื่อ — กลุ่มชื่อซ้ำเคยได้ลิงก์เดียวกัน
   */
  const ensureGroupLinks = async (openPosting: RecruitPosting): Promise<SoGroupLink[]> => {
    if (!opts) throw new Error('โหลดข้อมูล So Scraping ไม่ได้');
    // ลิงก์ของ Autopost แยกจากลิงก์โพสต์เอง (`note` · 9 พ.ย. 2569) — ผู้สมัครบอกได้ว่ามาทางไหน
    const { links, made } = await ensureSoGroupLinks(openPosting, opts.groups.filter((x) => picked.includes(x.id)), opts.groups, 'autopost');
    if (made.length) setPostings((prev) => (prev ?? []).map((p) => (p.id === openPosting.id ? { ...p, links: [...p.links, ...made] } : p)));
    return links.map(({ group, link }) => ({ group_id: group.id, link_code: link.code, apply_link: `${window.location.origin}${applyLinkPath(link.code)}` }));
  };

  const pickAccount = (id: string) => {
    const a = opts?.accounts.find((x) => x.id === id);
    if (!opts || !a) return;
    // แดง (พัก · ครบโควต้า · เครื่องออฟไลน์ · ไม่ผูกเครื่อง · ไม่รู้จัก) = เลือกไม่ได้ — เตือนแล้วคงบัญชีเดิม (สเปค 9 พ.ย. 2569)
    if (!soAccountSelectable(a.status)) {
      setWarn({ kind: 'block', lines: [soWarningText(a.name, a.status, a.warning)] });
      return;
    }
    setWarn(null);
    setAccountId(id);
    setWorkerName(soDefaultWorker(soWorkersFor(opts, 'autopost'), 'post')?.name ?? a.worker ?? '');
    // สลับบัญชี = คงกลุ่มที่เลือกไว้ เท่าที่บัญชีนี้โพสต์ได้และไม่เกินโพสต์ที่เหลือ (ไม่ติ๊กเพิ่มให้)
    // 🔴 9 พ.ย. 2569: เฉพาะกลุ่มที่บัญชีนี้โพสต์ได้ตอนนี้ (`soGroupUsable`) — กลุ่มที่ซ่อนอยู่ (Facebook ไม่รับโพสต์ · เพิ่งลง) เคยค้างติ๊กไว้มองไม่เห็น กินเพดาน 1/1 ของบัญชีเหลือง
    const allowed = new Set(soGroupsOfAccount(opts, a).filter((g) => soGroupUsable(g, a)).map((g) => g.id));
    setPicked((prev) => soAddWithinCap([], prev.filter((id) => allowed.has(id)), soGroupCap(a)));
  };

  // สั่งใหม่: เติมข้อความ กลุ่ม โหมด จากใบเดิม · บัญชี = ตัวแรกที่ So Scraping แนะนำที่ไม่ใช่บัญชีเดิม (ไม่มี = ให้เลือกเอง)
  React.useEffect(() => {
    if (!opts || !retryFrom || prefilledFrom === retryFrom.id) return;
    setPrefilledFrom(retryFrom.id);
    const snap = (retryFrom.job_snapshot ?? {}) as Record<string, unknown>;
    // 🔴 9 พ.ย. 2569: ข้อความที่แก้แล้วบันทึกกับใบขอ (หรือเพิ่งพิมพ์) ชนะข้อความของใบเดิมเสมอ — เคยเปิดป๊อป OPL6910069 แล้วกลับไปข้อความใบ 4 พ.ย. ทั้งที่แก้ไว้ 5 พ.ย.
    if (!captionEdited && typeof snap.caption === 'string' && snap.caption.trim()) {
      setCaption(syncCaptionLink(snap.caption, AUTOPOST_LINK_PLACEHOLDER));
      setCaptionEdited(true);
    }
    const prevStyle = soPostStyleOf(snap.post_mode);
    setPostStyle(prevStyle);
    setAttachImage(snap.post_mode === 'caption_image' || (SO_POST_STYLE_PARTS[prevStyle].shortText && Boolean(snap.image_url)));
    if (SO_POST_STYLE_PARTS[prevStyle].shortText && typeof snap.short_text === 'string' && snap.short_text.trim()) {
      setShortText(snap.short_text.trim());
      setShortEdited(true);
      // ใบเดิมไม่มีช่องนี้ = ไม่มีพื้นหลัง (ใบก่อน 9 ธ.ค. 2569)
      setPostBg(snap.post_bg === undefined ? 0 : soPostBgOf(snap.post_bg));
    }
    // รูปของใบสั่งก่อน — เปิดป๊อปสั่งซ้ำแล้วรูปเดิมยังอยู่
    const prevImage = postImageIdFromUrl(snap.image_url);
    if (prevImage) setImageId(prevImage);
    const prevAccount = typeof snap.account_id === 'string' ? snap.account_id : null;
    const acc = soDefaultAccount(
      opts.accounts.filter((a) => a.id !== prevAccount),
      jobBu,
    );
    const groups = Array.isArray(snap.group_ids) ? snap.group_ids.filter((g): g is string => typeof g === 'string') : [];
    setWarn(null);
    setAccountId(acc?.id ?? '');
    if (acc) setWorkerName(soDefaultWorker(soWorkersFor(opts, 'autopost'), 'post')?.name ?? acc.worker ?? '');
    const allowed = acc ? new Set(soGroupsOfAccount(opts, acc).filter((g) => soGroupUsable(g, acc)).map((g) => g.id)) : null;
    setPicked(acc ? soAddWithinCap([], groups.filter((id) => allowed!.has(id)), soGroupCap(acc)) : groups);
  }, [opts, retryFrom, prefilledFrom, jobBu, captionEdited]);

  const send = async (confirmed = false) => {
    if (busy || problems.length > 0 || !account) return;
    // ส่งผ่าน phone-box = คำเตือนเรื่องเครื่อง/ล็อกอินของ RM009 ไม่เกี่ยว (18 พ.ย. 2569)
    const confirmLines = account?.phoneBox ? [] : soPostConfirmWarnings(account, worker, opts?.workers ?? []);
    if (!confirmed && confirmLines.length > 0) {
      setWarn({ kind: 'confirm', lines: confirmLines });
      return;
    }
    setWarn(null);
    setBusy('send');
    setError(null);
    try {
      // ใบที่ยังไม่ประกาศ = ประกาศ (ขึ้นหน้าสมัคร) + สร้างประกาศลิงก์กลาง ด้วยค่าตั้งต้นชุดเดียวกับป๊อป Gen link
      let posting = openPosting;
      if (!posting && box) throw new Error('กล่องนี้ยังไม่มีประกาศ — กด Gen link ของกล่องก่อน');
      if (!posting) {
        posting = await createRecruitPosting(jobPostingBody(job));
        await releaseJobsToPublic([job.id]);
        const created = posting;
        setPostings((prev) => [...(prev ?? []), created]);
      }
      const groupLinks = await ensureGroupLinks(posting);
      const first = groupLinks[0];
      if (!first) throw new Error('สร้างลิงก์สมัครไม่สำเร็จ');
      const applyLink = first.apply_link;
      const code = first.link_code;
      const finalCaption = caption.split(AUTOPOST_LINK_PLACEHOLDER).join(applyLink);
      const link = posting.links.find((l) => l.code === code);
      const item = await createJobPostingRequest({
        jobId: job.id,
        requestNo: box ? null : job.request_no,
        reason: SO_POST_REASON,
        requestType: 'content',
        jobSnapshot: {
          ...soPostSnapshot(
            box ? { position: box.label, location: posting.province ?? null, standalone_kind: box.kind } : { ...composeJobSnapshot(job), position: publicJobTitle(job) },
            { mode, caption: finalCaption, groupIds: picked, shortText, background: withImage ? null : postBg },
          ),
          account_id: account.id,
          account_name: account.name,
          // ไม่เปลี่ยนจากเครื่องหลัก = ไม่ส่ง ให้ So Scraping ใช้เครื่องหลักของบัญชี
          ...(!account.phoneBox && workerName && workerName !== account.worker ? { worker: workerName } : {}),
          apply_link: applyLink,
          link_code: code,
          channel_label: link?.channelLabel ?? null,
          // รูปแนบ (17 พ.ย. 2569) — ลิงก์เต็มให้บอท So Scraping ดาวน์โหลดตอนโพสต์
          ...(withImage && imageId ? { image_url: postImageUrl(imageId), image_id: imageId } : {}),
          // ลิงก์กลุ่มละอัน — So Scraping แทน apply_link ใน caption ด้วยลิงก์ของกลุ่มตอนโพสต์ (เจ้าของ 2 พ.ย. 2569 "รอทำพร้อมกันทีเดียว")
          group_links: groupLinks,
        },
      });
      setSent(item);
      onSent?.(item);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ส่งไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  /** ข้อความเต็ม — อยู่ในตัวโพสต์ (ข้อความเต็ม) หรือคอมเมนต์แรก (แบบ + คอมเมนต์) · แบบที่ไม่ใช้ = ไม่ขึ้น */
  const captionBlock = (
    <div className="space-y-1.5" data-testid="autopost-caption-block">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={`autopost-caption-${job.id}`} className="text-sm font-medium">
          {parts.caption === 'comment' ? 'คอมเมนต์แรก' : 'ข้อความประกาศ'}
        </Label>
        {captionEdited ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => {
              setCaptionEdited(false);
              setCaption(draft);
              setCaptionDirty({ text: null });
            }}
          >
            ใช้ข้อความที่ระบบร่าง
          </Button>
        ) : null}
      </div>
      <Textarea
        id={`autopost-caption-${job.id}`}
        value={caption}
        onChange={(e) => {
          setCaption(e.target.value);
          setCaptionEdited(true);
          setCaptionDirty({ text: e.target.value });
        }}
        rows={14}
        data-testid="autopost-caption"
      />
      <p className={cn('flex justify-between gap-2 text-xs tabular-nums', DASH.muted)}>
        <span className={captionSave === 'error' ? TONE.danger.value : undefined} data-testid="autopost-caption-save">
          {captionSave === 'saving' ? 'กำลังบันทึก…' : captionSave === 'saved' ? 'บันทึกแล้ว' : captionSave === 'error' ? 'บันทึกไม่สำเร็จ' : ''}
        </span>
        <span className={caption.length > AUTOPOST_CAPTION_MAX ? TONE.danger.value : undefined}>
          {NUM.format(caption.length)}/{NUM.format(AUTOPOST_CAPTION_MAX)}
        </span>
      </p>
      {/* แก้ข้อความไม่เปลี่ยนการ์ดผู้สมัครเอง — กดปุ่มนี้ถึงเปลี่ยน (เจ้าของ 8 ธ.ค. 2569) · กล่องลอยไม่มีการ์ดของใบ */}
      {box ? null : <PostCardSync job={job} postText={caption} testPrefix="autopost" onCaptionSaved={onCaptionSaved} />}
    </div>
  );

  const loading = !postings || !opts || !state;

  return (
    <div className="space-y-4" data-testid="autopost-dialog">
      {embedded ? null : (
        <DialogHeader>
          <DialogTitle>Autopost · {box ? `กล่องลอย ${box.label}` : jobBoardCardTitle(job)}</DialogTitle>
          <DialogDescription>{box ? 'ส่งผ่าน phone-box' : publicJobTitle(job)}</DialogDescription>
        </DialogHeader>
      )}

      {loadError ? <p className={cn('text-sm', TONE.danger.value)}>{loadError}</p> : null}
      {loading && !loadError ? <p className={cn('text-sm', DASH.muted)}>กำลังโหลด…</p> : null}

      {sent ? (
        <div className="space-y-3" data-testid="autopost-sent">
          {sent.phone_box ? (
            /* บัญชีที่ติ๊กไว้ส่งผ่าน phone-box (18 พ.ย. 2569) — ไม่ผ่าน So Scraping/RM009 */
            <div className="space-y-1 text-sm" data-testid="autopost-phone-box">
              <p className={sent.phone_box.sent > 0 ? 'text-foreground' : TONE.danger.value}>
                ส่ง phone-box ({sent.phone_box.account}) รับเข้าคิว {sent.phone_box.sent}/{sent.phone_box.total} กลุ่ม
              </p>
              {sent.phone_box.results
                .filter((r) => !r.ok)
                .map((r) => (
                  <p key={r.groupName} className={cn('text-xs', TONE.danger.value)}>
                    ไม่สำเร็จ {r.groupName}{r.message ? ` · ${phoneBoxReasonText(r.message)}` : ''}
                  </p>
                ))}
              <PhoneBoxStatusLine orderId={sent.id} />
            </div>
          ) : (
            <>
              <p className="text-sm text-foreground">
                ส่งให้ So Scraping แล้ว ·{' '}
                <Badge variant="outline" className={cn('font-medium', TONE[soStatusView(sent).tone].outline)}>
                  {soStatusView(sent).label}
                </Badge>
              </p>
              <SoStartLine requestId={sent.id} initial={sent.so_start} onItem={(item) => setSent((cur) => (cur ? { ...item, so_start: cur.so_start } : item))} />
            </>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            ปิด
          </Button>
        </div>
      ) : loading ? null : (
        <>
          {/* ใบล่าสุดที่ส่งผ่าน phone-box — เปิดป๊อปภายหลังก็เช็กได้ว่ามือถือโพสต์ขึ้นแล้วหรือยัง */}
          {lastOrder && (lastOrder.job_snapshot as { sent_via?: unknown } | null)?.sent_via === 'phone-box' ? (
            <div className={cn('space-y-1 rounded-xl border px-3 py-2 text-sm', TONE.info.soft)} data-testid="autopost-last-phone-box">
              <p className="text-foreground">ใบล่าสุดส่งผ่าน phone-box · {phoneBoxReasonText(lastOrder.notes)}</p>
              <PhoneBoxStatusLine orderId={lastOrder.id} />
            </div>
          ) : null}
          {stuckOrder ? (
            <SoStuckPanel
              order={stuckOrder}
              onCancelled={(item) => {
                setCancelledOrder(item);
                onOrderChanged?.(item);
              }}
              // ส่งอีกครั้งแล้วเริ่มแล้ว = ใช้แถวใหม่จากฐาน กล่องค้างหาย (13 พ.ย. 2569)
              onItem={(item) => {
                setRefreshedOrder(item);
                onOrderChanged?.(item);
              }}
            />
          ) : null}
          {runningOrder ? (
            <p className={cn('rounded-xl border px-3 py-2 text-sm', TONE.warn.soft)} data-testid="autopost-open-order">
              {/* ใบที่ส่งผ่าน phone-box ไม่ใช่งานของ So Scraping — รอแอดมินอนุมัติ/รอตรวจผลได้ถึง 24 ชม. (9 ธ.ค. 2569 เดิมขึ้น "So Scraping กำลังโพสต์" ผิดคน) */}
              {/* กดโพสต์แล้วแต่ยังหาโพสต์ไม่เจอ (11 ธ.ค. 2569) — เครื่องโพสต์เสร็จแล้ว อย่าขึ้นว่ากำลังโพสต์ */}
              {(runningOrder.job_snapshot as { sent_via?: unknown } | null)?.sent_via === 'phone-box'
                ? 'ส่งผ่าน phone-box แล้ว รอผลอยู่ — สั่งใหม่ได้เมื่อได้ผล'
                : soConfirmWaitReason(runningOrder)
                  ? `รอยืนยันโพสต์: ${soConfirmWaitReason(runningOrder)} — สั่งใหม่ได้เมื่อได้ผล`
                  : 'So Scraping กำลังโพสต์ใบนี้อยู่ — รอให้เสร็จก่อนถึงสั่งใหม่ได้'}
            </p>
          ) : null}
          {rejectedOrder ? (
            <p className={cn('rounded-xl border px-3 py-2 text-sm', TONE.danger.soft, TONE.danger.value)} data-testid="autopost-rejected">
              ไม่สำเร็จ{soRejectReason(rejectedOrder.notes) ? ` · ${soRejectReason(rejectedOrder.notes)}` : ''}
            </p>
          ) : null}
          {cancelledOrder ? (
            <p className={cn('text-sm', DASH.muted)} data-testid="autopost-cancelled">
              ยกเลิกใบเดิมแล้ว
            </p>
          ) : null}

          {openPosting ? null : (
            <p className={cn('text-sm', TONE.warn.value)} data-testid="autopost-auto-release">
              ใบนี้ยังไม่ได้ประกาศ — กดส่งแล้วระบบประกาศและสร้างลิงก์ให้
            </p>
          )}

          {/*
            ═══ 2 คอลัมน์ตามแบบร่าง (เจ้าของ 8 ธ.ค. 2569 "ทำป๊อปสั่งโพสต์ของจริงตามแบบร่างเลย") ═══
            ซ้าย = โพสต์ออกมาแบบนี้ (แบบโพสต์ → ข้อความ/รูป/คอมเมนต์ เท่าที่แบบนั้นใช้ → ลิงก์สมัครไปไหน) · ขวา = ลงที่ไหน (บัญชี → เครื่อง → กลุ่ม)
            9 ธ.ค. 2569 เจ้าของ "ฉันว่ามันเบียดๆกันเกินไปนะ" — แบ่ง 2 ฝั่งเฉพาะจอ xl (ป๊อปกว้างขึ้นเป็น max-w-7xl) · เล็กกว่านั้นเรียงบนลงล่าง
          */}
          <div className="grid gap-6 xl:grid-cols-2 xl:gap-8">
            <section className="min-w-0 space-y-3" data-testid="autopost-post">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-foreground">1 · โพสต์ออกมาแบบนี้</p>
                <div className="w-full sm:w-56">
                  <FieldSelect
                    ariaLabel="แบบโพสต์"
                    value={postStyle}
                    onChange={(v) => setPostStyle(soPostStyleFromValue(v))}
                    options={SO_POST_STYLE_OPTIONS}
                    testId="autopost-style"
                  />
                </div>
              </div>
                {shortMode ? (
                  <div className="space-y-1.5" data-testid="autopost-short">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor={`autopost-short-${job.id}`} className="text-sm font-medium">
                        ข้อความโพสต์
                      </Label>
                      {shortEdited ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            setShortEdited(false);
                            setShortText(shortDraft);
                          }}
                        >
                          ใช้ข้อความที่ระบบร่าง
                        </Button>
                      ) : null}
                    </div>
                    <Textarea
                      id={`autopost-short-${job.id}`}
                      value={shortText}
                      onChange={(e) => {
                        setShortText(e.target.value);
                        setShortEdited(true);
                      }}
                      rows={4}
                      data-testid="autopost-short-text"
                    />
                    <p className={cn('flex justify-end text-xs tabular-nums', DASH.muted)}>
                      <span className={shortText.trim().length > SHORT_POST_MAX ? TONE.danger.value : undefined}>
                        {NUM.format(shortText.trim().length)}/{SHORT_POST_MAX}
                      </span>
                    </p>
                  </div>
                ) : null}
              {parts.caption === 'post' ? captionBlock : null}
                {parts.image === 'required' ? null : (
                  <div className="space-y-1.5">
                    <Label className="text-sm font-medium">รูป</Label>
                    <RadioGroup
                      value={attachImage ? 'yes' : 'no'}
                      onValueChange={(v) => setAttachImage(v === 'yes')}
                      className="flex flex-wrap gap-x-4 gap-y-2"
                      data-testid="autopost-attach"
                    >
                      {(
                        [
                          ['no', 'ไม่แนบรูป'],
                          ['yes', 'แนบรูป'],
                        ] as const
                      ).map(([v, label]) => (
                        <div key={v} className="flex items-center gap-2">
                          <RadioGroupItem value={v} id={`autopost-attach-${job.id}-${v}`} />
                          <Label htmlFor={`autopost-attach-${job.id}-${v}`} className="text-sm font-normal">
                            {label}
                          </Label>
                        </div>
                      ))}
                    </RadioGroup>
                  </div>
                )}
                {shortMode && !withImage ? (
                  // พื้นหลังสีแบบหน้าสร้างโพสต์ Facebook (เจ้าของ 9 ธ.ค. 2569 "เลือกแล้วเห็นตัวอย่างแบบ Facebook")
                  // แนบรูปแล้ว Facebook ใส่พื้นหลังไม่ได้ จึงซ่อน
                  <div className="space-y-2" data-testid="autopost-bg">
                    <div className="flex items-baseline gap-2">
                      <Label className="text-sm font-medium">พื้นหลัง</Label>
                      <span className="text-sm text-muted-foreground">
                        {SO_POST_BACKGROUNDS.find((b) => b.value === postBg)?.label}
                      </span>
                    </div>
                    <ToggleGroup
                      type="single"
                      value={String(postBg)}
                      // กดซ้ำตัวเดิม Radix ส่งค่าว่าง — ถือว่าไม่เปลี่ยน
                      onValueChange={(v) => {
                        if (v) setPostBg(soPostBgOf(v));
                      }}
                      aria-label="พื้นหลังของโพสต์"
                      className="flex-wrap justify-start gap-2"
                    >
                      {SO_POST_BACKGROUNDS.map((b) => (
                        <ToggleGroupItem
                          key={b.value}
                          value={String(b.value)}
                          aria-label={b.label}
                          title={b.label}
                          className="size-10 min-w-0 rounded-lg p-1 data-[state=on]:bg-transparent data-[state=on]:ring-2 data-[state=on]:ring-ring"
                        >
                          {b.value ? (
                            <span className="size-8 rounded-lg" style={{ background: FB_POST_BG[b.value] }} />
                          ) : (
                            <span className="flex size-8 items-center justify-center rounded-lg border border-border bg-muted">
                              <Ban className="size-4 text-muted-foreground" />
                            </span>
                          )}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                    <div
                      data-testid="autopost-bg-preview"
                      className={cn(
                        'flex min-h-40 items-center justify-center rounded-xl p-6 text-center',
                        postBg ? cn('text-2xl', FB_POST_BG_TEXT) : 'border border-border bg-card text-base text-foreground',
                      )}
                      style={postBg ? { background: FB_POST_BG[postBg] } : undefined}
                    >
                      <p className="whitespace-pre-line break-words">{shortText.trim() || 'ข้อความโพสต์'}</p>
                    </div>
                  </div>
                ) : null}
                {withImage ? (
                  <div className="flex flex-wrap items-end gap-3" data-testid="autopost-image">
                    {imageId ? (
                      <img src={postImagePath(imageId)} alt="รูปที่จะโพสต์" className="max-h-48 w-auto max-w-full rounded-lg border border-border" />
                    ) : null}
                    {imageId ? (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setImageId(null)}>
                        <Trash2 aria-hidden /> ลบรูป
                      </Button>
                    ) : (
                      <Button type="button" variant="outline" size="sm" disabled={imageBusy} onClick={() => imageInputRef.current?.click()} data-testid="autopost-image-pick">
                        {imageBusy ? <LoaderCircle className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />}
                        {imageBusy ? 'กำลังใส่รูป…' : 'แนบรูป'}
                      </Button>
                    )}
                    {imageError ? <span className={cn('text-xs', TONE.danger.value)}>{imageError}</span> : null}
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      aria-hidden
                      tabIndex={-1}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setImageBusy(true);
                        setImageError(null);
                        uploadPostImage(file, job.id)
                          .then(setImageId)
                          .catch((err: unknown) => setImageError(err instanceof Error ? err.message : 'แนบรูปไม่สำเร็จ'))
                          .finally(() => setImageBusy(false));
                      }}
                    />
                  </div>
                ) : null}
              {parts.caption === 'comment' ? captionBlock : null}
              {box ? null : <ApplyPathLine job={job} linkWhere={parts.caption} testPrefix="autopost" />}
            </section>

            <section className="min-w-0 space-y-4" data-testid="autopost-where">
              <p className="text-sm font-medium text-foreground">2 · ลงที่ไหน</p>
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">บัญชี Facebook</p>
                {opts.accounts.length === 0 ? (
                  <p className={cn('text-sm', TONE.warn.value)}>ยังไม่มีบัญชี ให้เพิ่มที่ระบบ So Scraping</p>
                ) : (
                  <>
                    {/* So Scraping ข้อ 12 (9 พ.ย. 2569): can_order false = แสดง message ตามที่ส่งมา · ไม่ส่งมา = คำเดิม · บัญชีเหลืองยังเลือกได้ */}
                    {opts.postingAvailability?.canOrder === false && opts.postingAvailability.message ? (
                      <p className={cn('text-sm', TONE.danger.value)} data-testid="autopost-no-ready-account">
                        {opts.postingAvailability.message}
                      </p>
                    ) : !opts.postingAvailability && !opts.accounts.some((a) => a.recommended) ? (
                      <p className={cn('text-sm', TONE.danger.value)} data-testid="autopost-no-ready-account">
                        {soNoAccountReadyText(opts.accounts)}
                      </p>
                    ) : null}
                    <FieldSelect
                      value={accountId}
                      onChange={pickAccount}
                      placeholder="เลือกบัญชี"
                      ariaLabel="บัญชี Facebook"
                      testId="autopost-account"
                      // ทุกบัญชี 3 สี เขียว → เหลือง → แดง (สเปค So Scraping 9 พ.ย. 2569 แทน "ซ่อนที่ใช้ไม่ได้" ของ 4 พ.ย.) · แดงกดไม่ได้
                      options={soAccountsByBu(soAccountsOrdered(opts.accounts), jobBu).map(({ account: a, group }) => {
                        // คำสถานะ + สี (ห้ามใช้สีอย่างเดียว)
                        const c = soAccountChoice(a, opts.workers);
                        return { value: a.id, label: c.label, disabled: c.disabled, className: TONE[c.tone].value, group };
                      })}
                    />
                    {account ? (
                      <div className="space-y-0.5 text-xs" data-testid="autopost-account-status">
                        <p className={cn('font-medium', TONE[soAccountStatusText(account).tone].value)}>{soAccountStatusText(account).text}</p>
                        <p className="tabular-nums text-muted-foreground">
                          {account.phoneBox ? 'ส่งผ่าน phone-box (มือถือ)' : [
                            `วันนี้โพสต์ ${NUM.format(account.postedToday)}${account.dailyCap !== null ? `/${NUM.format(account.dailyCap)}` : ''}`,
                            account.worker ? `เครื่องหลัก ${account.worker} ${account.workerOnline ? 'ออนไลน์' : 'ออฟไลน์'}` : 'ยังไม่ผูกเครื่อง',
                            account.queue.running + account.queue.queued > 0
                              ? `งานของบัญชีนี้ ${NUM.format(account.queue.running + account.queue.queued)}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        {account.status === 'needs_verification' ? (
                          <p className={cn('rounded-lg border px-2 py-1.5', TONE.warn.soft, TONE.warn.value)} data-testid="autopost-verify-warning">
                            {soVerifyWarningText(account.worker)}
                          </p>
                        ) : account.warning ? (
                          <p className={TONE.warn.value}>{account.warning}</p>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">เครื่อง</p>
                {account?.phoneBox ? (
                  // 4 บัญชีที่ติ๊กไว้ = ล็อกเป็น phone-box เลือกเครื่องอื่นไม่ได้ (เจ้าของ 18 พ.ย. 2569 "ต้องล็อคว่าเป็น Phone box เลยจะได้ไม่งง")
                  <Select value="phone-box" disabled>
                    <SelectTrigger className="h-10 text-sm" aria-label="เครื่อง" data-testid="autopost-worker">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="phone-box">phone-box (มือถือ)</SelectItem>
                    </SelectContent>
                  </Select>
                ) : postWorkers.length === 0 ? (
                  <p className={cn('text-sm', TONE.warn.value)}>ยังไม่มีเครื่องที่รับงานโพสต์</p>
                ) : (
                  // สถานะเครื่องเป็นสี + คำเสมอ (So Scraping 28 ต.ค. 2569): ออนไลน์ = จุดเขียว · ออฟไลน์ = จุดเทา เลือกไม่ได้ · API เรียงออนไลน์ไว้บนให้แล้ว
                  <Select
                    value={workerName || undefined}
                    onValueChange={(v) => {
                      setWorkerName(v);
                      if (warn?.kind !== 'block') setWarn(null);
                    }}
                  >
                    <SelectTrigger className="h-10 text-sm" aria-label="เครื่อง" data-testid="autopost-worker">
                      <SelectValue placeholder="เลือกเครื่อง" />
                    </SelectTrigger>
                    <SelectContent>
                      {postWorkers.map((w) => {
                        const extra = [
                          `งานค้าง ${NUM.format(w.load)}`,
                          account && w.name === account.worker ? 'เครื่องหลัก' : null,
                          account && !soAccountOnWorker(account, w) ? 'ยังไม่เคยล็อกอินบัญชีนี้' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ');
                        const tone = w.online ? TONE.success : TONE.neutral;
                        return (
                          <SelectItem key={w.name} value={w.name} disabled={!w.online}>
                            {/* บรรทัดเดียวเสมอ — ชื่อเครื่อง/สถานะห้ามตัดบรรทัด ส่วนท้ายยาวไป = ตัดเป็น … (เจ้าของ 8 ธ.ค. 2569 ช่องสูงเกินเพราะตัด 2 บรรทัด) */}
                            <span className="flex min-w-0 items-center gap-2 whitespace-nowrap">
                              <span className={cn('h-2 w-2 shrink-0 rounded-full', tone.dot)} aria-hidden />
                              <span className="shrink-0 text-foreground">{w.name}</span>
                              <span className={cn('shrink-0 text-xs font-medium', tone.value)}>{w.online ? 'ออนไลน์' : soWorkerOfflineText(w)}</span>
                              <span className="min-w-0 truncate text-xs text-muted-foreground">{extra}</span>
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                )}
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-foreground">กลุ่ม Facebook</p>
                  {account && cap !== null ? (
                    <span className={cn('text-xs tabular-nums', picked.length > cap ? TONE.danger.value : DASH.muted)} data-testid="autopost-group-count">
                      เลือกแล้ว {NUM.format(picked.length)}/{NUM.format(cap)}
                    </span>
                  ) : null}
                </div>
                {account && cap === 0 ? (
                  <p className={cn('text-sm', TONE.warn.value)} data-testid="autopost-cap-zero">
                    บัญชีนี้ไม่เหลือโพสต์วันนี้ ติ๊กกลุ่มไม่ได้ — เลือกบัญชีอื่น
                  </p>
                ) : null}
                {!account ? null : accountGroups.length === 0 ? (
                  <p className={cn('text-sm', TONE.warn.value)}>บัญชีนี้ยังไม่มีกลุ่ม ให้เพิ่มที่ระบบ So Scraping</p>
                ) : (
                  <SoGroupFilterPicker
                    key={account.id}
                    idPrefix={`autopost-${job.id}`}
                    testPrefix="autopost"
                    groups={accountGroups}
                    allGroups={opts?.groups ?? []}
                    jobBu={jobBu}
                    jobSector={jobSector}
                    account={account}
                    picked={picked}
                    recent={recent}
                    cap={cap}
                    onToggle={(ids, on) => setPicked((prev) => (on ? soAddWithinCap(prev, ids, cap) : prev.filter((x) => !ids.includes(x))))}
                  />
                )}
              </div>
            </section>
          </div>

          {problems.length > 0 ? (
            <ul className={cn('space-y-0.5 text-xs', TONE.warn.value)} data-testid="autopost-problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          {error ? (
            <p role="alert" className={cn('text-sm', TONE.danger.value)}>
              {error}
            </p>
          ) : null}

          {warn ? (
            <div
              role="alert"
              aria-label="คำเตือนจาก So Scraping"
              className={cn('space-y-2 rounded-xl border px-3 py-2', warn.kind === 'block' ? TONE.danger.soft : TONE.warn.soft)}
              data-testid="autopost-warn"
            >
              {warn.lines.map((l) => (
                <p key={l} className="text-sm text-foreground">
                  {l}
                </p>
              ))}
              <div className="flex flex-wrap gap-2">
                {warn.kind === 'confirm' ? (
                  <Button type="button" size="sm" onClick={() => void send(true)} disabled={busy !== null} data-testid="autopost-warn-confirm">
                    ส่งต่อ
                  </Button>
                ) : null}
                <Button type="button" size="sm" variant="outline" onClick={() => setWarn(null)}>
                  {warn.kind === 'confirm' ? 'กลับไปแก้' : 'ตกลง'}
                </Button>
              </div>
            </div>
          ) : null}

          {/* แถบส่งติดล่างป๊อป (เจ้าของเคาะแบบร่าง 9 ธ.ค. 2569) — ไม่ต้องเลื่อนหาปุ่มส่ง · สรุปว่าจะลงกี่กลุ่ม บัญชีไหน พื้นหลังอะไร */}
          {/* -bottom-5 = ชิดขอบล่างป๊อป (ช่องเลื่อนมี pb-5) ไม่ให้ข้อความลอดใต้แถบ · ปุ่มสองตัวอยู่ก้อนเดียว จอแคบขึ้นบรรทัดใหม่พร้อมกัน */}
          <div className="sticky -bottom-5 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-background py-3" data-testid="autopost-send-bar">
            <div className="mr-auto min-w-0 space-y-0.5">
              <p className="text-sm text-foreground" data-testid="autopost-send-summary">
                {[
                  `ลง ${NUM.format(picked.length)} กลุ่ม`,
                  account ? `บัญชี ${account.name}` : null,
                  shortMode && !withImage ? (postBg ? `พื้นหลัง${SO_POST_BACKGROUNDS.find((b) => b.value === postBg)?.label ?? ''}` : 'ไม่มีพื้นหลัง') : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {/* สั่งในชื่อบัญชีที่ล็อกอิน (เจ้าของ 20 พ.ย. 2569 "จะรู้ได้ไงว่าใครสั่ง") */}
              <p className={cn('text-xs', DASH.sub)} data-testid="autopost-actor">
                จะบันทึกในชื่อ {actor}
              </p>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <Button type="button" variant="ghost" onClick={onClose} disabled={busy !== null}>
                ยกเลิก
              </Button>
              <Button
                type="button"
                onClick={() => void send()}
                disabled={busy !== null || problems.length > 0 || openOrder !== null}
                data-testid="autopost-send"
              >
                {busy === 'send' ? <LoaderCircle className="animate-spin" aria-hidden /> : <Send aria-hidden />}
                {busy === 'send' ? 'กำลังส่ง…' : retryFrom ? 'สั่งใหม่' : 'ส่ง Autopost'}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** บัญชีตั้งต้น = พร้อมโพสต์ก่อน แล้วมีงานค้าง แล้วครบโควต้า แล้วเครื่องหลักออฟไลน์ · ไม่มีที่เลือกได้ = ไม่เลือก */

/** แทนลิงก์สมัคร (…/apply/p/<รหัส>) และตัวแทนลิงก์ทุกอันในข้อความด้วยลิงก์ที่เลือก */
export function syncCaptionLink(caption: string, link: string): string {
  return caption
    .replace(/https?:\/\/[^\s]*\/apply\/p\/[A-Za-z0-9]+/g, link)
    .split(AUTOPOST_LINK_PLACEHOLDER)
    .join(link);
}
