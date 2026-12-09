/**
 * ข้อความประกาศที่แก้ใน Autopost ขึ้นหน้าสมัครด้วย (เจ้าของ 28 ต.ค. 2569 Choice "ข้อความที่แก้ไปโชว์บนหน้าสมัครด้วย")
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { JobRequest } from '@/types';
import JobPublicFacts from './JobPublicFacts';
import { publicPostText } from '@/lib/postText';

afterEach(cleanup);

const CAPTION = 'รับสมัครคนสวน (หน่วยงาน เรนวูด)\n💰 รายได้ 12,600++ บาท/เดือน\nสมัครเลย: https://jarvis.siamrajathanee.dev/apply/p/6x5ua6v\nมีโอที ขึ้นอยู่กับหน่วยงาน';
const job = { id: 'j1', unit_name: 'เรนวูด', public_post_text: CAPTION } as unknown as JobRequest;

describe('publicPostText', () => {
  it('ตัดบรรทัดที่มีลิงก์ · คงขึ้นบรรทัด · ว่าง = null', () => {
    expect(publicPostText(CAPTION)).toBe('รับสมัครคนสวน (หน่วยงาน เรนวูด)\n💰 รายได้ 12,600++ บาท/เดือน\nมีโอที ขึ้นอยู่กับหน่วยงาน');
    expect(publicPostText('https://x.y/apply')).toBe(null);
    expect(publicPostText(null)).toBe(null);
  });
});

describe('การ์ดหน้าสมัคร', () => {
  it('หน้าสมัคร/การ์ดตัวอย่างโชว์ข้อความที่แก้อย่างเดียว · การ์ดกล่องงานของเจ้าหน้าที่ไม่โชว์', () => {
    render(<JobPublicFacts job={job} />);
    expect(screen.getByTestId('job-public-post-text').textContent).toContain('มีโอที ขึ้นอยู่กับหน่วยงาน');
    expect(screen.getByTestId('job-public-post-text').textContent).not.toContain('https://');
    // 4 พ.ย. 2569 "เจอข้อมูลเบิ้ล" → มีข้อความที่แก้ = โชว์ข้อความอย่างเดียว ไม่มีบรรทัดของใบขอซ้อน
    expect(screen.getByTestId('job-public-facts').textContent).toBe(screen.getByTestId('job-public-post-text').textContent);
    expect(screen.queryByText('ไม่ระบุวันเวลาทำงาน')).toBeNull();
    cleanup();
    // ใบที่ไม่มีข้อความที่แก้ = บรรทัดของใบขอเหมือนเดิม
    render(<JobPublicFacts job={{ ...job, public_post_text: undefined }} />);
    expect(screen.queryByTestId('job-public-post-text')).toBeNull();
    expect(screen.getByText('ไม่ระบุวันเวลาทำงาน')).toBeTruthy();
    cleanup();
    render(<JobPublicFacts job={job} staff />);
    expect(screen.queryByTestId('job-public-post-text')).toBeNull();
  });
});

describe('เก็บกับใบขอ', () => {
  it('Autopost บันทึกเฉพาะตอนคนพิมพ์ (เปิดดูไม่เขียนฐาน) · หน้าสาธารณะส่งข้อความที่ตัดลิงก์แล้ว', () => {
    const ap = readFileSync('src/components/jobs/AutopostDialog.tsx', 'utf8');
    expect(ap).toContain('setCaptionDirty({ text: e.target.value });');
    // 8 ธ.ค. 2569 ข้อความโพสต์แยกจากการ์ด (post_text) · การ์ดเปลี่ยนเมื่อกด "แก้ในการ์ดผู้สมัครด้วย" (PostCardSync บันทึก post_caption)
    expect(ap).toContain('usePostTextSaveOnLeave(noteKey, captionDirty, onPostTextSaved)');
    expect(readFileSync('src/hooks/usePostTextSave.ts', 'utf8')).toContain('saveUnitFieldOverridesPatch(key, { post_text: pending.text })');
    expect(readFileSync('src/components/jobs/PostCardSync.tsx', 'utf8')).toContain('saveUnitFieldOverridesPatch(noteKey, { post_caption: text })');
    expect(readFileSync('api/_handlers/public/jobs.ts', 'utf8')).toContain('public_post_text: publicPostText(');
    expect(readFileSync('api/_handlers/siamraj-unit-requests.ts', 'utf8')).toContain('if (fo.post_caption) it.public_post_text = fo.post_caption;');
  });
});
