import { integrationKeyStatus } from '../../_lib/integrationKeyAuth.js';
import { dbQuery, dbTransaction } from '../../_lib/postgres.js';
import { encryptAttachment } from '../../_lib/piiCipher.js';
import { lineBotChannelOf, referralSourceOfChannel } from '../../../src/lib/referralChannel.js';
import { sendError, handleApiError, type ApiReq, type ApiRes } from '../../_lib/http.js';
import { isRequestClosedForApply, REQUEST_CLOSED_APPLY_MESSAGE } from '../../_lib/requestClosedForApply.js';
import { readJsonBody } from '../../_lib/body.js';
import { tableInAppSchema } from '../../_lib/schema.js';
import { rateLimitOrReject } from '../../_lib/rateLimit.js';
import { validatePublicApplication } from '../../_lib/publicApplications.js';
import { resolveApplicationDepartment } from '../../_lib/applicationDepartment.js';
import { enqueueLumosInterviewForApplications } from '../../_lib/lumosDispatch.js';
import { isCallTimePreference } from '../../../src/lib/callTimePreference.js';
import { splitIrecruitDuplicates } from '../../_lib/irecruitDuplicates.js';
import { logError, logWarn } from '../../_lib/logger.js';
import { auditFromAnonymous } from '../../_lib/audit.js';
import { applicantClientIp, lockAndFindRepeat, previousApplicationById } from '../../_lib/applicationRepeatGuard.js';
import { repeatAllowedFromYmd, repeatBotPrevious, repeatPublicMessage } from '../../../src/lib/applicationRepeat.js';
import { getLinkedPublicJob } from './jobs.js';
import { recordApplicationConsent } from '../../_lib/applicationConsent.js';
import { appBaseUrlOfRequest, getLineBotConfig, notifyLineBotApplicationCreated, verifyLineUser } from '../../_lib/lineBotSoWork.js';
import { applyFieldsOfPosting, noAiCallOfPosting } from '../../_lib/applyForms.js';
import { sanitizeApplyExtra } from '../../../src/lib/applyForms.js';
import { boxFormOfPosting } from '../../_lib/recruitPostingKinds.js';
import { sanitizeBoxAnswers, type BoxAnswer } from '../../../src/lib/boxForm.js';

/** คอลัมน์ที่ยังไม่ถูก migrate — pg ตอบ 42703 */
function isUndefinedColumn(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'code' in e && (e as { code?: string }).code === '42703';
}

const tbl = tableInAppSchema('public_job_applications');

/**
 * จด log ของการกดส่งจากหน้าสมัคร — **IP + เบราว์เซอร์มาจากบริบทของ audit เอง** (เจ้าของ Choice 1 ต.ค. 2569:
 * "เก็บ Log พอไม่ต้องเอามาโชว์") · ไม่มีจอไหนอ่าน
 * ⚠️ ไม่จดชื่อ/เบอร์ลง log (มีอยู่ในใบแล้ว) · ล้มห้ามทำให้การส่งใบล้ม (createAuditEvent กลืน error เอง)
 */
function logPublicApply(
  req: ApiReq,
  action: 'public_application.submit' | 'public_application.repeat_rejected' | 'public_application.line_sig_invalid' | 'public_application.no_ai_form',
  entityId: string,
  v: { jobId: string | null; postingId: string | null },
  extra: Record<string, unknown> = {},
): void {
  void auditFromAnonymous(req, { userName: 'หน้าสมัครงาน' }, {
    action,
    entityType: 'job_application',
    entityId,
    after: { job_id: v.jobId, posting_id: v.postingId, ...extra },
  }).catch(() => {});
}

