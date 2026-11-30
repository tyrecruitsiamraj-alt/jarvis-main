/**
 * ═══ ช่องทางของลิงก์ที่ Gen → ช่อง "เห็นประกาศจากช่องทางไหน" ในใบสมัคร (เจ้าของ 6 ต.ค. 2569) ═══
 * > *"Link ที่ Gen ต้อง Lock ช่องทางด้วยสิ่ ทำไมพอจะกรอกแล้วต้องเลือกช่องทางอีก เช่น เลือกว่า facebook …
 * >  ต้องล็อคไว้เลย"* (เคยสั่งไว้แล้ว 2 ต.ค.: "ถ้าเจนลิงก์ ช่องทางต้องมาตามที่เจน")
 *
 * ลิงก์มีช่องทาง = ล็อกตามลิงก์ (ผู้สมัครเลือกเองไม่ได้ · ฝั่ง API บันทึกตามลิงก์เสมอ ไม่เชื่อค่าจากหน้าเว็บ)
 * ลิงก์กลาง (ไม่ระบุช่องทาง) = ผู้สมัครเลือกเองได้ตามเดิม
 * ช่องทางจริง (6 ต.ค.): Facebook Group/Page/Ads · LINE OA · Tiktok · ป้าย/ใบปลิว — ตัวเลือกในฟอร์มมี 5 ค่า ไม่มี LINE ⇒ อื่นๆ
 * ไฟล์นี้ pure — ใช้ทั้งหน้าเว็บและ API · เทสต์ที่ `tests/api/referralChannel.test.ts`
 */
export type ReferralSourceKey = 'facebook' | 'tiktok' | 'instagram' | 'flyer' | 'other';

/**
 * ผู้สมัครที่มาจากบอท LINE So Work = ช่องทาง TikTok Live (เจ้าของ 9 พ.ย. 2569 "ไม่มีที่อื่น นับเป็น TikTok Live ได้เลย")
 * คนจะได้ลิงก์บอทต้องดู TikTok Live ก่อน · ฟอร์มล็อกช่องนี้ ฝั่ง API บันทึกเอง · `referral_source = 'line_oa'` ยังเป็นป้ายว่าผ่านบอท
 */
export const LINE_BOT_CHANNEL = { parent: 'Tiktok', name: 'Tiktok Live' } as const;
export const LINE_BOT_CHANNEL_LABEL = `${LINE_BOT_CHANNEL.parent} · ${LINE_BOT_CHANNEL.name}`;
/**
 * ลิงก์บอทที่ส่งทาง Broadcast ของ LINE OA (ทีมบอทต่อท้าย `&src=broadcast` หลัง lid/lsig · มีผล 30 พ.ย. 2569)
 * = ช่องทางรอง "LINE Broadcast" ใต้ Tiktok (เจ้าของ Choice 30 พ.ย. 2569) — ยอด TikTok รวมเท่าเดิม แต่แยกดูได้
 * ลิงก์จากแชตคุยกับบอทปกติไม่มี src = Tiktok Live เหมือนเดิม
 */
export const LINE_BROADCAST_CHANNEL = { parent: 'Tiktok', name: 'LINE Broadcast' } as const;
export const LINE_BROADCAST_CHANNEL_LABEL = `${LINE_BROADCAST_CHANNEL.parent} · ${LINE_BROADCAST_CHANNEL.name}`;
/** ช่องทางของลิงก์บอท LINE ตาม src ในลิงก์ */
export const lineBotChannelOf = (src: string | null | undefined) =>
  (src ?? '').trim().toLowerCase() === 'broadcast' ? LINE_BROADCAST_CHANNEL : LINE_BOT_CHANNEL;

/** ชื่อช่องทางของลิงก์ → ค่าในใบสมัคร · ไม่มีชื่อช่องทาง = null (ไม่ล็อก) */
export function referralSourceOfChannel(label: string | null | undefined): ReferralSourceKey | null {
  const t = (label ?? '').trim().toLowerCase();
  if (!t) return null;
  if (/facebook|เฟซบุ๊ก|เฟสบุ๊ค|\bfb\b/u.test(t)) return 'facebook';
  if (/tiktok|tik tok|ติ๊กต็อก/u.test(t)) return 'tiktok';
  if (/instagram|ไอจี|\big\b/u.test(t)) return 'instagram';
  if (/ใบปลิว|ป้าย|flyer/u.test(t)) return 'flyer';
  return 'other';
}
