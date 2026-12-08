import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { Button } from '@/components/ui/button';
import { fetchPublicPostingByCode, type PublicPostingInfo } from '@/lib/recruitPostingsApi';
import PublicApplyDialog from '@/components/jobs/PublicApplyDialog';
import PublicPostingPreview from '@/components/jobs/PublicPostingPreview';
import PublicJobCardPreview from '@/components/jobs/PublicJobCardPreview';
import { enrichJobsWithUrgency } from '@/lib/jobUrgency';
import { boardCardPlace } from '@/lib/boardCardFacts';
import { trackPublicClick } from '@/lib/publicClickApi';

/**
 * หน้าเปิดจากลิงก์ที่เจ้าหน้าที่สร้าง — /apply/p/<code>
 *
 * แสดงรายละเอียดจาก "ประกาศ" (ไม่ใช่จากใบขอตรง ๆ) เพราะข้อความที่ผู้สมัครควรเห็น
 * ถูกเขียนไว้ตอนสร้างลิงก์ · ใบสมัครที่ส่งจะพก postingId/linkId ไปด้วย
 * ทำให้รู้ว่าคนนี้มาจากช่องทางไหน
 */
/** มือถือ/แท็บเล็ต = มีแอป LINE ให้เปิด · iPad รุ่นใหม่บอกตัวเป็น Mac แต่จอสัมผัส */
function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return true;
  const ua = navigator.userAgent || '';
  return /Android|iPhone|iPad|iPod|Mobile|Line\//i.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}

