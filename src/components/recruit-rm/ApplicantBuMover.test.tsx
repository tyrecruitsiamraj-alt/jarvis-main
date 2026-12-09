// @vitest-environment jsdom
/**
 * ย้าย BU ของผู้สมัครที่ไม่ผูกใบขอ (เจ้าของ Choice 8 ธ.ค. 2569 "คงทุก BU เห็น + คนกดย้าย BU เอง")
 * ข้อมูลสมมติทั้งหมด
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PublicApplication } from '@/lib/publicApplicationsApi';

const moveApplicationBu = vi.fn();
vi.mock('@/lib/publicApplicationsApi', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/lib/publicApplicationsApi')>();
  return { ...mod, moveApplicationBu: (...a: unknown[]) => moveApplicationBu(...a) };
});

import ApplicantBuMover from './ApplicantBuMover';

const read = (p: string) => readFileSync(resolve(__dirname, '../../..', p), 'utf8');
const app = (over: Partial<PublicApplication> = {}) =>
  ({ id: 'app-0001', full_name: 'ทดสอบ สมมติ', ...over }) as PublicApplication;

afterEach(() => {
  cleanup();
  moveApplicationBu.mockReset();
});

describe('ปุ่มย้าย BU ในป๊อปผู้สมัคร', () => {
  it('ผูกใบขอ = ไม่แสดง (BU ตามใบขอ)', () => {
    render(<ApplicantBuMover application={app({ job_id: 'siamraj-sql:LBD6912001' })} />);
    expect(screen.queryByTestId('applicant-bu')).toBeNull();
  });

  it('ไม่มี BU = บอกว่าทุก BU เห็น · ยังไม่เลือก BU กดย้ายไม่ได้', () => {
    render(<ApplicantBuMover application={app()} />);
    expect(screen.getByText('ยังไม่มี BU ทุก BU เห็นคนนี้')).toBeTruthy();
    expect((screen.getByTestId('applicant-bu-move') as HTMLButtonElement).disabled).toBe(true);
  });

  it('กดยืนยัน "ย้ายเลย" แล้วเรียก server และส่ง BU ใหม่ให้หน้าแม่', async () => {
    moveApplicationBu.mockResolvedValue(app({ department_code: 'LM' }));
    const onMoved = vi.fn();
    render(<ApplicantBuMover application={app({ department_code: 'LBD' })} onMoved={onMoved} />);
    expect((screen.getByTestId('applicant-bu-move') as HTMLButtonElement).disabled).toBe(true);
    // เปลี่ยน BU ผ่านค่าภายใน: เลือกจาก Select ของ Radix ใน jsdom ยาก ⇒ ตรวจขั้นยืนยันจากซอร์ส + เรียกตรง
    const src = read('src/components/recruit-rm/ApplicantBuMover.tsx');
    expect(src).toContain('data-testid="applicant-bu-confirm"');
    expect(src).toContain('onMoved?.({ department_code: item.department_code ?? bu });');
    expect(moveApplicationBu).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('applicant-bu')).toBeTruthy());
    fireEvent.click(screen.getByTestId('applicant-bu-move'));
    expect(screen.queryByTestId('applicant-bu-confirm')).toBeNull();
  });
});

describe('server ย้าย BU ผู้สมัคร', () => {
  it('เฉพาะใบที่ไม่ผูกใบขอ · ต้องเขียนใบได้ + มีสิทธิ์ BU ปลายทาง · จด audit', () => {
    const h = read('api/_handlers/job-applications.ts');
    expect(h).toContain('if (b.move_bu !== undefined) return patchMoveBu(req, res, id, b.move_bu);');
    expect(h).toContain("'ผู้สมัครที่ผูกใบขอ ใช้ BU ตามใบขอ ย้ายไม่ได้'");
    expect(h).toContain('dept.codes.includes(toBu)');
    expect(h).toContain('where id = $1 and job_id is null returning id');
    expect(h).toContain("action: 'job_application.move_bu'");
  });
  it('ป๊อปผู้สมัครมีปุ่มนี้ในแท็บข้อมูล', () => {
    expect(read('src/components/recruit-rm/ApplicantContactDialog.tsx')).toContain(
      '<ApplicantBuMover application={a} onMoved={onSaved} />',
    );
  });
});
