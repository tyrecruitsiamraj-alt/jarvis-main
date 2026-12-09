import React from 'react';
import { Check, Copy, ExternalLink, Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useOptionalAuthUser } from '@/contexts/AuthContext';
import { actorNameOf } from '@/lib/actorName';
import { cn } from '@/lib/utils';
import { DASH, TONE } from '@/lib/designTokens';
import type { JobRequest } from '@/types';
import { useRecruiterContact } from '@/hooks/useRecruiterContact';
import { jobUnitSectorOf } from '@/lib/unitRequestDisplay';
import { fetchSoOptions } from '@/lib/jobPostingRequestsApi';
import { addPostingLink, createRecruitPosting, fetchRecruitPostings } from '@/lib/recruitPostingsApi';
import { jobPostingBody } from '@/lib/recruitPostingDraft';
import { releaseJobsToPublic } from '@/lib/jobPublicReleaseApi';
import { applyLinkPath, recruitChannelLabel, type RecruitChannelMatch, type RecruitPosting, type RecruitPostingLink } from '@/lib/recruitPostings';
import { AUTOPOST_LINK_PLACEHOLDER, savedPostTextOf } from '@/lib/postText';
import { AUTOPOST_CAPTION_MAX, buildAutopostCaption, buildShortPostText, SHORT_POST_MAX } from '@/lib/autopostCaption';
import { FieldSelect } from '@/components/shared/FieldSelect';
import { unitRequestNoteKey } from '@/lib/siamrajUnitRequestsApi';
import { usePostTextSaveOnLeave } from '@/hooks/usePostTextSave';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ensureSoGroupLinks } from '@/lib/soGroupLinks';
import {
  isFacebookGroupChannel,
  jobBuOf,
  SO_LINK_NOTE,
  SO_POST_STYLE_OPTIONS,
  SO_POST_STYLE_PARTS,
  soGroupLinkName,
  soPostStyleFromValue,
  type SoOptGroup,
  type SoPostStyle,
} from '@/lib/soScraping';
import SoGroupPicker from '@/components/jobs/SoGroupPicker';
import PostImageField from '@/components/jobs/PostImageField';
import { postImagePng } from '@/lib/postImagesApi';
import MultiChannelPicker from '@/components/shared/MultiChannelPicker';
import { syncCaptionLink } from '@/components/jobs/AutopostDialog';
import { ApplyPathLine, PostCardSync } from '@/components/jobs/PostCardSync';
import { copyText } from '@/lib/copyText';
import { useBuLineId } from '@/lib/buLineIdsApi';
import { markManualPosted } from '@/lib/jobPostActionsApi';
import { normalizePostUrl } from '@/lib/jobPostActions';
import { Input } from '@/components/ui/input';

/** แถวที่เตรียมแล้ว — ลิงก์ละแถว · กลุ่ม Facebook มี `group` (ปุ่มเปิดกลุ่ม) · ช่องทางอื่นไม่มี */
type Row = { key: string; name: string; group: SoOptGroup | null; link: RecruitPostingLink };

/**
 * 🔴 13 พ.ย. 2569 เจ้าของ "ทำเหมือนตอน gen link ไปเลย ถ้าเลือก facebook ก็ขึ้นช่องทางรองมาด้วย แล้วถ้าเลือก facebook Group
 * ก็ค่อยมีกลุ่มมาให้เลือก" — เลือกช่องทางหลัก → รอง (ตัวเดียวกับ Gen link · `MultiChannelPicker`) · มี Facebook Group = ค่อยเลือกกลุ่ม
 * ช่องทางอื่นได้ลิงก์ช่องละ 1 อัน (จด note = โพสต์เอง เหมือนลิงก์กลุ่ม)
 *
 * ═══ โพสต์เอง — คนโพสต์ลงกลุ่ม Facebook เอง ทีละกลุ่ม (เจ้าของ 9 พ.ย. 2569 "ฉันจะให้คนสามารถโพสต์เองได้" · "เสนอมาดีมาก") ═══
 * เลือกกลุ่ม → เตรียมโพสต์ → แถวละกลุ่ม: คัดลอกข้อความ (ใส่ลิงก์สมัครของกลุ่มนั้นให้แล้ว) · เปิดกลุ่ม
 * ลิงก์กลุ่มละลิงก์ จด `note` = โพสต์เอง (`ensureSoGroupLinks`) ⇒ ผู้สมัครบอกได้ว่ามาจากกลุ่มไหน และโพสต์เองหรือ Autopost
 * ข้อความ = ที่แก้บันทึกไว้กับใบขอ (ช่อง "ข้อความประกาศ" ของ Autopost) · ไม่เคยแก้ = ข้อความที่ระบบร่าง
 * รูป (17 พ.ย. 2569 · `PostImageField`): ใส่รูป/โหลดรูป ทั้งตอนเลือกและหลังเตรียมโพสต์ · รูปเดียวกับ Autopost ของใบนี้
 */
