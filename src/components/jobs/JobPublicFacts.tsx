import React from 'react';
import { Banknote, Car, Clock, Flag, Gift, ListChecks, MapPin, Phone, UserRound, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { requestPathOfJobId } from '@/lib/jobNavigation';
import { publicPostText } from '@/lib/postText';
import { DASH, TONE } from '@/lib/designTokens';
import type { JobRequest } from '@/types';
import { boardCardAge, boardCardGender, boardCardPlace } from '@/lib/boardCardFacts';
import { isOtBenefit, publicBenefitList, publicFieldVisible } from '@/lib/publicFieldVisibility';
import { averageBelowBase, incomeLinesShown, incomeShownOf } from '@/lib/incomeShown';
import { benefitDisplayLabels, isRetiredBenefit } from '@/lib/extraBenefits';
import { payCycleCardText, payCyclesOf } from '@/lib/payCycle';
import { benefitWithAmount, jobAverageIncome, jobIncomeLine, jobMonthlyBase, teamBenefitAmounts } from '@/lib/jobPublicFacts';
import { publicWorkSchedule } from '@/lib/publicJobPrivacy';

const NUM = new Intl.NumberFormat('th-TH');

/**
 * ═══ ข้อมูลงานบนการ์ด — ตัวเดียวของการ์ดโพสต์ประกาศ · การ์ดหน้า /apply · ตัวอย่างขั้น 4 ═══
 *
 * เจ้าของ 5 ต.ค. 2569: *"หน้า Apply ติ๊กอะไรแล้วเห็นอะไร หน้า โพสต์ประกาศ ก็เห็นเหมือนกันสิ่
 * ไม่งั้นจะเช็คยังไงหล่ะว่าถูกต้องหรือเปล่า"* ⇒ ทุกช่องผ่าน `publicFieldVisible` ทั้งสองฝั่ง
 *
 * ลำดับตามที่เจ้าของเรียง: สถานที่ (จังหวัด · อำเภอ) · วันเวลาทำงาน · ฐานเงินเดือน · รายได้เฉลี่ย ·
 * สวัสดิการ (มียอดก็บอกยอด) · เพศ · อายุ — หัวการ์ด (หน่วยงาน · ตำแหน่ง · ผ่านมากี่วัน) อยู่ที่การ์ดแต่ละตัว
 *
 * `staff` = เปิดสีเตือนของช่องที่ยังไม่ครบ (ไม่ตั้งรายได้ / ไม่ระบุเพศ) — **เนื้อหาเหมือนกันทุกบรรทัด**
 */
export default function JobPublicFacts({
  job,
  staff = false,
  className,
  placeText,
  contact,
}: {
  job: JobRequest;
  staff?: boolean;
  className?: string;
  /** สถานที่ที่เจ้าหน้าที่พิมพ์ตอน Gen link — หน้าลิงก์ส่งมาเมื่อใบขอไม่มีที่อยู่ (6 ต.ค. 2569) */
  placeText?: string | null;
  /**
   * เจ้าหน้าที่สรรหา + เบอร์ (เจ้าของ 20 ต.ค. 2569 "โชว์เบอร์โทรเจ้าหน้าที่สรรหาด้วย")
   * หน้า /apply ได้จาก API (`recruiter_contact`) · ตัวอย่างในป๊อปประกาศส่งเข้ามาเอง · ไม่มี = ไม่มีบรรทัด
   */
  contact?: { name: string; phone: string } | null;
}) {
  const recruiter = contact ?? job.recruiter_contact ?? null;
  const incomeShown = publicFieldVisible(job, 'income');
  // ฐาน · รายได้รวม แยกช่อง (เจ้าของ 7 ต.ค. 2569 "รายได้รวมยังไม่มีบนกล่องเลย มีแค่ฐานเอง")
  const income = incomeShown ? jobIncomeLine(job) : null;
  const pay = incomeShown ? payCycleCardText(payCyclesOf(job)) : '';
  const averageAll = publicFieldVisible(job, 'average_income') ? jobAverageIncome(job) : null;
  // รายได้รวม หรือ เฉลี่ย — เลือกทีละใบขอ (14 ต.ค. 2569 · `incomeShown.ts`) · ฐานเงินเดือนขึ้นเสมอ
  const pick = incomeLinesShown(incomeShownOf(job.field_overrides), {
    total: Boolean(income?.total),
    average: averageAll !== null,
    // เลือกเฉลี่ยแต่ต่ำกว่าฐาน = ขึ้นแค่ฐาน (27 พ.ย. 2569 · ตัวเดียวกับบท AI)
    averageBelowBase: averageBelowBase(averageAll, jobMonthlyBase(job)),
  });
  const average = pick.average ? averageAll : null;
  const totalText = pick.total ? (income?.total ?? null) : null;
  /**
   * สวัสดิการ — 🔴 ไม่มีโอที + ไม่มีรายการที่ถอดแล้ว (เจ้าของ 5 ต.ค. 2569: *"โอที ~75 บาท/ชม. เอาออก"* ·
   * รถรับส่ง · ปรับเงินเดือนประจำปี · โบนัสประจำปี · อาหารกลางวัน · ที่พัก/หอพัก *"เอาออก"*)
   */
  const benefits = publicBenefitList(job, benefitDisplayLabels(job.extra_benefits))
    .filter((b) => !isOtBenefit(b) && !isRetiredBenefit(b))
    .map((b) => benefitWithAmount(b, teamBenefitAmounts(job)));
  const gender = boardCardGender(job);
  const requirements = job.requirements ?? [];
  const details = job.job_details ?? [];
  // ตัวอย่าง "ผู้สมัครจะเห็นแบบนี้" ต้องตรงกับหน้าสาธารณะ — ตัดคำสั่งงานภายในแบบเดียวกับ API (QA 17 ต.ค. 2569)
  const schedule = publicWorkSchedule(job.work_schedule);
  // 🔴 "ต้องการ (วันที่)" ถอดจากการ์ดทุกใบ (เจ้าของ 15 ต.ค. 2569: *"อันนี้ไม่ต้องโชว์ไง ผู้สมัครจะอยากรู้ไปทำไม"*)
  const boss = publicFieldVisible(job, 'boss_nationality') ? (job.boss_nationality ?? '').trim() : '';
  // ข้อความประกาศที่แก้ใน Autopost (เจ้าของ 28 ต.ค. 2569 "แก้ข้อความประกาศ ให้ไปแก้ที่ผู้สมัครจะเห็นแบบนี้ด้วย")
  // การ์ดกล่องงานของเจ้าหน้าที่ (`staff`) ไม่โชว์ — ยาว · ขึ้นเฉพาะหน้าสมัครกับการ์ดตัวอย่าง "ผู้สมัครจะเห็นแบบนี้"
  const postText = staff ? null : publicPostText(job.public_post_text);
  // 🔴 มีข้อความที่แก้ = โชว์ข้อความนั้นอย่างเดียว (เจ้าของ 4 พ.ย. 2569 "เจอข้อมูลเบิ้ล" → Choice "มีข้อความที่แก้ = โชว์ข้อความอย่างเดียว")
  // ข้อความ Autopost มีสถานที่/เวลา/รายได้/สวัสดิการ/คุณสมบัติครบอยู่แล้ว — โชว์บรรทัดของใบขอซ้อนด้านบนอีกชุด = ผู้สมัครเห็นซ้ำสองรอบ
  if (postText) {
    return (
      <div className={cn('space-y-1', className)} data-testid="job-public-facts">
        <p className="whitespace-pre-line text-sm text-foreground" data-testid="job-public-post-text">
          {postText}
        </p>
      </div>
    );
  }

  const row = cn('flex min-w-0 items-start gap-1.5 text-sm', DASH.muted);
  const icon = 'mt-0.5 h-4 w-4 shrink-0';

  return (
    <div className={cn('space-y-1', className)} data-testid="job-public-facts">
      <p className={row}>
        <MapPin className={icon} aria-hidden />
        <span className="line-clamp-2">{placeText?.trim() || boardCardPlace(job)}</span>
      </p>
      <p className={row}>
        <Clock className={icon} aria-hidden />
        <span className="line-clamp-2">{schedule || 'ไม่ระบุวันเวลาทำงาน'}</span>
      </p>
      {incomeShown || average !== null ? (
        <p className={cn(row, 'flex-wrap gap-y-0.5')}>
          <Banknote className={icon} aria-hidden />
          {incomeShown ? (
            income ? (
              <>
                {income.base ? (
                  <span className="tabular-nums text-foreground" title={staff ? (income.hint ?? undefined) : undefined}>
                    ฐานเงินเดือน {income.base}
                  </span>
                ) : null}
                {income.base && totalText ? <span aria-hidden>·</span> : null}
                {totalText ? <span className="tabular-nums text-foreground">รายได้รวม {totalText}</span> : null}
              </>
            ) : (
              <span className={staff ? TONE.warn.value : undefined}>ยังไม่ตั้งรายได้</span>
            )
          ) : null}
          {incomeShown && (!income || income.base || totalText) && average !== null ? <span aria-hidden>·</span> : null}
          {average !== null ? (
            <span className="tabular-nums">รายได้เฉลี่ย {NUM.format(average)} บาท/เดือน</span>
          ) : null}
        </p>
      ) : null}
      {pay ? (
        <p className={row}>
          <Wallet className={icon} aria-hidden />
          <span>{pay}</span>
        </p>
      ) : null}
      {/* เรียงลงทีละบรรทัด (เจ้าของ 5 ต.ค. 2569: *"ให้มันเรียงลงไม่ใช่วางกองๆกันเละเทะ"*) */}
      {benefits.length > 0 ? (
        <div className={row} data-testid="job-public-benefits">
          <Gift className={icon} aria-hidden />
          <ul className="min-w-0 space-y-0.5">
            {benefits.map((b) => (
              <li key={b} className="text-foreground">
                {b}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className={row}>
        <UserRound className={icon} aria-hidden />
        <span className={cn(staff && !gender.known && TONE.warn.value)}>{gender.text}</span>
        <span aria-hidden>·</span>
        <span className="tabular-nums">{boardCardAge(job)}</span>
      </p>
      {/* รายละเอียดงาน (6 ต.ค. 2569) — จุดรับ/ส่งนาย · รถที่ใช้ · บรรทัดละข้อ */}
      {details.length > 0 ? (
        <div className={row} data-testid="job-public-details">
          <Car className={icon} aria-hidden />
          <ul className="min-w-0 space-y-0.5">
            {details.map((d) => (
              <li key={d} className="text-foreground">
                {d}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {/* คุณสมบัติที่ทีมตั้งเอง (6 ต.ค. 2569 · วางข้อความโพสต์) — เรียงลงทีละบรรทัดแบบสวัสดิการ */}
      {requirements.length > 0 ? (
        <div className={row} data-testid="job-public-requirements">
          <ListChecks className={icon} aria-hidden />
          <ul className="min-w-0 space-y-0.5">
            {requirements.map((r) => (
              <li key={r} className="text-foreground">
                {r}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {recruiter ? (
        <p className={row} data-testid="job-public-contact">
          <Phone className={icon} aria-hidden />
          <span className="min-w-0">
            ติดต่อ {recruiter.name}{' '}
            <a href={`tel:${recruiter.phone.replace(/-/g, '')}`} className="font-medium tabular-nums text-foreground underline-offset-2 hover:underline">
              {recruiter.phone}
            </a>
          </span>
        </p>
      ) : staff ? (
        // ฝั่งเจ้าหน้าที่: ไม่มีเบอร์ = ผู้สมัครไม่เห็นบรรทัดติดต่อ ⇒ เตือนให้เห็น (ตั้งเบอร์ที่หน้าผู้ใช้งาน)
        <p className={row} data-testid="job-public-contact-missing">
          <Phone className={icon} aria-hidden />
          <span className={TONE.warn.value}>
            {(job.recruiter_name ?? '').trim()
              ? `${(job.recruiter_name ?? '').trim()} ยังไม่มีเบอร์ในหน้าผู้ใช้งาน`
              : 'ยังไม่ได้ตั้งเจ้าหน้าที่สรรหา'}
          </span>
          {/* QA 5 ธ.ค. 2569 ข้อ 40 — ไม่มีทางไปตั้ง · ตั้งได้ที่หน้าใบขอ (ช่องเจ้าหน้าที่สรรหา) */}
          {!(job.recruiter_name ?? '').trim() && job.id ? (
            <a
              href={requestPathOfJobId(String(job.id))}
              onClick={(e) => e.stopPropagation()}
              className="ml-2 shrink-0 font-medium text-primary underline-offset-2 hover:underline"
              data-testid="job-public-set-recruiter"
            >
              ตั้งที่หน้าใบขอ
            </a>
          ) : null}
        </p>
      ) : null}
      {boss ? (
        <p className={cn(row, 'flex-wrap gap-x-3 gap-y-0.5')}>
          {boss ? (
            <span className="inline-flex items-center gap-1.5">
              <Flag className="h-4 w-4 shrink-0" aria-hidden />
              นายสัญชาติ {boss}
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