/** POST /api/public/apply — รับใบสมัครจากหน้า /apply โดยไม่ต้องล็อกอิน */
export default async function handler(req: ApiReq, res: ApiRes) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'POST') return sendError(res, 405, 'Method not allowed');

  /**
   * บอท LINE ส่งใบแทนผู้สมัครทุกคนจากเครื่องเดียว (เจ้าของ 4 ธ.ค. 2569 Choice "ให้บอทแนบกุญแจ")
   * แนบ x-api-key ของ 'line-bot' ถูก = ไม่ติดเพดานต่อเครื่อง · ส่ง key ผิด = ปฏิเสธเลย (ทีมบอทจะได้รู้ ไม่เงียบไปติดเพดาน)
   */
  const botKey = await integrationKeyStatus(req, 'line-bot');
  if (botKey === 'invalid') return sendError(res, 401, 'Unauthorized', 'x-api-key ไม่ถูกต้อง');
  if (botKey !== 'valid' && !rateLimitOrReject(req, res, 'public-apply', 5, 10 * 60 * 1000)) return;

  try {
    const raw = await readJsonBody(req);
    const parsed = validatePublicApplication(raw);
    // PDPA (148 · 15 ต.ค. 2569) — หน้าสมัครบังคับติ๊กก่อนส่ง · server จดเมื่อได้ true
    // ไม่ปฏิเสธใบที่ไม่ส่งช่องนี้: หน้าเว็บเวอร์ชันเก่าที่ค้างในเครื่องคนไม่มีช่องติ๊ก — ใบไม่ควรหายเพราะเรื่องนี้ (แค่ไม่มีบันทึกยินยอม)
    const consented = (raw as Record<string, unknown> | null)?.pdpa_consent === true;
    if (!parsed.ok) return sendError(res, 400, 'Bad request', parsed.message);
    const v = parsed.value;
    // ใบขอปิดแล้ว = ไม่รับใบ (หน้าเว็บขึ้น "ปิดรับสมัครแล้ว" อยู่แล้ว · ฝั่งนี้กันคนที่เปิดหน้าค้างไว้/ยิงตรง)
    if (await isRequestClosedForApply(v.jobId)) return sendError(res, 409, 'Conflict', REQUEST_CLOSED_APPLY_MESSAGE);

    /**
     * 🔴 ลิงก์ที่ Gen มีช่องทาง = บันทึกช่องทางตามลิงก์เสมอ (เจ้าของ 6 ต.ค. 2569 "Link ที่ Gen ต้อง Lock ช่องทางด้วยสิ่")
     * หน้าเว็บล็อกช่องไว้แล้ว แต่ฝั่งนี้ไม่เชื่อค่าที่ส่งมา (หน้าสาธารณะ ใครยิงตรงก็ได้) · ลิงก์กลาง = ค่าที่ผู้สมัครเลือก
     * อ่านไม่ได้ = ใช้ค่าที่ส่งมา (ห้ามทำใบสมัครล่มเพราะข้อมูลเสริม)
     */
    let lockedByLink = false;
    if (v.linkId) {
      try {
        const { rows } = await dbQuery<{ channel_label: string | null }>(
          `select channel_label from ${tableInAppSchema('recruit_posting_links')} where id::text = $1 limit 1`,
          [v.linkId],
        );
        const locked = referralSourceOfChannel(rows[0]?.channel_label);
        if (locked) {
          v.referralSource = locked;
          lockedByLink = true;
        }
      } catch {
        /* ใช้ค่าที่ส่งมา */
      }
    }

    /**
     * ช่องทางที่ผู้สมัครเลือก = ช่องทางหลักจากหน้าจัดช่องทาง (เจ้าของ 28 ต.ค. 2569 "ยึดตาม /recruit/channels")
     * เก็บ `channel_id` + ชื่อ · `referral_source` ยังคิดจากชื่อ (ตัวเลข/รายงานเดิมนับต่อได้)
     * ไม่เชื่อชื่อจากหน้าเว็บ — อ่านจากฐานด้วย id · ต้องเปิดใช้ (ช่องทางรองพ่อต้องเปิดด้วย) · ลิงก์ที่ล็อกช่องทางชนะเสมอ
     */
    /**
     * LINE Bot So Work (28 ต.ค. 2569) — ลิงก์จากบอทมี lid + lsig · secret ตรง = เก็บ LINE userId + referral 'line_oa'
     * ยังไม่ตั้ง secret / ลายเซ็นไม่ตรง = ไม่เก็บ ใบบันทึกตามปกติ (`lineBotSoWork.ts`)
     */
    let lineUserId: string | null = null;
    const rawBody = raw as Record<string, unknown> | null;
    if (rawBody?.lid != null && rawBody?.lsig != null) {
      try {
        const cfg = await getLineBotConfig();
        lineUserId = cfg ? verifyLineUser(rawBody.lid, rawBody.lsig, cfg.secret) : null;
        if (!lineUserId && cfg) logPublicApply(req, 'public_application.line_sig_invalid', 'line', v);
      } catch {
        lineUserId = null;
      }
    }

    let channelId: string | null = null;
    let channelLabel: string | null = null;
    const rawChannelId = (raw as Record<string, unknown> | null)?.channel_id;
    if (!lockedByLink && typeof rawChannelId === 'string' && /^[0-9a-f-]{36}$/i.test(rawChannelId)) {
      try {
        // ช่องทางรอง = ป้าย "หลัก · รอง" แบบเดียวกับ ChannelPicker (`recruitChannelLabel`) · พ่อต้องเปิดใช้ด้วย
        const { rows } = await dbQuery<{ id: string; name: string; parent_name: string | null }>(
          `select c.id::text, c.name, p.name as parent_name
             from ${tableInAppSchema('recruit_channels')} c
             left join ${tableInAppSchema('recruit_channels')} p on p.id = c.parent_id
            where c.id = $1::uuid and c.is_active = true and (c.parent_id is null or p.is_active = true) limit 1`,
          [rawChannelId],
        );
        if (rows[0]) {
          channelId = rows[0].id;
          channelLabel = rows[0].parent_name ? `${rows[0].parent_name} · ${rows[0].name}` : rows[0].name;
          v.referralSource = referralSourceOfChannel(channelLabel) ?? v.referralSource;
        }
      } catch {
        /* ไม่มีช่องทาง — ใบสมัครต้องบันทึกได้เสมอ */
      }
    }

    // มาจาก LINE Bot (ลายเซ็นตรง) = referral 'line_oa' ตามที่ทีมบอทขอ · ลิงก์ที่ล็อกช่องทางยังชนะ
    // ช่องทาง = TikTok Live (เจ้าของ 9 พ.ย. 2569 · `LINE_BOT_CHANNEL`) หรือ LINE Broadcast เมื่อลิงก์มี src=broadcast · ไม่เชื่อช่องที่หน้าเว็บเลือก · หาแถวไม่เจอ = ป้ายชื่อเฉย ๆ
    if (lineUserId && !lockedByLink) {
      v.referralSource = 'line_oa';
      // Broadcast ของ LINE OA (`src=broadcast` · 30 พ.ย. 2569) = Tiktok · LINE Broadcast · แชตปกติ = Tiktok Live
      const lineCh = lineBotChannelOf(typeof rawBody?.src === 'string' ? rawBody.src : null);
      channelLabel = `${lineCh.parent} · ${lineCh.name}`;
      channelId = null;
      try {
        const { rows } = await dbQuery<{ id: string }>(
          `select c.id::text from ${tableInAppSchema('recruit_channels')} c
             join ${tableInAppSchema('recruit_channels')} p on p.id = c.parent_id
            where c.name = $1 and p.name = $2 limit 1`,
          [lineCh.name, lineCh.parent],
        );
        channelId = rows[0]?.id ?? null;
      } catch {
        /* ป้ายชื่อพอ — ใบสมัครต้องบันทึกได้เสมอ */
      }
    }

    /**
     * ฟอร์มของกล่อง แบบ Google Form (203 · เจ้าของ 30 พ.ย. 2569) — ข้อบังคับที่ไม่ตอบ = ไม่รับใบ (หน้าเว็บกันไว้แล้ว นี่กันยิงตรง)
     * อ่านฟอร์มไม่ได้ = รับใบตามเดิม ไม่เก็บคำตอบ (ห้ามทำใบสมัครล่มเพราะข้อมูลเสริม)
     */
    const box = await boxFormOfPosting(v.postingId).catch(() => null);
    let boxAnswers: BoxAnswer[] = [];
    if (box && box.questions.length > 0) {
      const r = sanitizeBoxAnswers(rawBody?.box, box.questions, !!v.document, v.document?.filename ?? null);
      if (r.missing.length) return sendError(res, 400, 'Bad request', `กรุณาตอบ: ${r.missing.join(', ')}`);
      boxAnswers = r.answers;
    }

    // เก็บไฟล์แนบแบบเข้ารหัส (24 พ.ย. 2569) — ถอดที่ `job-application-document` ตอนเจ้าหน้าที่เปิดดู
    const docBytes = v.document ? encryptAttachment(Buffer.from(v.document.base64, 'base64')) : null;
    // จำแผนกเจ้าของงานไว้กับใบ — ใบขอปิดแล้วรายชื่อต้องยังอยู่ในคลังกลาง (migration 082)
    const departmentCode = await resolveApplicationDepartment({
      postingId: v.postingId,
      jobId: v.jobId,
    });

    const VALUES = [
      v.fullName,
      v.titlePrefix,
      v.firstName,
      v.lastName,
      v.phone,
      v.age,
      v.gender,
      v.province,
      v.district,
      v.subdistrict,
      v.postalCode,
      v.weightKg,
      v.heightCm,
      v.education,
      v.referralSource,
      v.document?.filename ?? null,
      v.document?.mime ?? null,
      v.document?.size ?? null,
      docBytes,
      v.jobId,
      v.jobTitle,
      v.unitName,
      v.positionInterest,
      v.note,
      v.postingId,
      v.linkId,
      channelId,
      channelLabel,
    ];
    const BASE_COLS = `full_name, title_prefix, first_name, last_name, phone, age, gender,
         province, district, subdistrict, postal_code,
         weight_kg, height_cm, education, referral_source,
         document_filename, document_mime, document_size, document_bytes,
         job_id, job_title, unit_name, position_interest, note,
         posting_id, link_id, channel_id, channel_label`;
    const placeholders = (n: number) => Array.from({ length: n }, (_, i) => `$${i + 1}`).join(', ');

    /**
     * 🔴 สมัครซ้ำต้องรอ 14 วัน (เจ้าของสั่ง 1 ต.ค. 2569) — เบอร์เดิม (ไม่ว่างานไหน) · กติกา IP ถอดแล้ว 16 พ.ย. 2569 (เน็ตมือถือใช้ IP ร่วมกัน)
     * ตัดสินในธุรกรรมเดียวกับ insert + ล็อกเบอร์ (`lockAndFindRepeat`) — กดส่งรัว ๆ ก็เข้าได้ใบเดียว
     * ข้อความไม่บอกรายละเอียดใบเดิม (หน้าสาธารณะ ใครพิมพ์เบอร์ใครก็ได้) · บอกวันที่สมัครใหม่ได้
     *
     * ⚠️ **เส้นนี้เป็นสาธารณะ — ห้ามพังเพราะ schema ยังไม่อัปเดต**: ลองชุดเต็มก่อน แล้วถอยทีละชั้น
     * (`client_ip` 132 · `department_code` 082) — ใบสมัครของคนจริงต้องถูกบันทึกเสมอ
     * (ต่างจากฟอร์มที่เจ้าหน้าที่คีย์เอง ซึ่งจงใจคืน 503)
     */
    const ip = applicantClientIp(req);
    const outcome = await dbTransaction(async (client) => {
      const hit = await lockAndFindRepeat(client, { phone: v.phone });
      if (hit) return { hit };
      const attempts: Array<{ cols: string; values: unknown[] }> = [
        // ใบจาก LINE Bot (168) — ยังไม่รัน 168 = ถอยไปชุดเดิม (ไม่เก็บ lid)
        ...(lineUserId ? [{ cols: `${BASE_COLS}, department_code, client_ip, line_user_id`, values: [...VALUES, departmentCode, ip, lineUserId] }] : []),
        { cols: `${BASE_COLS}, department_code, client_ip`, values: [...VALUES, departmentCode, ip] },
        { cols: `${BASE_COLS}, department_code`, values: [...VALUES, departmentCode] },
        { cols: BASE_COLS, values: VALUES },
      ];
      for (const a of attempts) {
        await client.query('savepoint apply_insert');
        try {
          const { rows } = await client.query<{ id: string }>(
            `insert into ${tbl} (${a.cols}) values (${placeholders(a.values.length)}) returning id`,
            a.values,
          );
          await client.query('release savepoint apply_insert');
          return { id: rows[0]?.id ?? null };
        } catch (e) {
          await client.query('rollback to savepoint apply_insert');
          if (!isUndefinedColumn(e)) throw e;
        }
      }
      return { id: null };
    });
    if ('hit' in outcome && outcome.hit) {
      // link_id = แยกได้ว่าคนจากกลุ่ม FB ไหนโดนกัน (การ์ดกลุ่ม Facebook · 10 พ.ย. 2569)
      logPublicApply(req, 'public_application.repeat_rejected', 'repeat', v, { kind: outcome.hit.kind, link_id: v.linkId ?? null });
      /**
       * บอท LINE (กุญแจถูก) ได้ใบเดิมล่าสุด + เบอร์เจ้าหน้าที่ของงานนั้น ไว้บอกผู้สมัครให้โทรคุยต่อ (ทีมบอทขอ 11 ธ.ค. 2569)
       * หน้าเว็บได้แค่ข้อความ + วันที่สมัครใหม่ได้ · อ่านใบเดิมไม่ขึ้น = ตอบ 409 แบบเดิม ห้ามทำให้ขารับล้ม
       */
      const extra: Record<string, unknown> = { reapply_date: repeatAllowedFromYmd(outcome.hit.lastAt) };
      if (botKey === 'valid' && outcome.hit.lastId) {
        try {
          const prev = await previousApplicationById(dbQuery, outcome.hit.lastId);
          if (prev) {
            const job = prev.jobId ? await getLinkedPublicJob(prev.jobId).catch(() => null) : null;
            const recruiter = job && typeof job === 'object' ? (job as { recruiter_contact?: { name?: string; phone?: string } }).recruiter_contact ?? null : null;
            extra.previous = repeatBotPrevious(prev, recruiter);
          }
        } catch (e) {
          logWarn('public-apply: อ่านใบเดิมของเบอร์ซ้ำไม่ขึ้น', { error: e instanceof Error ? e.message : String(e) });
        }
      }
      return sendError(res, 409, 'Conflict', repeatPublicMessage(outcome.hit.kind, outcome.hit.lastAt), extra);
    }
    const id = 'id' in outcome ? outcome.id : null;
    if (!id) return sendError(res, 500, 'Failed to submit application');
    logPublicApply(req, 'public_application.submit', id, v);
    // ช่องเสริมของฟอร์ม (27 พ.ย. 2569 · `applyForms.ts`) — เก็บเฉพาะช่องที่ฟอร์มของลิงก์มีจริง
    // ทำหลังใบบันทึกแล้ว · พลาด = จด log ใบสมัครต้องไม่ล้ม
    if (v.postingId && (rawBody?.extra != null || boxAnswers.length > 0)) {
      try {
        // กล่องที่ตั้งคำถามเอง (203) ใช้คำถามของกล่อง ไม่ใช้ช่องเสริมของฟอร์มเดิม
        const old = boxAnswers.length > 0 ? null : sanitizeApplyExtra(rawBody?.extra, await applyFieldsOfPosting(v.postingId));
        const extra = boxAnswers.length > 0 ? { box: boxAnswers } : old;
        if (extra) await dbQuery(`update ${tbl} set extra_answers = $2::jsonb where id = $1`, [id, JSON.stringify(extra)]);
      } catch (e) {
        logWarn('public_apply.extra_failed', { applicationId: id, message: e instanceof Error ? e.message : String(e) });
      }
    }
    // ใบจาก LINE (ไม่มีลิงก์) = ผู้รับผิดชอบเป็นเจ้าหน้าที่สรรหาของใบขอ (เจ้าของ 19 พ.ย. 2569 · ใบเก่าแก้ใน migration 192)
    // ทำหลังใบบันทึกแล้ว — พลาดแค่จด log ใบสมัครต้องไม่ล้ม (หน้าภาพรวม/ใบประวัติยังถอยไปผู้สรรหาของใบขอให้อยู่ดี)
    if (!v.linkId && v.jobId && (lineUserId || /line ai/i.test(channelLabel ?? ''))) {
      await dbQuery(
        `update ${tbl} a set responsible_name = (
           select nullif(btrim(u.recruiter_name), '') from ${tableInAppSchema('siamraj_unit_assignments')} u
            where u.request_no in (split_part(a.job_id, ':', 2), a.job_id) and nullif(btrim(u.recruiter_name), '') is not null
            order by (u.request_no = a.job_id) desc limit 1)
          where a.id = $1 and nullif(btrim(a.responsible_name), '') is null`,
        [id],
      ).catch((e: unknown) => logWarn('public_apply.line_responsible_failed', { applicationId: id, message: e instanceof Error ? e.message : String(e) }));
    }
    // ช่วงที่สะดวกให้โทร (เจ้าของ 4 ธ.ค. 2569 "ให้เขาเลือกมาเลย ... ตั้งเวลาไว้แล้วค่อยส่งให้ Lumos โทร") — ไม่บังคับ
    // เก็บกับใบ (ป๊อปผู้สมัครโชว์ · ตัวส่ง AI อ่านไปนัดเวลา) · หลังช่องเสริมของฟอร์ม (ตัวนั้นเขียนทับทั้งก้อน)
    if (isCallTimePreference(rawBody?.call_time)) {
      await dbQuery(
        `update ${tbl} set extra_answers = coalesce(extra_answers, '{}'::jsonb) || jsonb_build_object('callTime', $2::text) where id = $1`,
        [id, rawBody.call_time],
      ).catch((e: unknown) => logWarn('public_apply.call_time_failed', { applicationId: id, message: e instanceof Error ? e.message : String(e) }));
    }
    if (consented) await recordApplicationConsent([id], 'apply', null);
    // แจ้ง LINE Bot So Work ว่าส่งใบสำเร็จ — ไม่รอ ไม่ทำให้ใบล้ม (28 ต.ค. 2569)
    // 22 พ.ย. 2569 ทีมบอทขอ ชื่อ + ลิงก์เปิดใบ — ทีมสรรหากดจาก LINE แล้วเข้าใบนี้ใน So Recruit ได้เลย (ไม่ส่งเบอร์/เลขบัตร)
    if (lineUserId) {
      void notifyLineBotApplicationCreated({
        applicationId: id,
        lineUserId,
        jobId: v.jobId,
        createdAt: new Date(),
        titlePrefix: v.titlePrefix,
        firstName: v.firstName,
        lastName: v.lastName,
        appBaseUrl: appBaseUrlOfRequest(req.headers),
      });
    }

    /**
     * ส่งเข้าคิว AI โทร **อัตโนมัติทันทีที่กรอก** (เจ้าของเคาะ 15 ส.ค. 2569)
     * - kill-switch: env APPLICATION_AUTO_DISPATCH_ENABLED (ไม่ตั้ง/ไม่ใช่ true = ปิด
     *   — fail-safe ไปทาง manual · ใบที่ตกหล่นส่งได้จากปุ่มในกล่องงาน)
     * - ⚠️ **enqueue ล้มห้ามทำให้ /apply ล้ม** — ใบสมัครของคนจริงถูกบันทึกไปแล้วข้างบน
     *   ที่เหลือแค่ log · กันชั้น held/suppressed อยู่ใน insertQueueItems แล้ว
     * - แค่เข้าคิว ไม่ใช่โทรทันที — Lumos มาดึงคิวเองเป็นระยะ (โหมดโทรยัง manual ฝั่งเขา)
     */
    if ((process.env.APPLICATION_AUTO_DISPATCH_ENABLED || '').trim().toLowerCase() === 'true') {
      try {
        // ซ้ำกับ iRecruit ภายใน 14 วัน = ไม่ส่งเอง ติดป้าย "ซ้ำ iRecruit" ให้คนเลือก (143 · เจ้าของ 12 ต.ค. 2569)
        // อ่าน iRecruit ไม่ได้ = ส่งตามเดิม (เพดาน 3 วิ — ผู้สมัครรอหน้าเว็บอยู่)
        // ฟอร์มของลิงก์ตั้ง "ไม่ส่ง AI โทร" (202 · เจ้าของ 30 พ.ย. 2569 "ฟอร์มนี้ไม่ต้องส่ง Ai") = ไม่เข้าคิว ใบยังอยู่ให้คนโทรเอง
        const noAi = box?.noAiCall === true || (await noAiCallOfPosting(v.postingId));
        if (noAi) logPublicApply(req, 'public_application.no_ai_form', id, v, { posting_id: v.postingId ?? null });
        const { dups } = v.jobId && !noAi ? await splitIrecruitDuplicates([{ id, phone: v.phone, created_at: new Date() }]) : { dups: [] };
        if (v.jobId && !noAi && dups.length === 0) {
          await enqueueLumosInterviewForApplications(v.jobId, [
            {
              id,
              full_name: v.fullName,
              phone: v.phone,
              job_id: v.jobId,
              job_title: v.jobTitle,
              unit_name: v.unitName,
              position_interest: v.positionInterest,
              age: v.age,
              // กรอกเองผ่านลิงก์ = ไม่มีคนคีย์ ⇒ บทผู้สมัครผ่านลิงก์ (5 ต.ค. 2569)
              created_by_name: null,
            },
          ], { autoPush: true, respectCallTime: true });
        }
      } catch (e) {
        logError('public/apply auto-dispatch failed (ใบสมัครถูกบันทึกแล้ว — ส่งซ้ำได้จากงานสรรหา)', e, {
          applicationId: id,
        });
      }
    }

    return res.status(201).json({ ok: true, id });
  } catch (e) {
    return handleApiError(res, e, 'public/apply');
  }
}
