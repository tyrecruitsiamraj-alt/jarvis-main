/**
 * GET /api/so-post-summary — ยอดโพสต์ลงกลุ่มต่อเลขใบขอ (สั่ง · แต่ละสถานะ) สำหรับการ์ดบนหน้าโพสต์ประกาศ
 * (เจ้าของ 12 พ.ย. 2569 "งานไหน สั่งไปเท่าไหร่ โพสต์ได้เท่าไหร่ บอกตรงนี้เลย") · ช่วง 1 ต.ค. 2569 – วันนี้ (เส้น post-groups ของ So Scraping เริ่มที่วันนั้น)
 * สิทธิ์เดียวกับหน้าโพสต์ประกาศ (`job-applications`) · key อยู่ฝั่ง server
 * 🔴 เหลือเฉพาะใบขอใน BU ของคนดู (QA 15 พ.ย. 2569 · ข้อเคาะ 10 พ.ย. "เห็นเฉพาะ BU ตัวเอง") — ตัวกรองเดียวกับ job-post-actions
 */
import { withRbac, sendError, handleApiError, type ApiRes, type AuthedReq } from '../_lib/http.js';
import { fetchAllSoPostGroupRows, loadPhoneBoxOrders, SoPostGroupsError } from '../_lib/soPostGroups.js';
import { markPhoneBoxRows, summarizeSoPostGroups } from '../../src/lib/soPostGroups.js';
import { toBangkokYmd } from '../_lib/businessDate.js';
import { loadScopedRequestNoSet } from '../_lib/siamrajUnitRequests.js';

export const SO_POST_SUMMARY_FROM = '2026-10-01';

async function handler(req: AuthedReq, res: ApiRes) {
  if ((req.method || 'GET').toUpperCase() !== 'GET') {
    res.setHeader?.('Allow', 'GET');
    return sendError(res, 405, 'Method not allowed');
  }
  try {
    const to = toBangkokYmd(new Date());
    const [all, scoped, phoneBox] = await Promise.all([
      fetchAllSoPostGroupRows({ from: SO_POST_SUMMARY_FROM, to, bu: null }),
      loadScopedRequestNoSet(req.user),
      loadPhoneBoxOrders(SO_POST_SUMMARY_FROM, to),
    ]);
    // ใบที่ส่งผ่าน phone-box = เผยแพร่แล้ว (ตัวเดียวกับรายการโพสต์ · 2 ธ.ค. 2569 เดิมนับเป็นไม่สำเร็จ การ์ดกับรายการไม่ตรงกัน)
    const postedLabel = all.statuses.find((x) => x.key === 'posted')?.label ?? 'เผยแพร่แล้ว';
    const marked = markPhoneBoxRows(all.rows, phoneBox, postedLabel, {
      failed: all.statuses.find((x) => x.key === 'failed')?.label,
      waiting: all.statuses.find((x) => x.key === 'waiting')?.label,
    });
    const rows = scoped === null ? marked : marked.filter((r) => r.requestNo && scoped.has(r.requestNo));
    res.setHeader?.('Cache-Control', 'no-store');
    return res.status(200).json(summarizeSoPostGroups({ ...all, rows }));
  } catch (e) {
    if (e instanceof SoPostGroupsError) return sendError(res, e.status, 'so_post_summary', e.message);
    return handleApiError(res, e, 'so-post-summary', { userId: req.user?.sub });
  }
}

export default withRbac(handler, 'job-applications');
