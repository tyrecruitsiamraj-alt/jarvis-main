/**
 * ระบบภายนอกที่ออก key ได้ (หน้า ตั้งค่า › เชื่อมระบบภายนอก · 22 ต.ค. 2569)
 * ชื่อ = แถวใน `app_integration_keys` · เส้นที่ใช้ key ระบุไว้ให้ก๊อปไปตั้งค่าที่ระบบนั้น
 */
export const INTEGRATIONS = [
  {
    name: 'so-scraping',
    label: 'So Scraping',
    endpoints: ['/api/integrations/so-scraping/leads', '/api/integrations/so-scraping/ai-call'],
  },
  // iRecruit ดึงผลแบบทดสอบ (เจ้าของ 18 พ.ย. 2569) — ไฟล์ api/_handlers/irecruit-integration.ts
  // + ดึงเอกสารที่ผู้สมัครส่งผ่าน LINE ด้วยเลขบัตร (23 พ.ย. 2569) — api/_handlers/irecruit-documents.ts · คู่มือ docs/irecruit-documents-api.md
  {
    name: 'irecruit',
    label: 'iRecruit',
    endpoints: ['/api/integrations/irecruit/skill-results', '/api/integrations/irecruit/applicant-documents'],
  },
  // บอท LINE So Work สมัครในแชทแล้วส่งใบเข้า /api/public/apply ตรง (เจ้าของ 4 ธ.ค. 2569 Choice "ให้บอทแนบกุญแจ")
  // บอทส่งแทนทุกคนจากเครื่องเดียว ⇒ ใบที่แนบ x-api-key ถูกต้องไม่ติดเพดาน 5 ใบ/10 นาที/เครื่อง · กติกาสมัครซ้ำ 14 วันยังอยู่
  // phone-box แจ้งสถานะโพสต์กลับ (เจ้าของ 4 ธ.ค. 2569) — api/_handlers/phone-box-webhook.ts · จับคู่ด้วย request_id เดิม
  {
    name: 'phone-box-webhook',
    label: 'phone-box (แจ้งสถานะกลับ)',
    endpoints: ['/api/integrations/phone-box/status'],
  },
  {
    name: 'line-bot',
    label: 'บอท LINE So Work',
    endpoints: ['/api/public/apply'],
  },
] as const;

export type IntegrationName = (typeof INTEGRATIONS)[number]['name'];

export function isIntegrationName(v: unknown): v is IntegrationName {
  return typeof v === 'string' && INTEGRATIONS.some((i) => i.name === v);
}
