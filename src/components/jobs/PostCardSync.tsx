import React from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { DASH, TONE } from '@/lib/designTokens';
import type { JobRequest } from '@/types';
import { cardUsesPostText } from '@/lib/postText';
import { saveUnitFieldOverridesPatch, unitRequestNoteKey } from '@/lib/siamrajUnitRequestsApi';
import { fetchApplyViaLine, useBuLineId } from '@/lib/buLineIdsApi';
import { jobBuOf } from '@/lib/soScraping';

/**
 * ═══ ปุ่ม "แก้ในการ์ดผู้สมัครด้วย" ใต้ข้อความโพสต์ (เจ้าของ 8 ธ.ค. 2569 Choice) ═══
 * แก้ข้อความโพสต์ไม่ไปเปลี่ยนการ์ด "ผู้สมัครจะเห็นแบบนี้" เอง · กดปุ่มนี้ = การ์ด/หน้าสมัครใช้ข้อความนี้ (`post_caption`)
 * การ์ดใช้ข้อความที่แก้อยู่ = ปุ่ม "การ์ดกลับไปใช้ข้อมูลใบขอ" (ถอนได้จากหน้าจอ) · ใช้ข้อความนี้แล้ว = บอกด้วยคำ
 * กดเท่านั้นถึงเขียนฐาน — เปิดดูเฉย ๆ ไม่เขียน
 */
export function PostCardSync({
  job,
  postText,
  testPrefix,
  onCaptionSaved,
}: {
  job: JobRequest;
  postText: string;
  testPrefix: string;
  onCaptionSaved?: (text: string | null) => void;
}) {
  const noteKey = unitRequestNoteKey(job);
  const [cardText, setCardText] = React.useState<string | null>(job.public_post_text?.trim() || null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  if (!noteKey) return null;
  const same = cardUsesPostText(cardText, postText);
  const save = (text: string | null) => {
    setBusy(true);
    setError(null);
    saveUnitFieldOverridesPatch(noteKey, { post_caption: text })
      .then(() => {
        setCardText(text);
        onCaptionSaved?.(text);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ'))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid={`${testPrefix}-card-sync`}>
      {same ? (
        <span className={cn('text-xs', TONE.success.value)} data-testid={`${testPrefix}-card-same`}>
          การ์ดผู้สมัครใช้ข้อความนี้แล้ว
        </span>
      ) : (
        <Button type="button" size="sm" variant="outline" disabled={busy || !postText.trim()} onClick={() => save(postText)} data-testid={`${testPrefix}-card-apply`}>
          {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
          แก้ในการ์ดผู้สมัครด้วย
        </Button>
      )}
      {cardText ? (
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => save(null)} data-testid={`${testPrefix}-card-reset`}>
          การ์ดกลับไปใช้ข้อมูลใบขอ
        </Button>
      ) : null}
      {error ? <span className={cn('text-xs', TONE.danger.value)}>{error}</span> : null}
    </div>
  );
}

/** BU ที่ลิงก์สมัครพาไปแชต LINE · โหลดไม่ได้ = ไม่รู้ (null) ไม่เดาว่าเป็นฟอร์ม */
function useApplyViaLine(bu: string | null): boolean | null {
  const [map, setMap] = React.useState<Record<string, boolean> | null>(null);
  React.useEffect(() => {
    let alive = true;
    fetchApplyViaLine()
      .then((m) => alive && setMap(m))
      .catch(() => alive && setMap(null));
    return () => {
      alive = false;
    };
  }, []);
  if (!map) return null;
  return bu ? Boolean(map[bu]) : false;
}

/**
 * ═══ ลิงก์สมัครอยู่ตรงไหน · กดแล้วไปไหน (เจ้าของ 8 ธ.ค. 2569 "ฟอร์มสมัครแค่ lba แล้วหนิ ส่วน lm lbd เข้าไลน์") ═══
 * BU ที่เปิดสวิตช์ (ตั้งค่า › แอดไลน์ประจำ BU) = แชต LINE ของ BU · ที่เหลือ = ฟอร์มสมัคร · แบบที่ไม่มีลิงก์ = บอกตรง ๆ
 */
export function ApplyPathLine({ job, linkWhere, testPrefix }: { job: JobRequest; linkWhere: 'post' | 'comment' | null; testPrefix: string }) {
  const bu = jobBuOf(job);
  const viaLine = useApplyViaLine(bu);
  const lineId = useBuLineId(bu);
  const where = linkWhere === 'post' ? 'ลิงก์สมัครอยู่ในข้อความโพสต์' : linkWhere === 'comment' ? 'ลิงก์สมัครอยู่ในคอมเมนต์แรก' : 'ไม่มีลิงก์สมัคร';
  const goes =
    linkWhere === null
      ? 'คนสนใจต้องทักแชทหรือคอมเมนต์เอง'
      : viaLine === null
        ? ''
        : viaLine
          ? `กดแล้วไปแชท LINE${lineId ? ` ${lineId}` : ''}`
          : 'กดแล้วไปฟอร์มสมัคร';
  return (
    <p className={cn('text-xs', linkWhere === null ? TONE.warn.value : DASH.muted)} data-testid={`${testPrefix}-apply-path`}>
      {where}
      {goes ? ` · ${goes}` : ''}
    </p>
  );
}
