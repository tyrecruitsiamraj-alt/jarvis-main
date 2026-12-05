/**
 * API แบบท้องถิ่น — ไม่ต้องผูก Vercel / ไม่ใช้ vercel dev
 * รัน: npm run api:local   แล้วในอีกเทอร์มินัล: npm run dev
 */
import './bootstrap-env.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { URL } from 'node:url';

import { apiRoutes } from '../api/_handlers/registry.ts';
import { logError, logInfo, logWarn } from '../api/_lib/logger.ts';
import { applyCorsHeaders } from '../api/_lib/cors.ts';
import { isProductionRuntime } from '../api/_lib/runtime.ts';
import { startMatchPrecomputeWorker } from '../api/_lib/matchPrecomputeWorker.ts';
import { startApplicationAutoMoveWorker } from '../api/_lib/applicationAutoMoveWorker.ts';
import { startSystemHealthWorker } from '../api/_lib/systemHealthWorker.ts';
import { startSystemResourceSampler } from '../api/_lib/systemResourceSampler.ts';
import { startClaimGuardWorker } from '../api/_lib/callChoiceWorker.ts';
import { startFollowPushRetryWorker } from '../api/_lib/followPushRetryWorker.ts';
import { startIrecruitReplaceSyncWorker } from '../api/_lib/irecruitReplaceSyncWorker.ts';
import { startAppointmentReminderWorker } from '../api/_lib/appointmentResultReminder.ts';
import { startLumosPushRetryWorker } from '../api/_lib/lumosPushRetryWorker.ts';
import { startPhoneBoxTrackingWorker } from '../api/_lib/phoneBoxTracking.ts';
import { startApplicationDispatchRetryWorker } from '../api/_lib/applicationDispatchRetry.ts';
import { startIrecruitImportWorker } from '../api/_lib/irecruitApplicantImport.ts';
import { startSoScrapingNoticeWorker } from '../api/_lib/soScrapingNotices.ts';
import { startIrecruitLateReminderWorker } from '../api/_lib/irecruitLateReminder.ts';
import { startRequestDailySnapshotWorker } from '../api/_lib/requestDailySnapshot.ts';
import { startDocumentOutboxWorker } from '../api/_lib/documents/outbox.ts';
import { startEmergencyLinkWorker } from '../api/_lib/emergencyLink.ts';
import { startAiAnswerSnapshotWorker } from '../api/_lib/applicantCallOutcomes.ts';
import { startRecruitOverviewPrepareWorker } from '../api/_handlers/recruit-overview.ts';
import { startAftercareReminderWorker } from '../api/_lib/aftercareReminder.ts';
import { listSiamrajUnitRequests } from '../api/_lib/siamrajUnitRequests.ts';
import { loadOpenStuckRequestsAll, loadOpenWorkStatusesAll } from '../api/_handlers/recruit-stuck.ts';
import { startUnitRequestKeepWarm } from '../api/_lib/unitRequestCache.ts';
import { preferIpv4 } from '../api/_lib/netPreferIpv4.ts';
import { warmUnitRequestListCache } from '../api/_handlers/siamraj-unit-requests.ts';
import type { ApiReq } from '../api/_lib/http.ts';

type VercelLikeRes = {
  setHeader?: (name: string, value: string | string[]) => void;
  status: (code: number) => { json: (body: unknown) => void };
};

function createRes(res: ServerResponse): VercelLikeRes {
  return {
    setHeader(name: string, value: string | string[]) {
      res.setHeader(name, value);
    },
    status(code: number) {
      return {
        json(body: unknown) {
          if (res.writableEnded) return;
          res.statusCode = code;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(body));
        },
        end(chunk?: string | Buffer) {
          if (res.writableEnded) return;
          res.statusCode = code;
          res.end(chunk);
        },
      };
    },
  };
}

function queryFromUrl(url: URL): Record<string, unknown> {
  const q: Record<string, unknown> = {};
  url.searchParams.forEach((value, key) => {
    q[key] = value;
  });
  return q;
}

async function readBodyString(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function setCors(res: ServerResponse, req: ApiReq): boolean {
  const apiRes = {
    setHeader(name: string, value: string | string[]) {
      res.setHeader(name, value);
    },
    status: () => ({ json: () => undefined }),
  };
  const allowed = applyCorsHeaders(req, apiRes as Parameters<typeof applyCorsHeaders>[1]);
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    if (allowed) {
      res.statusCode = 204;
      res.end();
    } else {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Forbidden', message: 'CORS origin not allowed' }));
    }
    return false;
  }
  return true;
}

