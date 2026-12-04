// @vitest-environment node
/**
 * "บอก AI" ไม่ดึงบทสนทนาทุกครั้งที่เปิดหน้า (4 ธ.ค. 2569 "ทำต่อเรื่องลดเวลาโหลด") — จำไว้ 30 วิ ใช้ร่วมทุกคำขอ
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('บทสนทนาสายทักทายจำไว้สั้น ๆ', () => {
  it('อายุ 30 วิ · ล้มแล้วไม่จำ · loadGreetingHeard อ่านจากที่จำ', () => {
    const src = readFileSync('api/_lib/applicantCallOutcomes.ts', 'utf8');
    expect(src).toContain('const GREETING_TTL_MS = 30_000;');
    expect(src).toContain('if (greetingCache?.p === p) greetingCache = null;');
    expect(src).toContain('const transcripts = await greetingTranscripts();');
  });
});
