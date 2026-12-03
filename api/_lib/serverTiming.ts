/**
 * จับเวลาทีละขั้นของเส้น API แล้วส่งเป็นหัว `Server-Timing` (เปิดดูในแท็บ Network ของเบราว์เซอร์ได้)
 * 3 ธ.ค. 2569 หน้าผู้สมัครช้า — ต้องรู้ว่าเวลาไปอยู่ขั้นไหนบนเครื่องจริง ไม่เดา
 */
export function serverTimer() {
  let last = Date.now();
  const start = last;
  const marks: Array<[string, number]> = [];
  return {
    mark(name: string) {
      const now = Date.now();
      marks.push([name, now - last]);
      last = now;
    },
    header(): string {
      return [...marks, ['total', Date.now() - start] as [string, number]]
        .map(([n, ms]) => `${n.replace(/[^a-z0-9_]/gi, '_')};dur=${ms}`)
        .join(', ');
    },
  };
}