type Handler = (
  req: {
    method?: string;
    query?: Record<string, unknown>;
    body?: unknown;
    headers?: Record<string, string | string[] | undefined>;
  },
  res: VercelLikeRes,
) => Promise<void>;

const routes = apiRoutes as Record<string, Handler>;

const port = Number(process.env.LOCAL_API_PORT || process.env.PORT || 3000);

const server = createServer(async (req, res) => {
  let pathname: string;
  try {
    pathname = new URL(req.url || '/', `http://127.0.0.1`).pathname;
  } catch {
    res.statusCode = 400;
    res.end('Bad URL');
    return;
  }

  const url = new URL(req.url || '/', `http://127.0.0.1`);
  const query = queryFromUrl(url);

  let body: unknown = undefined;
  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
    const raw = await readBodyString(req);
    const ct = (req.headers['content-type'] || '').toLowerCase();
    if (raw.trim() && ct.includes('application/json')) {
      try {
        body = JSON.parse(raw) as unknown;
      } catch {
        body = raw;
      }
    } else if (raw.trim()) {
      body = raw;
    }
  }

  const vercelReq: ApiReq = {
    method: req.method,
    query,
    body,
    headers: req.headers as Record<string, string | string[] | undefined>,
  };

  if (!setCors(res, vercelReq)) return;

  const handler = routes[pathname];
  if (!handler) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  const requestId = randomUUID();
  const started = Date.now();

  logInfo('api.request', {
    requestId,
    method: req.method,
    path: pathname,
    queryKeys: Object.keys(query),
  });

  try {
    await handler(vercelReq, createRes(res));
    const ms = Date.now() - started;
    if (res.statusCode >= 400) {
      logWarn('api.response', { requestId, statusCode: res.statusCode, ms });
    } else {
      logInfo('api.response', { requestId, statusCode: res.statusCode, ms });
    }
  } catch (e) {
    if (!res.writableEnded) {
      const message = e instanceof Error ? e.message : String(e);
      logError('api.unhandled', { requestId, message, stack: e instanceof Error ? e.stack : undefined });
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      const payload = isProductionRuntime()
        ? { error: 'Internal server error' }
        : { error: 'Internal server error', message };
      res.end(JSON.stringify(payload));
    }
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[jarvis] Local API (no Vercel)  http://127.0.0.1:${port}`);
  console.log(`[jarvis] เปิด Vite ด้วย npm run dev — proxy /api → พอร์ต ${port}`);
  // Background precompute (on-prem process เท่านั้น) — ปิดโดยดีฟอลต์ เปิดด้วย MATCH_PRECOMPUTE_ENABLED
  startMatchPrecomputeWorker();
  // ตัวย้ายใบสมัครอัตโนมัติ — ปิดโดยดีฟอลต์ · เปิดแล้วยังเป็นโหมดลองดูจนกว่าจะสั่ง APPLY
  startApplicationAutoMoveWorker();
  // ยามเฝ้าระบบ — เปิดโดยดีฟอลต์ (อ่านอย่างเดียว + เด้งแจ้งเตือนตอนผิดปกติ)
  startSystemHealthWorker();
  // จดแรม/โหลดเครื่องทุก 1 นาที (28 ต.ค. 2569 หลังเครื่องค้างตอน build) — สวิตช์เดียวกับยามเฝ้า เฉพาะเครื่องจริง
  startSystemResourceSampler();
  // 🔴 worker กันชื่อดอง — **ปิดโดยดีฟอลต์** (ถอด claim ของคนจริง + ยิงสายจริง)
  // เปิดที่ deploy ด้วย CLAIM_GUARD_ENABLED=true เท่านั้น (ฐาน dev = production)
  /**
   * 🔴 ออกเน็ตทาง IPv4 ก่อน — เครื่องนี้ไม่มีทางออก IPv6 แต่ DNS ของ Lumos ตอบ AAAA มาด้วย
   * (จับได้จาก log 11 ก.ย. 2569: `ENETUNREACH ... Local (:::0)`) ทำให้เสียเวลากับเส้นตาย
   * ทุกครั้งจนเส้น IPv4 หมดเวลาตาม · ต้องตั้งก่อนมีใครยิงออกเน็ต
   */
  preferIpv4();
  startClaimGuardWorker();
  /**
   * ส่งซ้ำรายการติดตามที่ยังไปไม่ถึง Lumos — **เปิดโดยดีฟอลต์** (เจ้าของสั่ง 11 ก.ย. 2569:
   * *"ต้องการแค่เพิ่มแล้วต้องไปโผล่ที่ lumos"*) · ไม่ได้ตัดสินใจอะไรแทนคน
   * แค่ทำสิ่งที่คนสั่งไว้แล้วให้สำเร็จ · ปิดด้วย FOLLOW_PUSH_RETRY_ENABLED=false
   */
  startFollowPushRetryWorker();
  /**
   * ดึงรายชื่อส่งคนแทนจาก iRecruit ทุกเช้า (เจ้าของเคาะ 2 ต.ค. 2569 "ดึงเองทุกเช้า") · **เปิดโดยดีฟอลต์** ·
   * ปิดด้วย IRECRUIT_REPLACE_SYNC_ENABLED=false · ส่ง AI ตามสวิตช์ follow_entry เดิม · กันซ้ำที่ฐาน (source_ref)
   */
  startIrecruitReplaceSyncWorker();
  /**
   * เตือนเจ้าของนัดที่เลยวันเกิน 24 ชม. ยังไม่ลงผลมา/ไม่มา วันละครั้งตั้งแต่ 08:00 (เจ้าของ 20 ต.ค. 2569) ·
   * **เปิดโดยดีฟอลต์** ปิดด้วย APPOINTMENT_REMINDER_ENABLED=false · กันแจ้งซ้ำต่อคนต่อวันที่ฐาน
   */
  startAppointmentReminderWorker();
  /**
   * ส่งซ้ำสายที่ส่งไม่ถึง Lumos — ใบสมัคร + เลน Match (เจ้าของเคาะ 28 ก.ย. 2569) · **เปิดโดยดีฟอลต์** ปิดด้วย
   * LUMOS_PUSH_RETRY_ENABLED=false · เคารพช่วงห้ามโทรของนโยบายกลาง · เกิน 24 ชม. โยนให้เจ้าหน้าที่ · ไม่มีคีย์ push = ไม่ทำอะไร
   */
  startLumosPushRetryWorker();
  /**
   * ใบสมัครที่ส่ง AI ไม่สำเร็จตอนกรอก (อ่านรายได้ใบขอไม่ทัน) → ลองส่งใหม่ทุก 5 นาที (เจ้าของสั่ง 15 ต.ค. 2569)
   * ไม่มีคีย์ push / ปิดส่งอัตโนมัติ = ไม่ทำอะไร · ปิดเฉพาะตัวนี้ด้วย APPLICATION_DISPATCH_RETRY_ENABLED=false
   */
  startApplicationDispatchRetryWorker();
  /**
   * ดึงชื่อผู้สมัครจาก iRecruit (30 วันที่ยังไม่ถูกโทร) เข้าแท็บผู้สมัคร ทุก 15 นาที (เจ้าของสั่ง 15 ต.ค. 2569)
   * เฉพาะเซิร์ฟเวอร์จริง · ปิดด้วย IRECRUIT_APPLICANT_IMPORT_ENABLED=false
   */
  startIrecruitImportWorker();
  /**
   * แจ้งคนกดสั่งโพสต์/ขอ Scrap เมื่อ So Scraping เปลี่ยนเป็น โพสต์แล้ว/เสร็จ/ไม่รับงาน ทุก 5 นาที (เจ้าของ 20 ต.ค. 2569)
   * ปิดด้วย SO_SCRAPING_NOTICE_ENABLED=false · แจ้งครั้งเดียวต่อคำขอต่อสถานะ (dedupe_key)
   */
  startSoScrapingNoticeWorker();
  /**
   * ติดตามผลโพสต์ Autopost ที่ส่งผ่าน phone-box (เจ้าของ 2 ธ.ค. 2569) — อ่าน GET status_url ทุก 60 วิ + ไล่จับคู่งานเก่าทุก 6 ชม.
   * อ่านอย่างเดียวที่ phone-box (ไม่สร้างโพสต์) · เฉพาะเซิร์ฟเวอร์จริง · ปิดด้วย PHONE_BOX_TRACKING_ENABLED=false
   */
  startPhoneBoxTrackingWorker();
  /**
   * คำตอบตอน AI โทร คิดไว้ล่วงหน้าในหน่วยความจำ (เจ้าของ 5 ธ.ค. 2569) — หน้าผู้สมัคร/การติดต่อ/นัดหมาย
   * ทุก 30 วิ เฉพาะช่วงมีคนเปิดหน้าใน 15 นาที · ธุรกรรม read only ไม่เขียนฐาน · ปิดด้วย AI_ANSWER_SNAPSHOT_ENABLED=false
   */
  startAiAnswerSnapshotWorker(isProductionRuntime());
  /** ภาพรวมคิดไว้ล่วงหน้า (เจ้าของ 5 ธ.ค. 2569) — ทุก 45 วิ เฉพาะชุดที่มีคนเปิดใน 15 นาที · read only · ปิดด้วย RECRUIT_OVERVIEW_PREPARE_ENABLED=false */
  startRecruitOverviewPrepareWorker(isProductionRuntime());
  /** ดูแลหลังเริ่มงานเลยรอบ → เตือนคนดูแล · ค้างเกิน 2 วันเตือนหัวหน้า BU (เจ้าของ 5 ธ.ค. 2569) · ปิดด้วย AFTERCARE_REMINDER_ENABLED=false */
  startAftercareReminderWorker(isProductionRuntime());
  /**
   * จดยอดใบขอเหลือหารายวัน (เจ้าของ 16 พ.ย. 2569 "จดทุกคืน") — ทุกชั่วโมงเขียนทับยอดของวันนี้ · **เปิดโดยดีฟอลต์**
   * ปิดด้วย REQUEST_DAILY_SNAPSHOT_ENABLED=false · อ่าน ERP/ฐาน แล้วเขียนตารางของตัวเองตารางเดียว
   */
  // + สถานะทำงานรายใบ (193 · เจ้าของ 20 พ.ย. 2569 "เริ่มกดจดทุกคืน") — เทียบเดือนย้อนหลังได้
  startRequestDailySnapshotWorker(() => loadOpenStuckRequestsAll(), () => loadOpenWorkStatusesAll());
  /**
   * รายชื่อ iRecruit ที่ยัง "รอดำเนินการ" เกิน 24 ชม. — เช้าละครั้งตั้งแต่ 08:00 แจ้งผู้รับผิดชอบ (เจ้าของ 21 ต.ค. 2569)
   * ปิดด้วย IRECRUIT_LATE_REMINDER_ENABLED=false
   */
  startIrecruitLateReminderWorker();
  /**
   * คิวแจ้งเตือน "ผู้สมัครส่งเอกสารแล้ว" (22 พ.ย. 2569) — ส่งปกติเกิดทันทีหลังชุดบันทึก ตัวนี้เก็บเฉพาะที่ค้าง
   * คิวว่าง = ไม่ถามฐาน · ปิดด้วย DOCUMENT_OUTBOX_WORKER_ENABLED=false
   */
  startDocumentOutboxWorker();
  /**
   * ใบฉุกเฉินที่ทีมคีย์เอง ผูกกับใบขอจริงเมื่อ ERP ออกเลข (เจ้าของ 4 ธ.ค. 2569 · 208) — ทุก 10 นาที
   * ตรงใบเดียว = ผูก+ย้ายผู้สมัคร · ตรงหลายใบ = รอคนเลือก · ปิดด้วย EMERGENCY_LINK_ENABLED=false
   */
  startEmergencyLinkWorker(async () => {
    const rows = (await listSiamrajUnitRequests({ limit: 500, mode: 'all' })) as Array<Record<string, unknown>>;
    return rows
      .filter((j) => String(j.id ?? '').startsWith('siamraj-sql:'))
      .map((j) => ({
        id: String(j.id),
        request_no: (j.request_no as string | null) ?? null,
        site_code: (j.site_code as string | null) ?? null,
        request_date: (j.request_date as string | null) ?? null,
        job_description_code_1: (j.job_description_code_1 as string | null) ?? null,
        job_description_code_2: (j.job_description_code_2 as string | null) ?? null,
        status: (j.status as string | null) ?? null,
      }));
  });
  /**
   * อุ่นสำเนาใบขอไว้ก่อนหมดอายุ ระหว่างที่มีคนใช้งาน (เจ้าของ 8 ต.ค. 2569 "หน้าอื่นที่ช้าไล่แก้ให้เร็วด้วย")
   * ไม่มีคนใช้เกินครึ่งชั่วโมง = หยุดถามระบบงานหลัก · ปิดด้วย UNIT_REQUEST_KEEP_WARM_ENABLED=false
   */
  if ((process.env.UNIT_REQUEST_KEEP_WARM_ENABLED || '').trim().toLowerCase() !== 'false') startUnitRequestKeepWarm();
  /**
   * อุ่นสำเนาใบขอทันทีหลังเปิดรับ request แล้ว (Wave 3.1 · 5 ก.ย. 2569)
   *
   * 🔴 อยู่ **หลัง** `listen()` และเป็น fire-and-forget — คนแรกที่เข้ามาระหว่างอุ่นอยู่
   * ยังใช้งานได้ตามปกติ (เขาจะไปเข้าคิวโหลดเดียวกันหรือรอโหลดของตัวเอง ไม่มีใครถูกบล็อก)
   * อ่านอย่างเดียว ไม่เขียนอะไรลงฐาน
   */
  warmUnitRequestListCache();
});