const PublicPostingApplyPage: React.FC = () => {
  const { code = '' } = useParams();
  const [info, setInfo] = useState<PublicPostingInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  /** โหลดล้ม (เน็ต/เซิร์ฟเวอร์) — คนละเรื่องกับลิงก์ใช้ไม่ได้ (QA 17 ต.ค. 2569: เดิมบอกผู้สมัครว่าลิงก์ใช้ไม่ได้แล้ว) */
  const [failed, setFailed] = useState(false);
  const [rev, setRev] = useState(0);
  const [applyOpen, setApplyOpen] = useState(false);
  /** ลิงก์ของ BU ที่เปิดให้ไปแชต LINE (4 ธ.ค. 2569 "แค่เปลี่ยนจากไปหน้ากรอก เป็นไปหน้า แอดไลน์") — นับคลิกแล้วที่ server */
  const [lineUrl, setLineUrl] = useState<string | null>(null);
  /**
   * คอมพิวเตอร์ไม่มีแอป LINE — เด้งไป line.me แล้วไปตกหน้าแรกของ LINE สมัครต่อไม่ได้ (เจ้าของ 7 ธ.ค. 2569)
   * ⇒ คอม: QR ให้สแกนด้วยมือถือ + ปุ่มกรอกบนเว็บแทน · มือถือเด้งเข้า LINE เหมือนเดิม
   * BU ที่ตั้ง LIFF (8 ธ.ค. 2569) = ปุ่ม "สมัครทาง LINE" ไป LIFF แทน QR (LIFF ล็อกอิน LINE ในเว็บได้)
   */
  const [desktopLineUrl, setDesktopLineUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    setFailed(false);
    void fetchPublicPostingByCode(code)
      .then((data) => {
        if (cancelled) return;
        if (!data) setNotFound(true);
        else if (data.lineOaUrl && data.status !== 'closed' && isMobileDevice()) {
          setLineUrl(data.lineOaUrl);
          window.location.replace(data.lineOaUrl);
        } else if (data.lineOaUrl && data.status !== 'closed') {
          setInfo(data);
          setDesktopLineUrl(data.lineOaUrl);
        } else {
          setInfo(data);
          /**
           * กดลิงก์ = ขึ้นฟอร์มทันที ข้ามหน้ารายละเอียด (เจ้าของ 16 พ.ย. 2569 — ลิงก์โพสต์คลิก 222 กรอก 0 ·
           * Jame "รายละเอียดเค้าเห็นจากโพสต์อยู่แล้ว คลิกมาแล้วควรให้เค้ากรอกไปเลย") · งาน/ช่องทางล็อกตามลิงก์ ไม่ให้เลือก
           * ปิดฟอร์ม = เห็นรายละเอียด + ปุ่ม "สมัครงาน" เดิม (ทางกลับ) · ปิดรับแล้ว = ไม่เด้ง
           * ไม่นับ "กดสมัคร" ตอนเด้งเอง (นับเฉพาะคนกดปุ่มเอง)
           */
          if (data.status !== 'closed') setApplyOpen(true);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [code, rev]);

  if (lineUrl) {
    return (
      <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-6 text-center" data-testid="apply-line-redirect">
        <p className="text-base font-medium text-foreground">กำลังเปิด LINE…</p>
        <Button asChild>
          <a href={lineUrl}>เปิด LINE</a>
        </Button>
      </div>
    );
  }

  if (desktopLineUrl && info) {
    return (
      <div className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 px-6 text-center" data-testid="apply-line-desktop">
        <p className="text-lg font-medium text-foreground">สมัครงานทาง LINE</p>
        <p className="text-sm text-muted-foreground">{info.title}</p>
        {desktopLineUrl.startsWith('https://liff.line.me/') ? (
          /* LIFF ใช้บนคอมได้ (8 ธ.ค. 2569 เจ้าของ Choice "คอมพาไป LIFF ตรง แทน QR") — ล็อกอิน LINE ในเว็บแล้วบอทส่งงานเข้าแชท */
          <Button asChild size="lg" data-testid="apply-line-desktop-liff">
            <a href={desktopLineUrl}>สมัครทาง LINE</a>
          </Button>
        ) : (
          <>
            <div className="rounded-2xl border border-border bg-white p-3">
              <QRCodeCanvas value={desktopLineUrl} size={480} level="M" marginSize={1} style={{ width: 208, height: 208 }} aria-label="QR เปิด LINE" />
            </div>
            <p className="text-sm text-foreground">สแกนด้วยกล้องมือถือ แล้วกดส่งข้อความในแชต</p>
          </>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setDesktopLineUrl(null);
            setApplyOpen(true);
          }}
          data-testid="apply-line-desktop-web"
        >
          กรอกใบสมัครบนเว็บแทน
        </Button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-6 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-sky-500" aria-hidden />
        <p className="text-sm text-muted-foreground">กำลังเปิดลิงก์…</p>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-base font-medium text-foreground">เปิดประกาศไม่สำเร็จ</p>
        <p className="text-sm text-muted-foreground">เน็ตอาจหลุดหรือระบบช้า ลองอีกครั้งได้เลย</p>
        <Button type="button" variant="outline" onClick={() => setRev((n) => n + 1)}>
          ลองอีกครั้ง
        </Button>
      </div>
    );
  }

  if (notFound || !info) {
    return (
      <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-2 px-6 text-center">
        <p className="text-base font-medium text-foreground">ลิงก์นี้ใช้ไม่ได้แล้ว</p>
        <p className="text-sm text-muted-foreground">
          ลิงก์อาจถูกยกเลิก หรือพิมพ์มาไม่ครบ — ติดต่อเจ้าหน้าที่ที่ส่งลิงก์ให้คุณได้เลย
        </p>
      </div>
    );
  }

  const closed = info.status === 'closed';
  /**
   * มีใบงาน = การ์ดแบบหน้า /apply (เจ้าของ 6 ต.ค. 2569 "มันต้องเห็นแบบหน้า apply สิ่") — ข้อมูลชุดเดียวกับหน้ารวม
   * ไม่มี (ประกาศลอย/ใบไม่ผ่านด่าน/ปิดรับแล้ว) = การ์ดประกาศเดิม
   */
  const job = !closed && info.job ? enrichJobsWithUrgency([info.job])[0] ?? null : null;
  /** กดสมัคร = นับ "กดสมัคร" ของลิงก์นี้ (รหัสลิงก์มาจาก URL เอง) — การ์ดกลุ่ม Facebook แยกคนกดแล้วไม่ส่ง (10 พ.ย. 2569) */
  const openApply = () => {
    trackPublicClick('open_apply', { jobRef: info.jobId ?? null, postingId: info.postingId });
    setApplyOpen(true);
  };

  return (
    // หน้าที่คนนอกเห็น = หน้าตาแบรนด์ที่หรูสุดในระบบ (mockup rev.3 ข้อ 10)
    <div className={job ? 'mx-auto w-full max-w-xl px-4 py-8 sm:py-12' : 'mx-auto w-full max-w-md px-4 py-10 sm:py-14'}>
      {job ? (
        <PublicJobCardPreview
          job={job}
          onApply={openApply}
          // ใบขอไม่มีที่อยู่ = ใช้สถานที่ที่เจ้าหน้าที่พิมพ์ตอน Gen link (ห้ามขึ้น "ยังไม่ระบุสถานที่" ทั้งที่พิมพ์ไว้แล้ว)
          placeText={boardCardPlace(job) === 'ยังไม่ระบุสถานที่' ? info.locationText : null}
          /* 🔴 ไม่แสดงรายละเอียดที่พิมพ์ตอน Gen link ต่อท้าย (6 ต.ค. 2569 — เจ้าของ "เห็นภาพเดียวกันยัง"):
             หน้า /apply ไม่มีกล่องนี้ · ข้อความเดิมมีอิโมจิ + เบอร์เจ้าหน้าที่ + รายได้ที่ขัดกับการ์ด ("15,000-17,000++" กับ 22,969) */
          className="p-5 sm:p-6"
        />
      ) : (
      <PublicPostingPreview
        data={info}
        footer={
          closed ? (
            <p className="mt-6 rounded-xl bg-secondary px-4 py-3 text-sm text-muted-foreground">
              ตำแหน่งนี้ปิดรับสมัครแล้ว ขอบคุณที่สนใจครับ
            </p>
          ) : (
            <>
              <button
                type="button"
                onClick={openApply}
                className="mt-6 w-full rounded-full bg-night py-3 text-sm font-medium text-white transition-colors hover:bg-night-hover dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                สมัครงาน
              </button>
              <p className="mt-2.5 text-center text-xs text-muted-foreground">
                ทีมสรรหาติดต่อกลับภายใน 2 วันทำการ
              </p>
            </>
          )
        }
      />
      )}

      <PublicApplyDialog
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        job={job}
        posting={{
          postingId: info.postingId,
          linkId: info.linkId,
          jobId: info.jobId,
          title: info.title,
          // ช่องทางของลิงก์ — ฟอร์มล็อกช่อง "เห็นประกาศจากช่องทางไหน" ตามนี้ (6 ต.ค. 2569)
          channelLabel: info.channelLabel,
          attachDocuments: info.attachDocuments === true,
          applyFields: Array.isArray(info.applyFields) ? info.applyFields : [],
          // คำถามของกล่อง แบบ Google Form (203 · 30 พ.ย. 2569)
          boxQuestions: Array.isArray(info.boxQuestions) ? info.boxQuestions : [],
        }}
      />
    </div>
  );
};

export default PublicPostingApplyPage;
