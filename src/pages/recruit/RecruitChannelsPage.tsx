import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, LoaderCircle, Pencil, Plus, Search, Trash2, X } from 'lucide-react';

import PageHeader from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { friendlyErrorText } from '@/lib/friendlyError';
import { TONE } from '@/lib/designTokens';
import { useRolePermissions } from '@/contexts/RolePermissionsContext';
import {
  createRecruitChannel,
  deleteRecruitChannel,
  fetchRecruitChannelRootsPage,
  fetchRecruitChannelSecondary,
  updateRecruitChannel,
} from '@/lib/recruitPostingsApi';
import type { RecruitChannel } from '@/lib/recruitPostings';
import { fetchResponsibleNames } from '@/lib/applicationImportApi';
import {
  CHANNEL_ADMIN_PAGE_SIZE,
  CHANNEL_ADMIN_VIEW_LABEL,
  channelBulkDeleteSummary,
  channelDeleteWarning,
  channelNameChanged,
  channelNameError,
  channelPageCount,
  channelPageOffset,
  channelRangeLabel,
  clampChannelPage,
  type ChannelAdminView,
} from '@/lib/recruitChannelAdmin';

/**
 * หน้าจัดช่องทางรับสมัคร (แทนป๊อปอัป "ช่องทาง" เดิมบนบอร์ด — เจ้าของเคาะ 19 ส.ค. 2569)
 *
 * ⚠️ **ห้ามโหลดทั้งก้อน** — ของจริงที่ยกมาจาก iRecruit มีช่องทางหลัก 43 · ช่องทางรอง 4,345
 * (พ่อชื่อ "Facebook Group" ตัวเดียวมีลูก 4,187) ทุกตารางจึงค้นหา+แบ่งหน้าที่เซิร์ฟเวอร์
 * ยกเว้น dropdown เลือกช่องทางหลัก ที่โหลดพ่อ 43 ตัวครั้งเดียวแล้วกรองในเครื่อง
 * (ท่าเดียวกับ ChannelPicker — 43 แถวเบาพอ และทำให้พิมพ์แล้วกรองทันทีไม่ต้องรอเน็ต)
 *
 * ⚠️ กฎชื่อซ้ำมีสองแบบ (migration 075) — แถวที่ยกมา (`source='irecruit'`) ชื่อซ้ำกันได้จริง
 * ส่วนแถวที่คนคีย์เองยังกันซ้ำด้วย `recruit_channels_manual_parent_name_idx`
 * เพิ่มจากหน้านี้ = ของคนคีย์เอง จึงเจอ "มีช่องทางชื่อนี้อยู่แล้ว" ได้ ทั้งที่ตาเห็นชื่อซ้ำในตาราง
 */

const fieldCls =
  'w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-primary/30';

const VIEWS: ChannelAdminView[] = ['roots', 'children'];
/** ค่าในตัวเลือกย้าย = เป็นช่องทางหลัก (Select ของ shadcn ใช้ค่าว่างไม่ได้) */
const ROOT_VALUE = '__root__';
/** ค่าในช่องคนนำเข้าเมื่อยังไม่ตั้ง (Select ของ shadcn ใช้ค่าว่างไม่ได้) */
const NO_IMPORTER = '__no_importer__';

