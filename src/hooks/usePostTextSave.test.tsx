/**
 * บันทึกข้อความโพสต์ (9 ธ.ค. 2569 เจ้าของ "แก้แคปชั่นแล้ว พอกดเข้ามาใหม่ข้อมูลแคปชั่นมันกลับเป็นเหมือนเดิม")
 * - เปิดดูเฉย ๆ แล้วปิด = ไม่เขียนฐาน
 * - พิมพ์แล้วปิด/สลับก่อนตัวจับเวลาของฟอร์ม = บันทึกทันทีตอนฟอร์มหายไป + บอกหน้าแม่
 * - บันทึกไปแล้ว ปิดฟอร์ม = ไม่บันทึกซ้ำ
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';

const saveUnitFieldOverridesPatch = vi.fn(async (_key: string, _patch: { post_text?: string | null }) => ({}));
vi.mock('@/lib/siamrajUnitRequestsApi', () => ({
  saveUnitFieldOverridesPatch: (key: string, patch: { post_text?: string | null }) => saveUnitFieldOverridesPatch(key, patch),
}));

const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m) } }));

import { usePostTextSaveOnLeave } from './usePostTextSave';

afterEach(() => {
  cleanup();
  saveUnitFieldOverridesPatch.mockClear();
});

describe('usePostTextSaveOnLeave', () => {
  it('เปิดดูแล้วปิด ไม่เขียนฐาน', () => {
    const { unmount } = renderHook(() => usePostTextSaveOnLeave('OPL6900001', null));
    unmount();
    expect(saveUnitFieldOverridesPatch).not.toHaveBeenCalled();
  });

  it('พิมพ์แล้วปิดก่อนครบเวลา = บันทึกตอนปิด และบอกหน้าแม่', async () => {
    const onSaved = vi.fn();
    const dirty = { text: 'รับสมัครพนักงานขับรถ (แก้แล้ว)' };
    const { unmount } = renderHook(() => usePostTextSaveOnLeave('OPL6900001', dirty, onSaved));
    unmount();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('รับสมัครพนักงานขับรถ (แก้แล้ว)'));
    expect(saveUnitFieldOverridesPatch).toHaveBeenCalledWith('OPL6900001', { post_text: 'รับสมัครพนักงานขับรถ (แก้แล้ว)' });
  });

  it('บันทึกไปแล้ว ปิดฟอร์มไม่บันทึกซ้ำ', async () => {
    const onSaved = vi.fn();
    const dirty = { text: 'ข้อความทดสอบ' };
    const { result, unmount } = renderHook(() => usePostTextSaveOnLeave('OPL6900001', dirty, onSaved));
    await result.current(dirty);
    unmount();
    expect(saveUnitFieldOverridesPatch).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('บันทึกตอนปิดล้ม = ขึ้นแจ้งเตือน ไม่กลืนเงียบ (QA 12 ธ.ค. 2569 ข้อ 14)', async () => {
    saveUnitFieldOverridesPatch.mockRejectedValueOnce(new Error('HTTP 500'));
    const onSaved = vi.fn();
    const { unmount } = renderHook(() => usePostTextSaveOnLeave('OPL6900001', { text: 'ข้อความทดสอบ' }, onSaved));
    unmount();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('บันทึกข้อความโพสต์ไม่สำเร็จ — เปิดใหม่แล้วแก้อีกครั้ง'));
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('ไม่มีคีย์ใบขอ (กล่องลอย) ไม่เขียนฐาน', () => {
    const { unmount } = renderHook(() => usePostTextSaveOnLeave(null, { text: 'x' }));
    unmount();
    expect(saveUnitFieldOverridesPatch).not.toHaveBeenCalled();
  });
});

describe('ข้อความที่เพิ่งแก้ส่งถึงฟอร์มที่เกิดใหม่', () => {
  it('ป๊อปสั่งโพสต์ถือข้อความล่าสุด แล้วส่งให้ทั้ง Autopost และโพสต์เอง', () => {
    const src = readFileSync('src/components/jobs/OrderPostButton.tsx', 'utf8');
    expect(src).toContain('job={formJob}');
    expect(src).toContain('onPostTextSaved={onFormPostTextSaved}');
    expect(src).toContain('<ManualPostPanel job={formJob} onChanged={onLinksChanged} onPostTextSaved={onFormPostTextSaved} />');
  });
  it('หน้าแม่สองที่แปะข้อความใหม่ทับใบขอ', () => {
    expect(readFileSync('src/pages/jobs/BoardPostingPage.tsx', 'utf8')).toContain(
      'onPostTextSaved={(t) => setPublicPatch((p) => ({ ...p, post_text_edited: t }))}',
    );
    expect(readFileSync('src/pages/jobs/UnitRequestTabPage.tsx', 'utf8')).toContain(
      'onPostTextSaved={(t) => setJob((j) => (j ? { ...j, post_text_edited: t } : j))}',
    );
  });
  it('ทั้งสองฟอร์มบันทึกผ่านตัวเดียวกัน', () => {
    for (const f of ['src/components/jobs/AutopostDialog.tsx', 'src/components/jobs/ManualPostPanel.tsx']) {
      const src = readFileSync(f, 'utf8');
      expect(src).toContain('usePostTextSaveOnLeave(');
      expect(src).not.toContain('saveUnitFieldOverridesPatch(');
    }
  });
});
