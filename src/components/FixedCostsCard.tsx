import { useEffect, useMemo, useState } from 'react';
import { Building2, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type { FixedCostItem, StoreSnapshot } from '../types/pos';
import {
  buildDefaultFixedCostsForMonth,
  computeMonthlyPayrollSummary,
  getMonthKeyFromTimestamp,
} from '../utils/posFeatureMath';
import { formatVnd, generateId } from '../utils/posMath';

interface FixedCostsCardProps {
  snapshot: StoreSnapshot;
  monthKey?: string;
  onMonthKeyChange?: (nextMonthKey: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function FixedCostsCard({
  snapshot,
  monthKey: controlledMonthKey,
  onMonthKeyChange,
  onNotify,
}: FixedCostsCardProps) {
  const [internalMonthKey, setInternalMonthKey] = useState(() =>
    getMonthKeyFromTimestamp(Date.now())
  );
  const monthKey = controlledMonthKey || internalMonthKey;

  const [draftItems, setDraftItems] = useState<FixedCostItem[]>([]);
  const [saving, setSaving] = useState(false);

  const payrollSummary = useMemo(
    () =>
      computeMonthlyPayrollSummary(snapshot.staff, snapshot.timeLogs || [], monthKey),
    [snapshot.staff, snapshot.timeLogs, monthKey]
  );

  // Sync draft when monthKey or saved fixedCosts changes
  useEffect(() => {
    const built = buildDefaultFixedCostsForMonth(
      snapshot.store.id,
      monthKey,
      snapshot.fixedCosts || []
    );
    setDraftItems(built);
  }, [snapshot.store.id, snapshot.fixedCosts, monthKey]);

  const totalFixedCosts = useMemo(
    () => draftItems.reduce((s, item) => s + Math.max(0, Number(item.amount) || 0), 0),
    [draftItems]
  );

  function handleMonthChange(next: string) {
    if (onMonthKeyChange) onMonthKeyChange(next);
    else setInternalMonthKey(next);
  }

  function handleAmountChange(id: string, rawVal: string) {
    const clean = Math.max(0, Number(rawVal.replace(/[^\d]/g, '')) || 0);
    setDraftItems((prev) =>
      prev.map((c) => (c.id === id ? { ...c, amount: clean } : c))
    );
  }

  function handleNameChange(id: string, name: string) {
    setDraftItems((prev) => prev.map((c) => (c.id === id ? { ...c, name } : c)));
  }

  function handleAddOtherCost() {
    setDraftItems((prev) => [
      ...prev,
      {
        id: generateId('opex'),
        storeId: snapshot.store.id,
        monthKey,
        name: 'Chi phí cố định khác',
        category: 'other',
        amount: 0,
        updatedAt: Date.now(),
      },
    ]);
  }

  function handleRemoveRow(id: string) {
    setDraftItems((prev) => prev.filter((c) => c.id !== id));
  }

  function handlePullFromPayroll(targetId: string) {
    const pay = payrollSummary.totalPayroll;
    setDraftItems((prev) =>
      prev.map((c) =>
        c.id === targetId
          ? {
              ...c,
              amount: pay,
              note: `Đồng bộ tự động từ Bảng lương tháng ${monthKey} (${payrollSummary.totalShifts} ca)`,
            }
          : c
      )
    );
    onNotify(
      'info',
      `Đã lấy tổng lương tạm tính tháng ${monthKey}: ${formatVnd(pay)}. Bấm Lưu để áp dụng.`
    );
  }

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      const cleaned = draftItems
        .map((c) => ({
          ...c,
          name: c.name.trim() || 'Chi phí cố định',
          amount: Math.max(0, Math.round(Number(c.amount) || 0)),
        }))
        .filter((c) => c.name.length > 0);
      await dopiBackend.saveFixedCostsForMonth(snapshot.store.id, monthKey, cleaned);
      onNotify('success', `Đã lưu Chi phí cố định (OPEX) tháng ${monthKey}.`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Không thể lưu chi phí cố định.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="h-9 w-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Building2 className="w-4.5 h-4.5" />
          </span>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Chi phí cố định tháng (OPEX)
            </h3>
            <p className="text-xs text-slate-500">
              Quản lý mặt bằng, điện nước, quỹ lương để tính Lợi nhuận ròng &amp; Điểm hòa vốn
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            type="month"
            value={monthKey}
            onChange={(e) => handleMonthChange(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-3.5 py-2 text-xs font-semibold shadow-2xs whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span>{saving ? 'Đang lưu...' : 'Lưu OPEX'}</span>
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {draftItems.map((item) => {
          const isPayroll = item.category === 'payroll';
          return (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center gap-2"
            >
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  value={item.name}
                  onChange={(e) => handleNameChange(item.id, e.target.value)}
                  className="w-full bg-transparent text-xs sm:text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-400 rounded-lg px-1.5 py-0.5"
                />
                {isPayroll && (
                  <button
                    type="button"
                    onClick={() => handlePullFromPayroll(item.id)}
                    className="mt-1 ml-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Lấy tự động từ Bảng lương ({formatVnd(payrollSummary.totalPayroll)})
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="relative flex-1 sm:w-44">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={item.amount > 0 ? item.amount.toLocaleString('vi-VN') : ''}
                    onChange={(e) => handleAmountChange(item.id, e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl border border-slate-200 bg-white pl-3 pr-8 py-1.5 text-right text-sm font-bold text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-semibold">
                    đ
                  </span>
                </div>

                {item.category === 'other' && (
                  <button
                    type="button"
                    onClick={() => handleRemoveRow(item.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    title="Xóa khoản chi"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleAddOtherCost}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700"
        >
          <Plus className="w-3.5 h-3.5" />
          Thêm khoản chi cố định khác
        </button>

        <div className="text-sm text-slate-700">
          Tổng chi phí cố định tháng {monthKey}:{' '}
          <strong className="text-base font-extrabold text-slate-900 tabular-nums">
            {formatVnd(totalFixedCosts)}
          </strong>
        </div>
      </div>
    </div>
  );
}