export default function ManualPostPanel({
  job,
  onChanged,
  onPostTextSaved,
}: {
  job: JobRequest;
  onChanged?: () => void;
  /** ข้อความโพสต์ลงฐานแล้ว — หน้าแม่แปะทับใบขอที่ถืออยู่ (`usePostTextSaveOnLeave` · 9 ธ.ค. 2569) */
  onPostTextSaved?: (text: string | null) => void;
}) {
  const looked = useRecruiterContact(job.recruiter_contact ? null : job.recruiter_name);
  const contact = job.recruiter_contact ?? looked;
  /**
   * ข้อความประกาศแก้ได้ (เจ้าของ 13 พ.ย. 2569 "ตอนเลือกโพสต์เองมันไม่มีให้แก้ caption") — ช่องเดียวกับ Autopost
   * (`post_text` ของใบขอ · 8 ธ.ค. 2569 แยกจากการ์ดผู้สมัคร) แก้ที่ไหนก็ใช้ทั้งสองทาง · แก้แล้วบันทึกเองหลังหยุดพิมพ์ · ไม่แก้ = ข้อความที่ระบบร่าง
   */
  const lineId = useBuLineId(jobBuOf(job));
  /** แนบรูปไหม — เลือกก่อน (ค่าเริ่ม ไม่แนบ · 17 พ.ย. 2569) · ถือไว้ที่นี่ ตอนเลือกกับหลังเตรียมโพสต์จึงตรงกัน */
  const [attachImage, setAttachImage] = React.useState(false);
  /**
   * แบบโพสต์ชุดเดียวกับป๊อป Autopost (`SO_POST_STYLE_OPTIONS` · 8 ธ.ค. 2569 เจ้าของ "โพสต์เองก็ไม่ต่างกับ Autopost")
   * `short` = ข้อความสั้นอยู่ในโพสต์ · `withComment` = ข้อความเต็มไปคอมเมนต์แรก · `imageFixed` = แบบที่ต้องมีรูป
   * `noPostText` = ตัวโพสต์ไม่มีข้อความ (รูปอย่างเดียว / รูป + คอมเมนต์) ไม่มีปุ่มคัดลอกข้อความโพสต์ · เปิดกลุ่ม = นับว่าโพสต์
   */
  const [postStyle, setPostStyle] = React.useState<SoPostStyle>('full');
  const parts = SO_POST_STYLE_PARTS[postStyle];
  const short = parts.shortText;
  const withComment = parts.caption === 'comment';
  const imageFixed = parts.image === 'required';
  const noPostText = imageFixed;
  const withImage = imageFixed || attachImage;
  /**
   * กดเปิดกลุ่ม = คัดลอกรูปไว้ให้ด้วย (เจ้าของ 8 ธ.ค. 2569 "พอกดก็พาไปหน้าโพสต์พร้อมกับวางรูปไว้รอ")
   * Facebook ไม่ให้เว็บอื่นใส่รูปในช่องโพสต์ ⇒ คัดลอกรูปลงคลิปบอร์ด คนกด Ctrl+V ในช่องโพสต์ (คอม · แอปมือถือส่วนใหญ่วางรูปไม่ได้)
   * เตรียม PNG ไว้ก่อน (คลิปบอร์ดรับรูปแบบ PNG) ตอนกดจะได้คัดลอกทันทีแล้วเปิดกลุ่มได้ ไม่ถูกเบราว์เซอร์กันป๊อปอัป
   */
  const [postImageId, setPostImageId] = React.useState<string | null>(null);
  const pngRef = React.useRef<Blob | null>(null);
  const [imageNote, setImageNote] = React.useState<string | null>(null);
  React.useEffect(() => {
    pngRef.current = null;
    if (!withImage || !postImageId) return;
    let alive = true;
    void postImagePng(postImageId)
      .then((b) => {
        if (alive) pngRef.current = b;
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [withImage, postImageId]);
  const draft = React.useMemo(() => buildAutopostCaption(job, { contact, link: AUTOPOST_LINK_PLACEHOLDER, lineId }), [job, contact, lineId]);
  // 8 ธ.ค. 2569 ข้อความโพสต์แยกจากการ์ดผู้สมัคร (`savedPostTextOf`) — กดปุ่ม "แก้ในการ์ดผู้สมัครด้วย" การ์ดถึงเปลี่ยน
  const saved = savedPostTextOf(job);
  const [caption, setCaption] = React.useState(saved ?? '');
  const [edited, setEdited] = React.useState(Boolean(saved));
  const [dirty, setDirty] = React.useState<{ text: string | null } | null>(null);
  const [captionSave, setCaptionSave] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  React.useEffect(() => {
    if (!edited) setCaption(draft);
  }, [draft, edited]);

  /**
   * ใบขอที่หน้าแม่ถืออยู่ได้ข้อความใหม่ (อีกฟอร์มบันทึกไว้ เช่น แก้ในAutopostแล้วสลับมา · 9 ธ.ค. 2569) — ฟอร์มนี้ยังไม่ได้พิมพ์ = ใช้ข้อความใหม่
   * กำลังพิมพ์อยู่ (`dirty`) = ไม่ทับของที่คนพิมพ์
   */
  React.useEffect(() => {
    if (dirty) return;
    const mine = edited ? caption.trim() || null : null;
    if (mine === saved) return;
    setCaption(saved ?? draft);
    setEdited(Boolean(saved));
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * แบบโพสต์ (เจ้าของ 8 ธ.ค. 2569 Choice "โพสต์เองแบบสั้น + คอมเมนต์") — ข้อความสั้น ≤130 ตัว (โพสต์พื้นหลังสี)
   * แล้วข้อความเต็ม + ลิงก์สมัครไปวางเป็นคอมเมนต์แรก · ข้อความสั้นแก้ได้ ไม่บันทึกกับใบขอ (ร่างใหม่ทุกครั้งที่เปิด)
   */
  // แบบโพสต์ (postStyle) ประกาศไว้ข้างบน ใต้ attachImage — effect รูปใช้ withImage
  const shortDraft = React.useMemo(() => buildShortPostText(job, { contact, caption }), [job, contact, caption]);
  const [shortText, setShortText] = React.useState('');
  const [shortEdited, setShortEdited] = React.useState(false);
  React.useEffect(() => {
    if (!shortEdited) setShortText(shortDraft);
  }, [shortDraft, shortEdited]);
  const shortBad = short && (!shortText.trim() || shortText.length > SHORT_POST_MAX);
  /** แบบที่ไม่ใช้ข้อความเต็ม (รูปอย่างเดียว / ข้อความสั้นอย่างเดียว) — ไม่ต้องตรวจลิงก์/ความยาว (กติกาเดียวกับป๊อป Autopost) */
  const captionBad = parts.caption !== null && (!caption.includes(AUTOPOST_LINK_PLACEHOLDER) || caption.length > AUTOPOST_CAPTION_MAX);
  // คีย์เดียวกับที่ API อ่านกลับ — ใบขอล่วงหน้าใช้ siamraj-pre:<เลข> (13 พ.ย. 2569 แคปชั่น Bitkub เด้งกลับเพราะเคยบันทึกด้วยเลขเปล่า)
  const noteKey = unitRequestNoteKey(job);
  const flushCaption = usePostTextSaveOnLeave(noteKey, dirty, onPostTextSaved);
  React.useEffect(() => {
    if (!dirty) return;
    if (!noteKey) return;
    const pending = dirty;
    const t = window.setTimeout(() => {
      setCaptionSave('saving');
      flushCaption(pending)
        .then(() => {
          setCaptionSave('saved');
          setDirty((cur) => (cur === pending ? null : cur));
        })
        .catch(() => setCaptionSave('error'));
    }, 900);
    return () => window.clearTimeout(t);
  }, [dirty, noteKey, flushCaption]);
  const [groups, setGroups] = React.useState<SoOptGroup[] | null>(null);
  const [postings, setPostings] = React.useState<RecruitPosting[] | null>(null);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [channels, setChannels] = React.useState<RecruitChannelMatch[]>([]);
  const fbGroupChannel = channels.some((c) => isFacebookGroupChannel(c.name));
  const otherChannels = channels.filter((c) => !isFacebookGroupChannel(c.name));
  /** ต้องมีช่องทาง · เลือก Facebook Group แล้วต้องเลือกกลุ่มด้วย (กติกาเดียวกับ Gen link 4 พ.ย. 2569) */
  const linkCount = otherChannels.length + (fbGroupChannel ? picked.length : 0);
  const missingGroup = fbGroupChannel && picked.length === 0;
  const [rows, setRows] = React.useState<Row[] | null>(null);
  const [copied, setCopied] = React.useState<ReadonlySet<string>>(new Set());
  /** แถวที่คัดลอกลิงก์สมัครเปล่า ๆ แล้ว (ส่งให้ผู้สมัครกรอกเอง · 19 พ.ย. 2569) */
  const [linkCopied, setLinkCopied] = React.useState<ReadonlySet<string>>(new Set());
  /** แถวที่คัดลอกคอมเมนต์แล้ว (แบบสั้น + คอมเมนต์) */
  const [commentCopied, setCommentCopied] = React.useState<ReadonlySet<string>>(new Set());
  /** ลิงก์โพสต์ที่วางกลับมา (เจ้าของ 13 พ.ย. 2569 Choice "ทำ ไม่บังคับ") — แถวละช่อง อยู่ตั้งแต่เตรียมโพสต์ (ไม่โผล่ทีหลังให้ของขยับ) */
  const [postUrls, setPostUrls] = React.useState<Record<string, string>>({});
  /** บัญชีที่ล็อกอิน — ลิงก์โพสต์บันทึกในชื่อนี้ (เจ้าของ 20 พ.ย. 2569 "บันทึกแล้วต้อง Stamp ทันทีเลย") */
  const actor = actorNameOf(useOptionalAuthUser());
  const [postUrlState, setPostUrlState] = React.useState<Record<string, { saved: string | null; error: string | null; busy: boolean }>>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    Promise.all([fetchSoOptions(job.request_no), fetchRecruitPostings({ jobId: job.id })])
      .then(([o, p]) => {
        if (!alive) return;
        setGroups(o.groups);
        setPostings(p);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setGroups([]);
        setError(e instanceof Error ? e.message : 'โหลดกลุ่ม Facebook ไม่ได้');
      });
    return () => {
      alive = false;
    };
  }, [job.id, job.request_no]);

  const prepare = async () => {
    if (busy || linkCount === 0 || missingGroup || (fbGroupChannel && !groups)) return;
    setBusy(true);
    setError(null);
    try {
      // ใบที่ยังไม่ประกาศ = ประกาศ + สร้างประกาศลิงก์กลาง (ชุดเดียวกับ Autopost)
      let posting = postings?.find((p) => p.status === 'open') ?? null;
      if (!posting) {
        posting = await createRecruitPosting(jobPostingBody(job));
        await releaseJobsToPublic([job.id]);
      }
      const made: RecruitPostingLink[] = [];
      const out: Row[] = [];
      // ช่องทางอื่น — ช่องละลิงก์ · มีลิงก์โพสต์เองของช่องนี้แล้วใช้ตัวเดิม (เตรียมซ้ำไม่งอกลิงก์)
      for (const c of otherChannels) {
        const label = recruitChannelLabel(c);
        let l = [...posting.links, ...made].find((x) => x.channelId === c.id && !x.fbGroupId && (x.note ?? '').trim() === SO_LINK_NOTE.manual) ?? null;
        if (!l) {
          l = await addPostingLink(posting.id, { channelId: c.id, channelLabel: label, note: SO_LINK_NOTE.manual });
          made.push(l);
        }
        out.push({ key: `c-${c.id}`, name: label, group: null, link: l });
      }
      if (fbGroupChannel && groups) {
        const g = await ensureSoGroupLinks({ ...posting, links: [...posting.links, ...made] }, groups.filter((x) => picked.includes(x.id)), groups, 'manual');
        made.push(...g.made);
        for (const r of g.links) out.push({ key: `g-${r.group.id}`, name: soGroupLinkName(r.group, groups), group: r.group, link: r.link });
      }
      // จำลิงก์ที่เพิ่งสร้าง — กด "เลือกใหม่" แล้วเตรียมซ้ำต้องได้ลิงก์เดิม ไม่สร้างซ้ำ
      const current = { ...posting, links: [...posting.links, ...made] };
      setPostings((prev) => [current, ...(prev ?? []).filter((p) => p.id !== current.id)]);
      setRows(out);
      setPostUrls({});
      setPostUrlState({});
      if (made.length > 0) onChanged?.();
      setCopied(new Set());
      setLinkCopied(new Set());
      setCommentCopied(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'เตรียมโพสต์ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const urlOf = (r: Row) => `${window.location.origin}${applyLinkPath(r.link.code)}`;
  const textOf = (r: Row) => syncCaptionLink(caption, urlOf(r));
  // ตัวก๊อปปี้กลางของระบบ — clipboard ถูกกัน (หน้าต่างฝัง/บางเบราว์เซอร์) ถอยไปวิธีเดิมเอง (ทดสอบผ่านหน้าจอ 9 พ.ย. 2569 เคยขึ้นคัดลอกไม่ได้)
  // `onlyLink` = คัดลอกลิงก์สมัครอย่างเดียว ส่งให้ผู้สมัครกรอกเข้ามา (เจ้าของ 19 พ.ย. 2569 "เพิ่มให้ copy link ได้หน่อยเพื่อให้ผู้สมัครกรอกเข้ามา")
  //   นับเป็นการโพสต์ของวันนี้เหมือนคัดลอกข้อความ — ลิงก์ถูกส่งออกไปแล้วเหมือนกัน
  //   แบบสั้น: `post` = ข้อความสั้น (นับเป็นการโพสต์) · `comment` = ข้อความเต็มที่มีลิงก์สมัคร (วางเป็นคอมเมนต์แรก)
  const copy = async (r: Row, what: 'post' | 'link' | 'comment' = 'post') => {
    try {
      await copyText(what === 'link' ? urlOf(r) : what === 'comment' || !short ? textOf(r) : shortText);
      setCopied((prev) => new Set(prev).add(r.key));
      if (what === 'link') setLinkCopied((prev) => new Set(prev).add(r.key));
      if (what === 'comment') setCommentCopied((prev) => new Set(prev).add(r.key));
      setError(null);
    } catch {
      setError('คัดลอกไม่ได้ — ลองกดอีกครั้ง');
      return;
    }
    // คัดลอก = วันนี้โพสต์กลุ่มนี้ (เจ้าของ 13 พ.ย. 2569 Choice "คัดลอกข้อความ") — นับในการ์ด 6 หน้าภาพรวม · จดไม่ได้ต้องบอก ไม่กลืนเงียบ
    markManualPosted(r.link.id).catch((e: unknown) => setError(`คัดลอกแล้ว แต่ระบบนับการโพสต์ไม่ได้ (${e instanceof Error ? e.message : 'ลองกดอีกครั้ง'})`));
  };

  const openGroup = async (url: string, r?: Row) => {
    // ตัวโพสต์ไม่มีข้อความ (รูปอย่างเดียว / รูป + คอมเมนต์) = กดเปิดกลุ่มคือการโพสต์ของแถวนี้ — นับเหมือนคัดลอกข้อความ
    if (noPostText && r) {
      setCopied((prev) => new Set(prev).add(r.key));
      markManualPosted(r.link.id).catch((e: unknown) => setError(`ระบบนับการโพสต์ไม่ได้ (${e instanceof Error ? e.message : 'ลองกดอีกครั้ง'})`));
    }
    if (withImage && postImageId) {
      try {
        const png = pngRef.current ?? (await postImagePng(postImageId));
        // บางเครื่องค้างที่การคัดลอก (ไม่ตอบ ไม่ล้ม · ทดสอบเว็บจริง 8 ธ.ค. 2569) ⇒ รอไม่เกิน 1.5 วิ แล้วเปิดกลุ่มต่อเสมอ
        await Promise.race([
          navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]),
          new Promise((_, reject) => window.setTimeout(() => reject(new Error('timeout')), 1500)),
        ]);
        setImageNote('คัดลอกรูปแล้ว กด Ctrl+V ในช่องโพสต์ของกลุ่ม');
      } catch {
        setImageNote('คัดลอกรูปไม่ได้ กด "โหลดรูป" แล้วแนบเอง');
      }
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  /** บันทึกลิงก์โพสต์ของแถว — ตอนออกจากช่อง/กด Enter · ค่าเดิม = ไม่ยิงซ้ำ · ผิดรูปแบบบอกใต้ช่อง */
  const savePostUrl = async (r: Row) => {
    const raw = (postUrls[r.key] ?? '').trim();
    const cur = postUrlState[r.key];
    if (cur?.busy || raw === (cur?.saved ?? '')) return;
    const v = normalizePostUrl(raw);
    if (v === 'invalid') {
      setPostUrlState((m) => ({ ...m, [r.key]: { saved: cur?.saved ?? null, error: 'ลิงก์ต้องขึ้นต้นด้วย https://', busy: false } }));
      return;
    }
    setPostUrlState((m) => ({ ...m, [r.key]: { saved: cur?.saved ?? null, error: null, busy: true } }));
    try {
      await markManualPosted(r.link.id, v);
      setPostUrlState((m) => ({ ...m, [r.key]: { saved: v, error: null, busy: false } }));
    } catch (e) {
      setPostUrlState((m) => ({ ...m, [r.key]: { saved: cur?.saved ?? null, error: e instanceof Error ? e.message : 'บันทึกไม่ได้', busy: false } }));
    }
  };

  if (rows) {
    return (
      <div className="space-y-2" data-testid="manual-post-rows">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-foreground">
            เตรียมโพสต์ {rows.length} ลิงก์ · <span className="tabular-nums">คัดลอกแล้ว {copied.size}/{rows.length}</span>
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setRows(null)}>
            เลือกใหม่
          </Button>
        </div>
        <PostImageField job={job} attach={withImage} fixed={imageFixed} onAttachChange={setAttachImage} onImageId={setPostImageId} />
        {withImage && imageNote ? <p className="text-sm text-muted-foreground" data-testid="manual-post-image-note">{imageNote}</p> : null}
        <ul className="divide-y divide-border rounded-xl border border-border">
          {rows.map((r) => {
            const done = copied.has(r.key);
            return (
              <li key={r.key} className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid="manual-post-row">
                <span className={cn('flex min-w-0 flex-1 items-center gap-1.5 text-sm', done ? DASH.sub : 'text-foreground')}>
                  {done ? <Check className={cn('h-4 w-4 shrink-0', TONE.success.value)} aria-hidden /> : null}
                  <span className="min-w-0 break-words">{r.name}</span>
                </span>
                {noPostText ? null : (
                  <Button type="button" size="sm" variant={done ? 'outline' : 'default'} onClick={() => void copy(r)} data-testid="manual-post-copy">
                    <Copy aria-hidden />
                    {done && !linkCopied.has(r.key) && !commentCopied.has(r.key) ? 'คัดลอกแล้ว' : short ? 'คัดลอกข้อความโพสต์' : 'คัดลอกข้อความ'}
                  </Button>
                )}
                {withComment ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => void copy(r, 'comment')} data-testid="manual-post-copy-comment">
                    <Copy aria-hidden />
                    {commentCopied.has(r.key) ? 'คัดลอกคอมเมนต์แล้ว' : 'คัดลอกคอมเมนต์'}
                  </Button>
                ) : null}
                <Button type="button" size="sm" variant="outline" onClick={() => void copy(r, 'link')} data-testid="manual-post-copy-link">
                  <Link2 aria-hidden />
                  {linkCopied.has(r.key) ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกลิงก์'}
                </Button>
                {!r.group ? null : r.group.url ? (
                  <Button type="button" size="sm" variant={noPostText && !done ? 'default' : 'outline'} onClick={() => void openGroup(r.group!.url!, r)} data-testid="manual-post-open">
                    <ExternalLink aria-hidden />
                    {withImage && postImageId ? 'เปิดกลุ่ม + คัดลอกรูป' : 'เปิดกลุ่ม'}
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="outline" disabled>
                    ไม่มีลิงก์กลุ่ม
                  </Button>
                )}
                <div className="flex w-full items-center gap-2">
                  <Input
                    value={postUrls[r.key] ?? ''}
                    placeholder="วางลิงก์โพสต์ (ถ้ามี)"
                    inputMode="url"
                    className="h-8 text-sm"
                    onChange={(e) => {
                      const v = e.target.value;
                      setPostUrls((m) => ({ ...m, [r.key]: v }));
                    }}
                    onBlur={() => void savePostUrl(r)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void savePostUrl(r);
                    }}
                    data-testid="manual-post-url"
                  />
                  <span className={cn('w-40 shrink-0 text-xs', postUrlState[r.key]?.error ? TONE.danger.value : postUrlState[r.key]?.saved ? TONE.success.value : DASH.sub)} data-testid="manual-post-url-state">
                    {postUrlState[r.key]?.busy
                      ? 'กำลังบันทึก…'
                      : postUrlState[r.key]?.error
                        ? postUrlState[r.key]?.error
                        : postUrlState[r.key]?.saved
                          ? `บันทึกในชื่อ ${actor}`
                          : `ยังไม่มีลิงก์โพสต์ · จะบันทึกในชื่อ ${actor}`}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        {error ? <p className={cn('text-sm', TONE.danger.value)}>{error}</p> : null}
      </div>
    );
  }

  /** ข้อความเต็ม — ในตัวโพสต์ (ข้อความเต็ม) หรือคอมเมนต์แรก · แบบที่ไม่ใช้ = ไม่ขึ้น */
  const captionBlock = (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={`manual-caption-${job.id}`} className="text-sm font-medium">
          {withComment ? 'คอมเมนต์แรก' : 'ข้อความประกาศ'}
        </Label>
        {edited ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              setEdited(false);
              setCaption(draft);
              setDirty({ text: null });
            }}
          >
            ใช้ข้อความที่ระบบร่าง
          </Button>
        ) : null}
      </div>
      <Textarea
        id={`manual-caption-${job.id}`}
        value={caption}
        onChange={(e) => {
          setCaption(e.target.value);
          setEdited(true);
          setDirty({ text: e.target.value });
        }}
        rows={withComment ? 8 : 12}
        data-testid="manual-post-caption"
      />
      <p className={cn('flex justify-between gap-2 text-xs tabular-nums', DASH.muted)}>
        <span className={captionSave === 'error' || (parts.caption && !caption.includes(AUTOPOST_LINK_PLACEHOLDER)) ? TONE.danger.value : undefined}>
          {parts.caption && !caption.includes(AUTOPOST_LINK_PLACEHOLDER)
            ? `ข้อความต้องมี ${AUTOPOST_LINK_PLACEHOLDER} ตรงที่จะใส่ลิงก์สมัคร`
            : captionSave === 'saving'
              ? 'กำลังบันทึก…'
              : captionSave === 'saved'
                ? 'บันทึกแล้ว'
                : captionSave === 'error'
                  ? 'บันทึกไม่สำเร็จ'
                  : ''}
        </span>
        <span className={caption.length > AUTOPOST_CAPTION_MAX ? TONE.danger.value : undefined}>
          {caption.length.toLocaleString('th-TH')}/{AUTOPOST_CAPTION_MAX.toLocaleString('th-TH')}
        </span>
      </p>
      {/* แก้ข้อความไม่เปลี่ยนการ์ดผู้สมัครเอง (เจ้าของ 8 ธ.ค. 2569) */}
      <PostCardSync job={job} postText={caption} testPrefix="manual-post" />
    </section>
  );

  return (
    <div className="space-y-3" data-testid="manual-post">
      {/* 2 คอลัมน์ตามแบบร่าง (เจ้าของ 8 ธ.ค. 2569) — ซ้าย โพสต์ออกมาแบบนี้ · ขวา ลงที่ไหน */}
      <div className="grid gap-6 xl:grid-cols-2 xl:gap-8">
        <div className="min-w-0 space-y-3" data-testid="manual-post-post">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-foreground">1 · โพสต์ออกมาแบบนี้</p>
            <div className="w-full sm:w-56">
              <FieldSelect
                ariaLabel="แบบโพสต์"
                value={postStyle}
                onChange={(v) => setPostStyle(soPostStyleFromValue(v))}
                options={SO_POST_STYLE_OPTIONS}
                testId="manual-post-style"
              />
            </div>
          </div>
          {short ? (
            <section className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor={`manual-short-${job.id}`} className="text-sm font-medium">
                  ข้อความโพสต์
                </Label>
                {shortEdited ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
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
                id={`manual-short-${job.id}`}
                value={shortText}
                onChange={(e) => {
                  setShortText(e.target.value);
                  setShortEdited(true);
                }}
                rows={4}
                data-testid="manual-post-short"
              />
              <p className={cn('flex justify-end text-xs tabular-nums', DASH.muted)}>
                <span className={shortText.length > SHORT_POST_MAX ? TONE.danger.value : undefined} data-testid="manual-post-short-count">
                  {shortText.length.toLocaleString('th-TH')}/{SHORT_POST_MAX}
                </span>
              </p>
            </section>
          ) : null}
          {parts.caption === 'post' ? captionBlock : null}
          <PostImageField job={job} attach={withImage} fixed={imageFixed} onAttachChange={setAttachImage} onImageId={setPostImageId} />
          {parts.caption === 'comment' ? captionBlock : null}
          <ApplyPathLine job={job} linkWhere={parts.caption} testPrefix="manual-post" />
        </div>
        <div className="min-w-0 space-y-3" data-testid="manual-post-where">
          <p className="text-sm font-medium text-foreground">2 · ลงที่ไหน</p>
          <MultiChannelPicker value={channels} onChange={setChannels} />
          {fbGroupChannel ? <SoGroupPicker groups={groups} jobBu={jobBuOf(job)} jobSector={jobUnitSectorOf(job)} value={picked} onChange={setPicked} sortByClicks /> : null}
        </div>
      </div>
      {error ? <p className={cn('text-sm', TONE.danger.value)}>{error}</p> : null}
      <Button
        type="button"
        disabled={busy || linkCount === 0 || missingGroup || shortBad || captionBad || (withImage && !postImageId)}
        onClick={() => void prepare()}
        data-testid="manual-post-prepare"
      >
        {busy ? 'กำลังเตรียม…' : missingGroup ? 'เลือกกลุ่ม Facebook' : withImage && !postImageId ? 'ใส่รูปก่อน' : `เตรียมโพสต์ ${linkCount} ลิงก์`}
      </Button>
    </div>
  );
}
