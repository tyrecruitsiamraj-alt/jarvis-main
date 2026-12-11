// @vitest-environment jsdom
/**
 * แท็บช่องทางผู้สมัคร — กดช่องทางหลักแล้วช่องทางย่อยกางใต้แถวนั้นในตารางเดียว (เจ้าของ 11 ธ.ค. 2569)
 * ข้อมูลสมมติทั้งหมด (repo public)
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { RecruitAppFact } from '@/lib/recruitOverviewTypes';

vi.mock('@/lib/homeDrillApi', () => ({ fetchHomeDrill: () => new Promise(() => {}) }));

const { default: HsChannelsTab } = await import('./HsChannelsTab');

let seq = 0;
const app = (channelLabel: string): RecruitAppFact =>
  ({
    id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
    createdAt: '2026-12-03T03:00:00Z',
    jobId: 'siamraj-sql:OPL6912001',
    bu: 'LBD',
    channelLabel,
    referralSource: null,
    calledByAi: false,
    calledByStaff: false,
    aiAnswer: null,
    aiAnswerAt: null,
    staffFirstAt: null,
  }) as unknown as RecruitAppFact;

const apps = [
  app('Facebook · Facebook Group · กลุ่มหางานขับรถตัวอย่าง'),
  app('Facebook · Facebook Group · กลุ่มหางานขับรถตัวอย่าง'),
  app('Facebook · Facebook Group'),
  app('Facebook · Facebook Ads'),
  app('Tiktok · Tiktok Live'),
];

const renderTab = () =>
  render(
    <HsChannelsTab
      {...({
        bu: null,
        dataKey: 'k1',
        apps,
        openNames: () => {},
        kpis: { apps: null },
      } as unknown as React.ComponentProps<typeof HsChannelsTab>)}
    />,
  );

afterEach(() => cleanup());

const rowNames = () =>
  within(screen.getByTestId('hs-channel-results'))
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.querySelector('td')?.textContent?.trim());

describe('ผลตามช่องทางสมัคร — กางช่องทางย่อยใต้แถว', () => {
  it('🔴 กดช่องทางหลัก = ช่องทางย่อยกางต่อใต้แถวนั้น · กดประเภทย่อย = ชื่อกลุ่มกางต่อ · กดซ้ำ = พับ', () => {
    renderTab();
    expect(rowNames()).toEqual(['ทุกช่องทาง', 'Facebook', 'Tiktok']);
    expect(screen.queryByTestId('hs-channel-sub')).toBeNull();

    fireEvent.click(screen.getByTestId('hs-channel-Facebook'));
    expect(rowNames()).toEqual(['ทุกช่องทาง', 'Facebook', 'Facebook Group', 'Facebook Ads', 'Tiktok']);

    fireEvent.click(screen.getByTestId('hs-channel-Facebook|Facebook Group'));
    expect(rowNames()).toEqual(['ทุกช่องทาง', 'Facebook', 'Facebook Group', 'กลุ่มหางานขับรถตัวอย่าง', 'ไม่ระบุชื่อ', 'Facebook Ads', 'Tiktok']);

    fireEvent.click(screen.getByTestId('hs-channel-Facebook'));
    expect(rowNames()).toEqual(['ทุกช่องทาง', 'Facebook', 'Tiktok']);
  });

  it('🔴 ตารางจังหวัด/เพศ/อายุ ขึ้นครบ · หัวตารางล็อกตอนเลื่อน', () => {
    renderTab();
    for (const k of ['home', 'gender', 'age']) {
      const box = screen.getByTestId(`hs-channel-aud-${k}`);
      expect(box.querySelector('thead')!.className).toContain('sticky');
    }
    expect(screen.getByTestId('hs-channel-results').querySelector('thead')!.className).toContain('sticky');
  });

  it('ประเภทย่อยที่ไม่มีชื่อกลุ่มเลย = ไม่มีปุ่มกาง', () => {
    renderTab();
    fireEvent.click(screen.getByTestId('hs-channel-Facebook'));
    expect(screen.queryByTestId('hs-channel-Facebook|Facebook Ads')).toBeNull();
  });
});
