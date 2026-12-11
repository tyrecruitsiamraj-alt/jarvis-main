/**
 * ═══ GET/POST /api/lumos-stale-script-cancel — ยกเลิกสายบทเก่า 19 สายที่ค้างที่ Lumos (หน้า ตั้งค่า › เชื่อมระบบภายนอก · 11 ธ.ค. 2569) ═══
 * - GET: รายการ 19 สาย + ยิงได้ไหมตอนนี้ + ผลล่าสุดของแต่ละสาย
 * - POST: ยกเลิกที่ Lumos **ทีละสาย** (สายถัดไปที่ยังไม่จบ) แล้วถามว่าไปยกเลิกสายไหน — ไม่ตรง = หยุดทั้งชุด
 * แอดมินเท่านั้น · จดผลทุกสายลงบันทึกการใช้งาน · ไม่แตะคิว ใบสมัคร หรือการพักเบอร์ · กติกาดู `api/_lib/lumosStaleScriptCancel.ts`
 */
import { withAuth, sendError, handleApiError, type ApiRes, type AuthedReq } from '../_lib/http.js';
import {
  cancelNextStaleScriptCall,
  listStaleScriptCancels,
  writeStaleCancelRecord,
} from '../_lib/lumosStaleScriptCancel.js';
import { cancelInterviewWithStatus, getEventStatus, getLumosPushConfig } from '../_lib/lumosPushClient.js';

async function handler(req: AuthedReq, res: ApiRes) {
  if (req.user.role !== 'admin') return sendError(res, 403, 'Forbidden', 'เฉพาะแอดมิน');
  const m = (req.method || 'GET').toUpperCase();
  try {
    if (m === 'GET') {
      res.setHeader?.('Cache-Control', 'no-store');
      return res.status(200).json({ rows: await listStaleScriptCancels(), configured: getLumosPushConfig() != null });
    }
    if (m === 'POST') {
      if (!getLumosPushConfig()) return sendError(res, 503, 'Service unavailable', 'เครื่องนี้ไม่ได้ต่อ Lumos');
      const step = await cancelNextStaleScriptCall({
        cancel: cancelInterviewWithStatus,
        eventStatus: async (id) => {
          const ev = await getEventStatus(id);
          return { status: ev.status, resolved_id: ev.resolved_id, error: ev.error };
        },
        // จดก่อนยิงและหลังได้ผล (ตัวจดนี้ throw เมื่อจดไม่ได้ = ไม่ยิงต่อ)
        record: (r) =>
          writeStaleCancelRecord(
            { userId: /^[0-9a-f-]{36}$/i.test(req.user.sub) ? req.user.sub : null, userName: req.user.email || 'user' },
            r,
          ),
      });
      return res.status(200).json(step);
    }
    res.setHeader?.('Allow', 'GET, POST');
    return sendError(res, 405, 'Method not allowed');
  } catch (e) {
    return handleApiError(res, e, 'lumos-stale-script-cancel', { userId: req.user?.sub });
  }
}

export default withAuth(handler);