/** dropdown เลือกช่องทางหลัก ที่พิมพ์ค้นได้ — ใช้ทั้งตอนกรองและตอนเพิ่มช่องทางรอง */
const ParentSelect: React.FC<{
  roots: RecruitChannel[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  /** ให้เลือก "ทุกช่องทางหลัก" ได้ (ใช้ตอนกรอง ไม่ใช้ตอนเพิ่ม) */
  allowAll?: boolean;
}> = ({ roots, value, onChange, placeholder, allowAll = false }) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  const picked = roots.find((r) => r.id === value) ?? null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const term = query.trim().toLowerCase();
  const shown = term ? roots.filter((r) => r.name.toLowerCase().includes(term)) : roots;

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => {
          setQuery('');
          setOpen((v) => !v);
        }}
        className={cn(fieldCls, 'flex items-center justify-between gap-2 text-left')}
      >
        <span className={cn('truncate', picked ? 'text-foreground' : 'text-muted-foreground/70')}>
          {picked ? picked.name : placeholder}
        </span>
        <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>

      {open ? (
        <div className="absolute z-30 mt-1 w-full rounded-xl border border-border bg-background p-1.5 shadow-lg">
          <div className="relative mb-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="พิมพ์ค้นช่องทางหลัก"
              className="w-full rounded-lg border border-border bg-background py-1.5 pl-8 pr-2 text-xs"
            />
          </div>
          <div className="max-h-56 space-y-0.5 overflow-y-auto">
            {allowAll ? (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs text-muted-foreground hover:bg-secondary"
              >
                ทุกช่องทางหลัก
              </button>
            ) : null}
            {shown.length === 0 ? (
              <p className="px-2.5 py-1.5 text-xs text-muted-foreground">ไม่เจอช่องทางหลักที่ตรงกับคำค้น</p>
            ) : (
              shown.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    onChange(r.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-xs',
                    r.id === value
                      ? 'bg-primary/10 font-medium text-primary'
                      : 'text-muted-foreground hover:bg-secondary',
                  )}
                >
                  {r.name}
                  {r.isActive ? '' : ' (ปิดใช้งาน)'}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};

const RecruitChannelsPage: React.FC = () => {
  const { isFunctionEnabled } = useRolePermissions();
  /**
   * 🔴 ใช้สิทธิ์ของ "จัดการช่องทาง" ไม่ใช่ของ "ประกาศรับสมัคร" (เจ้าของสั่ง 2 ก.ย. 2569)
   * — staff เข้าถึงช่องทางหลัก/รองได้ แต่การปล่อยประกาศยังกั้นที่หัวหน้างานเหมือนเดิม
   */
  const canManage = isFunctionEnabled('recruit_channels_manage');

  const [view, setView] = useState<ChannelAdminView>('roots');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [parentFilter, setParentFilter] = useState('');
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<RecruitChannel[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<{ roots: number; children: number }>({ roots: 0, children: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  /** รายการโหลดล้ม — QA 17 ต.ค. 2569: เดิมยังกด "เพิ่ม" ได้ และตารางบอกว่ายังไม่มีช่องทาง */
  const [listFailed, setListFailed] = useState(false);
  const [okMsg, setOkMsg] = useState('');

  /** พ่อทั้ง 43 ตัวสำหรับ dropdown — โหลดครั้งเดียว รีเฟรชเมื่อรายการพ่อเปลี่ยน */
  const [roots, setRoots] = useState<RecruitChannel[]>([]);

  const [newName, setNewName] = useState('');
  const [newParent, setNewParent] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  /**
   * คนนำเข้าตามช่องทาง (เจ้าของ 2 ธ.ค. 2569 "ให้เป็นว่านไปถ้ามาจาก Tiktok live แต่ถ้ามาจาก line broadcast ให้เป็นเจมส์")
   * ใช้กับผู้สมัครที่มาเองไม่มีคนกด (TikTok Live · LINE Broadcast · สมัครเองหน้าเว็บ) · รายชื่อ = ทีม Online ชุดเดียวกับที่เคยเลือกตอนนำเข้า
   */
  const [importers, setImporters] = useState<Array<{ id: string; name: string; label?: string }>>([]);
  useEffect(() => {
    void fetchResponsibleNames('online')
      .then(setImporters)
      .catch(() => setImporters([]));
  }, []);
  /**
   * เลือกหลายแถวแล้วลบทีเดียว (เจ้าของ 7 ต.ค. 2569: *"ทำให้เลือกมี Checkbox และ ลบทีละหลายๆรายการได้"*)
   * เก็บทั้งแถว (ไม่ใช่แค่ id) — ต้องรู้จำนวนช่องทางรองของแต่ละพ่อตอนสรุปก่อนลบ · เลือกข้ามหน้าได้ · เปลี่ยนแท็บ/คำค้น = ล้าง
   */
  const [selected, setSelected] = useState<Map<string, RecruitChannel>>(() => new Map());
  const [bulkAsk, setBulkAsk] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  /** ลำดับคำขอ — คำตอบที่มาช้ากว่าคำขอใหม่ต้องถูกทิ้ง ไม่งั้นผลเก่าทับผลใหม่ */
  const seqRef = useRef(0);

  const flash = (msg: string) => {
    setOkMsg(msg);
    window.setTimeout(() => setOkMsg(''), 2500);
  };

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  // เปลี่ยนคำค้น/มุมมอง/ตัวกรองพ่อ = กลับหน้าแรกเสมอ (ไม่งั้นค้างหน้า 7 ของผลเก่า)
  useEffect(() => {
    setPage(1);
    setSelected(new Map());
  }, [debounced, view, parentFilter]);

  /**
   * โหลดพ่อทั้งชุดสำหรับ dropdown + เลขรวมของทั้งสองแท็บ
   * ⚠️ เลขบนแท็บ "ช่องทางรอง" ต้องถูกตั้งแต่เปิดหน้า ไม่ใช่รอให้กดเข้าไปดูก่อน
   * (ขอแค่ limit=1 — เอาแต่ `total` ไม่ต้องลากแถวมา 4,345 ตัว)
   */
  const loadRoots = useCallback(async () => {
    try {
      // พ่อมี 43 ตัว — ขอเผื่อไว้ 200 (เพดานของ API) พอสำหรับ dropdown ทั้งชุด
      const [rootRes, childRes] = await Promise.all([
        fetchRecruitChannelRootsPage({ includeInactive: true, limit: 200 }),
        fetchRecruitChannelSecondary({ includeInactive: true, limit: 1 }),
      ]);
      setRoots(rootRes.items);
      setCounts({ roots: rootRes.total, children: childRes.total });
    } catch {
      setRoots([]);
    }
  }, []);

  const load = useCallback(async () => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setLoading(true);
    try {
      const common = {
        includeInactive: true,
        limit: CHANNEL_ADMIN_PAGE_SIZE,
        offset: channelPageOffset(page),
        q: debounced || undefined,
      };
      const res =
        view === 'roots'
          ? await fetchRecruitChannelRootsPage(common)
          : await fetchRecruitChannelSecondary({ ...common, parentId: parentFilter || null });
      if (seqRef.current !== seq) return;
      setRows(res.items);
      setTotal(res.total);
      setError('');
      setListFailed(false);
      // จำนวนรวมของแท็บ — อัปเดตเฉพาะตอนไม่ได้กรอง ไม่งั้นเลขบนแท็บกลายเป็นจำนวนผลค้น
      if (!debounced && (view === 'roots' || !parentFilter)) {
        setCounts((c) => ({ ...c, [view]: res.total }));
      }
    } catch (e) {
      if (seqRef.current !== seq) return;
      setRows([]);
      setTotal(0);
      setListFailed(true);
      setError(friendlyErrorText(e, 'โหลดช่องทางไม่สำเร็จ'));
    } finally {
      if (seqRef.current === seq) setLoading(false);
    }
  }, [view, page, debounced, parentFilter]);

  useEffect(() => {
    void loadRoots();
  }, [loadRoots]);

  useEffect(() => {
    void load();
  }, [load]);

  // ลบจนหน้าท้ายว่าง → เด้งกลับหน้าที่ยังมีของ (ไม่ปล่อยให้ค้างหน้าเปล่า)
  useEffect(() => {
    const clamped = clampChannelPage(page, total);
    if (clamped !== page) setPage(clamped);
  }, [page, total]);

  const pageCount = channelPageCount(total);

  const tabs = useMemo(
    () =>
      VIEWS.map((v) => ({
        key: v,
        label: CHANNEL_ADMIN_VIEW_LABEL[v],
        count: counts[v],
      })),
    [counts],
  );

  const onAdd = async () => {
    const nameErr = channelNameError(newName);
    if (nameErr) {
      setError(nameErr);
      return;
    }
    if (view === 'children' && !newParent) {
      setError('เลือกช่องทางหลักก่อน');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await createRecruitChannel({
        name: newName.trim(),
        parentId: view === 'children' ? newParent : null,
      });
      setNewName('');
      await Promise.all([load(), loadRoots()]);
      flash('เพิ่มช่องทางแล้ว');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'เพิ่มช่องทางไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const onSaveName = async (row: RecruitChannel) => {
    const nameErr = channelNameError(editName);
    if (nameErr) {
      setError(nameErr);
      return;
    }
    if (!channelNameChanged(row.name, editName)) {
      setEditingId(null);
      return;
    }
    setBusyId(row.id);
    setError('');
    try {
      await updateRecruitChannel(row.id, { name: editName.trim() });
      setEditingId(null);
      await Promise.all([load(), loadRoots()]);
      flash('แก้ชื่อแล้ว');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'แก้ชื่อไม่สำเร็จ');
    } finally {
      setBusyId(null);
    }
  };

  /** ย้ายไปอยู่ใต้ช่องทางหลัก / ตั้งเป็นช่องทางหลัก (เจ้าของ 28 ต.ค. 2569 จัดเหลือ 4 หลัก) */
  const onMove = async (row: RecruitChannel, parentId: string | null) => {
    if ((row.parentId ?? null) === parentId) return;
    setBusyId(row.id);
    setError('');
    try {
      await updateRecruitChannel(row.id, { parentId });
      await Promise.all([load(), loadRoots()]);
      flash(parentId ? `ย้ายไปอยู่ใต้ ${roots.find((r) => r.id === parentId)?.name ?? 'ช่องทางหลัก'} แล้ว` : 'ตั้งเป็นช่องทางหลักแล้ว');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ย้ายไม่สำเร็จ');
    } finally {
      setBusyId(null);
    }
  };

  const onSetImporter = async (row: RecruitChannel, userId: string | null) => {
    setBusyId(row.id);
    setError('');
    try {
      await updateRecruitChannel(row.id, { defaultImporterUserId: userId });
      await load();
      flash('บันทึกคนนำเข้าแล้ว');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setBusyId(null);
    }
  };

  const onToggleActive = async (row: RecruitChannel) => {
    setBusyId(row.id);
    setError('');
    try {
      await updateRecruitChannel(row.id, { isActive: !row.isActive });
      await Promise.all([load(), loadRoots()]);
      flash(row.isActive ? 'ปิดใช้งานแล้ว' : 'เปิดใช้งานแล้ว');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setBusyId(null);
    }
  };

  /** ลบทีละแถว — ยืนยันด้วย AlertDialog แบบเดียวกับลบหลายแถว (เดิมใช้กล่องของเบราว์เซอร์ · QA 17 ต.ค. 2569) */
  const [deleteAsk, setDeleteAsk] = useState<RecruitChannel | null>(null);
  const onDelete = async (row: RecruitChannel) => {
    // 🔴 FK เป็น cascade — ลบพ่อคือลบลูกทั้งกอง ต้องให้เห็นจำนวนก่อนเสมอ (ข้อความอยู่ในป๊อปยืนยัน)
    setDeleteAsk(null);
    setBusyId(row.id);
    setError('');
    try {
      await deleteRecruitChannel(row.id);
      await Promise.all([load(), loadRoots()]);
      flash('ลบแล้ว');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ลบไม่สำเร็จ');
    } finally {
      setBusyId(null);
    }
  };

  const toggleRow = (row: RecruitChannel, on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (on) next.set(row.id, row);
      else next.delete(row.id);
      return next;
    });
  const pageAllOn = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const pageSomeOn = rows.some((r) => selected.has(r.id));
  const togglePage = (on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      for (const r of rows) {
        if (on) next.set(r.id, r);
        else next.delete(r.id);
      }
      return next;
    });
  const bulk = channelBulkDeleteSummary([...selected.values()]);

  /** ลบทีละตัวตามลำดับ (API ลบได้ทีละ id) · บางตัวล้ม = บอกจำนวนที่ล้ม ตัวที่ลบได้ก็ลบไปแล้ว */
  const onBulkDelete = async () => {
    const list = [...selected.values()];
    setBulkBusy(true);
    setError('');
    let failed = 0;
    let lastError = '';
    for (const row of list) {
      try {
        await deleteRecruitChannel(row.id);
      } catch (e) {
        failed += 1;
        lastError = e instanceof Error ? e.message : 'ลบไม่สำเร็จ';
      }
    }
    setBulkBusy(false);
    setBulkAsk(false);
    setSelected(new Map());
    await Promise.all([load(), loadRoots()]);
    if (failed > 0) setError(`ลบไม่สำเร็จ ${failed.toLocaleString('th-TH')} รายการ (${lastError})`);
    if (list.length - failed > 0) flash(`ลบแล้ว ${(list.length - failed).toLocaleString('th-TH')} รายการ`);
  };

  if (!canManage) {
    return (
      <div className="min-h-screen">
        <PageHeader title="จัดช่องทางรับสมัคร" backPath="/jobs/board" />
        <div className="px-4 pb-10 md:px-6">
          <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            บัญชีนี้ยังไม่ได้เปิดสิทธิ์จัดการช่องทางรับสมัคร
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <PageHeader
        title="จัดช่องทางรับสมัคร"
        subtitle=""
        backPath="/jobs/board"
      />

      <div className="space-y-3 px-4 pb-16 md:px-6">
        {/* สลับมุมมอง */}
        <div className="overflow-x-auto pb-1">
          <div className="inline-flex w-max gap-1 rounded-full bg-slate-100 p-1 dark:bg-slate-800/70">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setView(t.key)}
                className={cn(
                  'flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm transition-colors',
                  view === t.key
                    ? 'bg-white font-medium text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200',
                )}
              >
                {t.label}
                <span
                  className={cn(
                    'rounded-full px-1.5 text-xs tabular-nums',
                    view === t.key ? 'bg-primary/10 text-primary' : 'bg-slate-200/70 dark:bg-slate-700/70',
                  )}
                >
                  {t.count.toLocaleString('th-TH')}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* เพิ่มช่องทาง */}
        <div className="rounded-2xl border border-border bg-card p-3 shadow-sm dark:bg-slate-900">
          <p className="mb-2 text-xs font-medium text-foreground">
            เพิ่ม{CHANNEL_ADMIN_VIEW_LABEL[view]}
          </p>
          <div className="flex flex-col gap-2 md:flex-row">
            {view === 'children' ? (
              <div className="md:w-64">
                <ParentSelect
                  roots={roots}
                  value={newParent}
                  onChange={setNewParent}
                  placeholder="เลือกช่องทางหลัก…"
                />
              </div>
            ) : null}
            <input
              className={fieldCls}
              placeholder={view === 'roots' ? 'ชื่อช่องทางหลัก เช่น Facebook' : 'ชื่อช่องทางรอง เช่น กลุ่มหางานนนทบุรี'}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void onAdd();
                }
              }}
            />
            <button
              type="button"
              onClick={() => void onAdd()}
              disabled={saving || listFailed}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
            >
              {saving ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              เพิ่ม
            </button>
          </div>
        </div>

        {/* ค้นหา + กรองพ่อ */}
        <div className="flex flex-col gap-2 md:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className={cn(fieldCls, 'pl-9')}
              placeholder={
                view === 'roots' ? 'ค้นชื่อช่องทางหลัก' : 'ค้นชื่อช่องทางรอง หรือชื่อช่องทางหลัก'
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="ล้างคำค้น"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-secondary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          {view === 'children' ? (
            <div className="md:w-64">
              <ParentSelect
                roots={roots}
                value={parentFilter}
                onChange={setParentFilter}
                placeholder="ทุกช่องทางหลัก"
                allowAll
              />
            </div>
          ) : null}
        </div>

        {error ? (
          <p className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        ) : null}
        {okMsg ? (
          <p className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            {okMsg}
          </p>
        ) : null}

        {/* ตาราง */}
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm dark:bg-slate-900">
          {loading ? (
            <p className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
              <LoaderCircle className="h-4 w-4 animate-spin" /> กำลังโหลด…
            </p>
          ) : rows.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">
              {listFailed ? 'โหลดไม่สำเร็จ' : debounced ? 'ไม่เจอช่องทางที่ตรงกับคำค้น' : 'ยังไม่มีช่องทางในมุมมองนี้'}
            </p>
          ) : (
            <>
            {/* เลือกทั้งหน้า + ลบที่เลือก (7 ต.ค. 2569) */}
            <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-2" data-testid="channel-bulk-bar">
              {/* min-h-7 = สูงเท่าปุ่ม "ลบที่เลือก" ที่โผล่ตอนติ๊ก — แถวไม่สูงขึ้น ช่องติ๊กไม่เลื่อน (11 พ.ย. 2569) */}
              <label className="flex min-h-7 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <Checkbox
                  checked={pageAllOn ? true : pageSomeOn ? 'indeterminate' : false}
                  onCheckedChange={(v) => togglePage(v === true)}
                  aria-label="เลือกทั้งหน้านี้"
                />
                เลือกทั้งหน้านี้
              </label>
              {selected.size > 0 ? (
                <>
                  <span className="text-xs tabular-nums text-foreground">เลือกแล้ว {selected.size.toLocaleString('th-TH')}</span>
                  <Button type="button" size="xs" variant="destructive" disabled={bulkBusy} onClick={() => setBulkAsk(true)}>
                    <Trash2 aria-hidden />
                    ลบที่เลือก
                  </Button>
                  <Button type="button" size="xs" variant="ghost" disabled={bulkBusy} onClick={() => setSelected(new Map())}>
                    ยกเลิกที่เลือก
                  </Button>
                </>
              ) : null}
            </div>
            <ul className="divide-y divide-border">
              {rows.map((row) => (
                // มือถือ: ปุ่มลงบรรทัดใต้ชื่อ ชื่อช่องทางไม่ถูกบีบเหลือตัวเดียว (QA 19 ต.ค. 2569)
                <li key={row.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <Checkbox
                    checked={selected.has(row.id)}
                    onCheckedChange={(v) => toggleRow(row, v === true)}
                    disabled={bulkBusy}
                    aria-label={`เลือก ${row.name}`}
                  />
                  <div className="min-w-0 flex-1">
                    {editingId === row.id ? (
                      <div className="flex gap-2">
                        <input
                          autoFocus
                          className={cn(fieldCls, 'py-1.5')}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void onSaveName(row);
                            }
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                        />
                        <Button type="button" size="sm" className="shrink-0" onClick={() => void onSaveName(row)}>
                          บันทึก
                        </Button>
                        <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => setEditingId(null)}>
                          ยกเลิก
                        </Button>
                      </div>
                    ) : (
                      <>
                        <p className="truncate text-sm font-medium text-foreground">
                          {row.name}
                          {row.isActive ? null : (
                            // ป้ายสถานะ "ปิดอยู่" — ไม่ใช้คำเดียวกับปุ่ม "ปิดใช้งาน" (QA 17 ต.ค. 2569)
                            <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                              ปิดอยู่
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {view === 'roots'
                            ? `ช่องทางรอง ${(row.childCount ?? 0).toLocaleString('th-TH')} ช่อง`
                            : `อยู่ใต้ ${row.parentName ?? '—'}`}
                        </p>
                      </>
                    )}
                  </div>

                  {editingId === row.id ? null : (
                    <div className="flex shrink-0 items-center gap-1 max-sm:basis-full max-sm:justify-end">
                      {busyId === row.id ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                      ) : null}
                      {/* ปุ่มมีคำทุกปุ่ม + shadcn Button (QA 17 ต.ค. 2569: เดิมไอคอนเปล่า 52 ปุ่ม) */}
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-label={`แก้ชื่อ ${row.name}`}
                        onClick={() => {
                          setEditingId(row.id);
                          setEditName(row.name);
                        }}
                      >
                        <Pencil aria-hidden /> แก้ชื่อ
                      </Button>
                      <Select
                        value={row.parentId ?? ROOT_VALUE}
                        onValueChange={(v) => void onMove(row, v === ROOT_VALUE ? null : v)}
                        disabled={busyId === row.id || (!row.parentId && (row.childCount ?? 0) > 0)}
                      >
                        <SelectTrigger className="h-7 w-40 text-xs" aria-label={`ย้าย ${row.name} ไปอยู่ใต้`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={ROOT_VALUE}>เป็นช่องทางหลัก</SelectItem>
                          {roots
                            .filter((r) => r.id !== row.id)
                            .map((r) => (
                              <SelectItem key={r.id} value={r.id}>
                                อยู่ใต้ {r.name}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={row.defaultImporterUserId ?? NO_IMPORTER}
                        onValueChange={(v) => void onSetImporter(row, v === NO_IMPORTER ? null : v)}
                        disabled={busyId === row.id}
                      >
                        <SelectTrigger className="h-7 w-40 text-xs" aria-label={`คนนำเข้าของ ${row.name}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_IMPORTER}>คนนำเข้า: ไม่ตั้ง</SelectItem>
                          {/* ชื่อที่ตั้งไว้แต่ไม่อยู่ในทีม Online แล้ว ยังต้องโชว์ ไม่งั้นช่องว่างเปล่า */}
                          {row.defaultImporterUserId && !importers.some((u) => u.id === row.defaultImporterUserId) ? (
                            <SelectItem value={row.defaultImporterUserId}>คนนำเข้า: {row.defaultImporterName ?? '—'}</SelectItem>
                          ) : null}
                          {importers.map((u) => (
                            <SelectItem key={u.id} value={u.id}>
                              คนนำเข้า: {u.label ?? u.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button type="button" size="xs" variant="outline" onClick={() => void onToggleActive(row)}>
                        {row.isActive ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-label={`ลบ ${row.name}`}
                        className={TONE.danger.value}
                        onClick={() => setDeleteAsk(row)}
                      >
                        <Trash2 aria-hidden /> ลบ
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            </>
          )}
        </div>

        <AlertDialog open={deleteAsk !== null} onOpenChange={(v) => !v && setDeleteAsk(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>ลบ {deleteAsk?.name}</AlertDialogTitle>
              <AlertDialogDescription>{deleteAsk ? channelDeleteWarning(deleteAsk) : ''}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  if (deleteAsk) void onDelete(deleteAsk);
                }}
              >
                ลบ
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={bulkAsk} onOpenChange={(v) => !bulkBusy && setBulkAsk(v)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{bulk.title}</AlertDialogTitle>
              <AlertDialogDescription>{bulk.detail}</AlertDialogDescription>
            </AlertDialogHeader>
            <ul className="max-h-40 space-y-0.5 overflow-y-auto text-sm text-foreground" data-testid="channel-bulk-list">
              {[...selected.values()].slice(0, 8).map((r) => (
                <li key={r.id} className="truncate">
                  {r.name}
                  {r.childCount ? (
                    <span className="text-muted-foreground"> · ช่องทางรอง {r.childCount.toLocaleString('th-TH')}</span>
                  ) : null}
                </li>
              ))}
              {selected.size > 8 ? (
                <li className="text-muted-foreground">และอีก {(selected.size - 8).toLocaleString('th-TH')} รายการ</li>
              ) : null}
            </ul>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={bulkBusy}>ยกเลิก</AlertDialogCancel>
              <AlertDialogAction
                disabled={bulkBusy}
                onClick={(e) => {
                  e.preventDefault();
                  void onBulkDelete();
                }}
              >
                {bulkBusy ? 'กำลังลบ…' : `ลบ ${bulk.count.toLocaleString('th-TH')} ช่องทาง`}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* แบ่งหน้า */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {channelRangeLabel(page, total, rows.length)}
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              aria-label="หน้าก่อนหน้า"
              className="rounded-full border border-border p-1.5 text-muted-foreground disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 text-xs tabular-nums text-muted-foreground">
              หน้า {page.toLocaleString('th-TH')}/{pageCount.toLocaleString('th-TH')}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              disabled={page >= pageCount}
              aria-label="หน้าถัดไป"
              className="rounded-full border border-border p-1.5 text-muted-foreground disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default RecruitChannelsPage;
