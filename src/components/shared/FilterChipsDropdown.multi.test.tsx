// @vitest-environment jsdom
/**
 * ตัวเลือกกล่องเลือกได้หลายอัน (เจ้าของ 2 ธ.ค. 2569 "ทำให้เลือกหลายอันได้หน่อย" · หน้าผู้สมัคร "รายชื่อคนที่สนใจ")
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import FilterChipsDropdown from './FilterChipsDropdown';

const chips = [
  { id: 'all', label: 'รายชื่อทั้งหมด', count: 300 },
  { id: 'interested', label: 'รายชื่อคนที่สนใจ', count: 20 },
  { id: 'no_pickup', label: 'ไม่รับสาย', count: 100 },
] as const;

function setup(values: string[]) {
  const onChangeMany = vi.fn();
  render(
    <FilterChipsDropdown chips={chips} value={values[0]} onChange={() => {}} values={values} onChangeMany={onChangeMany} allId="all" ariaLabel="มุมมองผู้สมัคร" />,
  );
  return onChangeMany;
}

describe('เลือกหลายกล่อง', () => {
  it('ปุ่มบอกกล่องแรก +จำนวนที่เหลือ และรวมเลข', () => {
    setup(['interested', 'no_pickup']);
    expect(screen.getByTestId('filter-chips-dropdown').textContent).toContain('รายชื่อคนที่สนใจ +1');
    expect(screen.getByTestId('filter-chips-dropdown').textContent).toContain('120');
  });
  it('กดกล่องเพิ่ม = ติ๊กเพิ่ม · กดซ้ำ = เอาออก · กดทั้งหมด = เหลือทั้งหมด', () => {
    const change = setup(['interested']);
    fireEvent.click(screen.getByTestId('filter-chips-dropdown'));
    fireEvent.click(screen.getByRole('button', { name: /ไม่รับสาย/ }));
    expect(change).toHaveBeenLastCalledWith(['interested', 'no_pickup']);
    fireEvent.click(screen.getByRole('button', { name: /รายชื่อคนที่สนใจ/ }));
    expect(change).toHaveBeenLastCalledWith(['interested']);
    fireEvent.click(screen.getByRole('button', { name: /รายชื่อทั้งหมด/ }));
    expect(change).toHaveBeenLastCalledWith(['all']);
  });
});
