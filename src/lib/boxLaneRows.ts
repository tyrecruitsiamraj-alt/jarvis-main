/**
 * ═══ หาผู้สมัครเพิ่มของกล่องลอย → แถวนำเข้า (8 ธ.ค. 2569) ═══
 * เจ้าของ Choice "ทำ" + "ก็ส่งให้โทรแบบ ทักทายไง" — คนที่ค้นเจอ (iRecruit · ผู้สมัครเดิม) ติ๊กแล้วเข้ากล่องผ่านการนำเข้า
 * (กติกาเดียวกับไฟล์ Excel ทุกข้อ) · ติ๊กส่ง AI = ตัวส่งอัตโนมัติโทรบททักทายถามตำแหน่งของกล่อง
 * pure — เทสต์ `tests/api/boxRecruitLane2569-12-08.test.ts`
 */
import type { RecruitLaneMatch } from './recruitLaneApi';

const TITLES = /^(นางสาว|น\.ส\.|นส\.|นาง|นาย|ด\.ช\.|ด\.ญ\.|mr\.?|mrs\.?|ms\.?|miss)\s*/iu;

/** "นาย สมชาย ใจดี" → ชื่อ สมชาย · นามสกุล ใจดี · ไม่มีนามสกุล = '' (แถวไม่ผ่านกติกานำเข้าเอง) */
export function splitThaiName(full: string): { first: string; last: string } {
  const parts = full.replace(TITLES, '').trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? '', last: parts.slice(1).join(' ') };
}

const SEX: Record<string, string> = { m: 'ชาย', male: 'ชาย', ชาย: 'ชาย', f: 'หญิง', female: 'หญิง', หญิง: 'หญิง' };

export type BoxImportRow = {
  first_name: string;
  last_name: string;
  phone: string;
  age: number | '';
  gender: string;
  position_interest: string;
};

/** แถวนำเข้า (คีย์ = `IMPORT_COLUMNS[].key`) · ตำแหน่งที่สนใจ = ชื่อกล่อง (บททักทายถามตำแหน่งนี้) */
export function laneMatchToImportRow(m: Pick<RecruitLaneMatch, 'full_name' | 'phone_number' | 'age' | 'sex'>, boxLabel: string): BoxImportRow {
  const { first, last } = splitThaiName(m.full_name ?? '');
  return {
    first_name: first,
    last_name: last,
    phone: (m.phone_number ?? '').trim(),
    age: typeof m.age === 'number' && m.age > 0 ? m.age : '',
    gender: SEX[(m.sex ?? '').trim().toLowerCase()] ?? '',
    position_interest: boxLabel,
  };
}

/** ช่องทางของใบตามกองที่ค้นเจอ — iRecruit = "iRecruit" (ตามช่องทางหน้าภาพรวม) · ผู้สมัครเดิม = "So Recruit" */
export const BOX_LANE_CHANNEL: Record<RecruitLaneMatch['source'], string> = {
  irecruit: 'iRecruit',
  so_recruit: 'So Recruit',
  checklist: 'So Recruit',
  declined: 'So Recruit',
};
