import { useMemo, useState, type FormEvent } from 'react';
import { Banknote, BookOpen, CheckCircle2, Download, QrCode, Search, UserCheck, X } from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type { AuthSession, CustomerDebt, StoreSnapshot } from '../types/pos';
import { buildCsvContent, downloadCsvFile, formatDateTime, formatVnd } from '../utils/posMath';

interface DebtsViewProps {
  snapshot: StoreSnapshot;
  session: AuthSession;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
}

export function DebtsView({ snapshot, session, onNotify }: DebtsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'unpaid' | 'paid' | 'all'>('unpaid');
  const [search, setSearch] = useState('');
  const [collectingDebt, setCollectingDebt] = useState<CustomerDebt | null>(null);
  const [collectAmount, setCollectAmount] = useState(0);
  const [collectMethod, setCollectMethod] = useState<'cash' | 'transfer'>('cash');
  const [collectNote, setCollectNote] = useState('');
  const [busy, setBusy] = useState(false);

  const summary = useMemo(() => {
    let totalRemaining = 0;
    let totalCollected = 0;
    let unpaidCount = 0;
    const unpaidPhones = new Set<string>();

    for (const debt of snapshot.debts) {
      const remaining = Math.max(0, debt.amount - (debt.paidAmount || 0));
      totalCollected += debt.paidAmount || 0;
      if (debt.status === 'unpaid' && remaining > 0) {
        totalRemaining += remaining;
        unpaidCount += 1;
        unpaidPhones.add(debt.customerPhone || debt.customerName);
      }
    }

    return {
      totalRemaining,
      totalCollected,
      unpaidCount,
      uniqueCustomers: unpaidPhones.size,
    };
  }, [snapshot.debts]);

  const filteredDebts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.debts.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.customerName.toLowerCase().includes(q) ||
        d.customerPhone.toLowerCase().includes(q) ||
        d.orderCode.toLowerCase().includes(q) ||
        (d.note || '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.debts, statusFilter, search]);

  const openShift = snapshot.shifts.find((s) => s.status === 'open') || null;

  function openCollectModal(debt: CustomerDebt) {
    const remaining = Math.max(0, debt.amount - (debt.paidAmount || 0));
    setCollectingDebt(debt);
    setCollectAmount(remaining);
    setCollectMethod('cash');
    setCollectNote('');
  }

  async function handleCollectSubmit(e: FormEvent) {
    e.preventDefault();
    if (!collectingDebt) return;
    const remaining = Math.max(0, collectingDebt.amount - (collectingDebt.paidAmount || 0));
    const amountToCollect = Math.round(Number(collectAmount) || 0);
    if (amountToCollect <= 0) {
      onNotify('warning', 'Vui lòng nhập số tiền thu nợ hợp lệ.');
      return;
    }
    if (amountToCollect > remaining) {
      onNotify('warning', `Số tiền thu tối đa còn lại là ${formatVnd(remaining)}.`);
      return;
    }

    setBusy(true);
    try {
      const updated = await dopiBackend.collectDebt(snapshot.store.id, {
        debtId: collectingDebt.id,
        amount: amountToCollect,
        method: collectMethod,
        note: collectNote.trim() || `Thu nợ khách ${collectingDebt.customerName}`,
        actor: session,
      });
      setCollectingDebt(null);
      const methodLabel = collectMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản';
      onNotify(
        'success',
        updated.status === 'paid'
          ? `Đã tất toán công nợ cho ${collectingDebt.customerName}`
          : `Đã thu ${formatVnd(amountToCollect)} của ${collectingDebt.customerName}`,
        openShift
          ? `Ghi nhận ${methodLabel} và tự động cộng vào dòng tiền ca đang mở.`
          : `Đã ghi nhận thanh toán công nợ bằng ${methodLabel}.`
      );
    } catch (err) {
      onNotify('error', 'Không thể thu nợ', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 min-w-0">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="col-span-2 sm:col-span-1 bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Công nợ chưa thu
          </p>
          <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono text-[#E11D48] tabular-nums">
            {formatVnd(summary.totalRemaining)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {summary.unpaidCount} phiếu chưa tất toán
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Khách đang nợ
          </p>
          <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {summary.uniqueCustomers}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 truncate">Theo SĐT &amp; hóa đơn</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Tổng đã thu nợ
          </p>
          <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono text-[#059669] tabular-nums">
            {formatVnd(summary.totalCollected)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 truncate">
            {openShift ? 'Liên thông ca đang mở' : 'Tự cập nhật khi thu'}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto no-scrollbar max-w-full">
          {(
            [
              { id: 'unpaid', label: `Đang nợ (${summary.unpaidCount})` },
              { id: 'paid', label: 'Đã thu hết' },
              { id: 'all', label: 'Tất cả' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 h-8 rounded-md text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên khách, SĐT, mã đơn..."
              className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const headers = [
                'Mã đơn',
                'Bàn / Kênh',
                'Tên khách hàng',
                'Số điện thoại',
                'Tổng ghi nợ (VNĐ)',
                'Đã thu (VNĐ)',
                'Còn phải thu (VNĐ)',
                'Trạng thái',
                'Ngày ghi nợ',
                'Ghi chú',
              ];
              const rows = filteredDebts.map((d) => {
                const remaining = Math.max(0, d.amount - (d.paidAmount || 0));
                return [
                  d.orderCode,
                  d.tableName,
                  d.customerName,
                  d.customerPhone,
                  d.amount,
                  d.paidAmount || 0,
                  remaining,
                  d.status === 'paid' || remaining <= 0 ? 'Đã thu hết' : 'Đang nợ',
                  formatDateTime(d.createdAt),
                  d.note || '',
                ];
              });
              const csv = buildCsvContent(headers, rows);
              downloadCsvFile(`cong-no-${snapshot.store.storeCode || 'dopi'}.csv`, csv);
              onNotify('success', `Đã xuất ${filteredDebts.length} khoản công nợ ra Excel (.csv)`);
            }}
            className="h-10 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Xuất Excel (.csv)</span>
          </button>
        </div>
      </div>

      {/* Debts Empty State */}
      {filteredDebts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <BookOpen className="w-7 h-7 text-slate-300 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-900">
            {statusFilter === 'unpaid' ? 'Không có khoản công nợ nào chưa thu' : 'Chưa có dữ liệu công nợ phù hợp'}
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Khi khách quen chọn hình thức <strong className="text-slate-700">Ghi nợ</strong> tại màn hình Thanh toán, phiếu nợ sẽ tự động xuất hiện tại đây.
          </p>
        </div>
      ) : (
        <>
          {/* DESKTOP FINTECH TABLE */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">Khách hàng</th>
                    <th className="py-3 px-4">Hóa đơn &amp; Ghi chú</th>
                    <th className="py-3 px-4 text-right">Tổng nợ</th>
                    <th className="py-3 px-4 text-right">Đã trả</th>
                    <th className="py-3 px-4 text-right">Còn lại</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDebts.map((debt) => {
                    const remaining = Math.max(0, debt.amount - (debt.paidAmount || 0));
                    return (
                      <tr key={debt.id} className="hover:bg-slate-50/70 align-top transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-900 text-[13px]">{debt.customerName}</p>
                          <p className="font-mono text-slate-500 mt-0.5 tabular-nums">{debt.customerPhone || 'Chưa có SĐT'}</p>
                          <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">{formatDateTime(debt.createdAt)}</p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-mono font-semibold text-slate-800">
                            {debt.orderCode} · {debt.tableName}
                          </p>
                          {debt.note && <p className="text-slate-600 mt-0.5">{debt.note}</p>}
                          {debt.payments && debt.payments.length > 0 && (
                            <div className="mt-2 space-y-1 border-t border-slate-100 pt-1.5">
                              {debt.payments.map((p) => (
                                <p key={p.id} className="text-[11px] text-[#059669] tabular-nums">
                                  + {formatVnd(p.amount)} ({p.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}) ·{' '}
                                  {formatDateTime(p.collectedAt)}
                                </p>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                          {formatVnd(debt.amount)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-semibold text-[#059669] tabular-nums whitespace-nowrap">
                          {formatVnd(debt.paidAmount || 0)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                          <span className={remaining > 0 ? 'text-[#E11D48]' : 'text-[#059669]'}>
                            {remaining > 0 ? formatVnd(remaining) : 'Đã xong'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {debt.status === 'unpaid' && remaining > 0 ? (
                            <button
                              type="button"
                              onClick={() => openCollectModal(debt)}
                              className="h-8 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Thu nợ</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#ECFDF5] text-[#059669] font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Hoàn tất</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* MOBILE SMART CARD LIST */}
          <div className="md:hidden space-y-2.5">
            {filteredDebts.map((debt) => {
              const remaining = Math.max(0, debt.amount - (debt.paidAmount || 0));
              const isPaid = debt.status !== 'unpaid' || remaining <= 0;
              return (
                <div
                  key={debt.id}
                  className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      <p className="text-[15px] font-bold text-slate-900 truncate">{debt.customerName}</p>
                      <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                        {debt.customerPhone || 'Không SĐT'} · {debt.orderCode}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${
                        isPaid ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FFF1F2] text-[#E11D48]'
                      }`}
                    >
                      {isPaid ? 'Hoàn tất' : 'Đang nợ'}
                    </span>
                  </div>

                  {debt.note && <p className="text-xs text-slate-600 break-words">{debt.note}</p>}

                  {debt.payments && debt.payments.length > 0 && (
                    <div className="pt-1.5 border-t border-slate-100 space-y-0.5">
                      {debt.payments.slice(-2).map((p) => (
                        <p key={p.id} className="text-[11px] text-[#059669] tabular-nums">
                          + {formatVnd(p.amount)} ({p.method === 'cash' ? 'TM' : 'CK'}) · {formatDateTime(p.collectedAt)}
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Tổng {formatVnd(debt.amount)} · Đã trả {formatVnd(debt.paidAmount || 0)}
                      </p>
                      <p
                        className={`text-sm font-bold font-mono tabular-nums ${
                          isPaid ? 'text-[#059669]' : 'text-[#E11D48]'
                        }`}
                      >
                        {isPaid ? 'Đã tất toán' : `Còn: ${formatVnd(remaining)}`}
                      </p>
                    </div>
                    {!isPaid && (
                      <button
                        type="button"
                        onClick={() => openCollectModal(debt)}
                        className="h-10 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                      >
                        <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Thu nợ</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Collect Debt Modal */}
      {collectingDebt && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/50 backdrop-blur-xs">
          <form
            onSubmit={handleCollectSubmit}
            className="w-full max-w-md bg-white border border-slate-200 sm:rounded-xl rounded-t-2xl p-5 sm:p-6 space-y-4 shadow-xl animate-sheet-up"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">Thu công nợ khách hàng</h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {collectingDebt.customerName} ({collectingDebt.customerPhone || 'Không SĐT'}) ·{' '}
                  <span className="font-mono">{collectingDebt.orderCode}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectingDebt(null)}
                aria-label="Đóng"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-lg bg-[#FFF1F2] border border-rose-200 flex items-center justify-between text-xs">
              <span className="text-rose-800 font-medium">Số tiền còn nợ</span>
              <span className="text-base font-bold font-mono text-[#E11D48] tabular-nums">
                {formatVnd(Math.max(0, collectingDebt.amount - (collectingDebt.paidAmount || 0)))}
              </span>
            </div>

            <div>
              <label htmlFor="debt-collect-amount" className="block text-xs font-semibold text-slate-700 mb-1">
                Số tiền thu đợt này (VNĐ)
              </label>
              <input
                id="debt-collect-amount"
                type="number"
                min={1000}
                step={1000}
                max={Math.max(0, collectingDebt.amount - (collectingDebt.paidAmount || 0))}
                value={collectAmount}
                onChange={(e) => setCollectAmount(Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-10 px-3 text-base font-bold font-mono border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-1.5">Phương thức nhận tiền</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCollectMethod('cash')}
                  className={`h-10 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    collectMethod === 'cash'
                      ? 'border-[#2563EB] bg-blue-50/70 text-[#2563EB]'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Banknote className="w-4 h-4" aria-hidden="true" />
                  <span>Tiền mặt</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCollectMethod('transfer')}
                  className={`h-10 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    collectMethod === 'transfer'
                      ? 'border-[#2563EB] bg-blue-50/70 text-[#2563EB]'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <QrCode className="w-4 h-4" aria-hidden="true" />
                  <span>Chuyển khoản</span>
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="debt-collect-note" className="block text-xs font-semibold text-slate-700 mb-1">
                Ghi chú thu nợ (tùy chọn)
              </label>
              <input
                id="debt-collect-note"
                type="text"
                value={collectNote}
                onChange={(e) => setCollectNote(e.target.value)}
                placeholder="VD: Khách ghé trả đủ cuối tuần"
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
              />
            </div>

            {openShift ? (
              <p className="text-[11px] text-[#059669] bg-[#ECFDF5] border border-emerald-200 rounded-lg px-3 py-2">
                Khoản thu nợ này sẽ tự động cộng vào dòng tiền chốt ca đang mở ({openShift.openedByName}).
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">
                Hiện chưa có ca quỹ đang mở. Số liệu công nợ vẫn được cập nhật ngay lập tức.
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCollectingDebt(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {busy ? 'Đang xử lý...' : 'Xác nhận thu nợ'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
