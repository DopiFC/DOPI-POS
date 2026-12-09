import { useMemo, useState, type FormEvent } from 'react';
import { ArrowDownLeft, ArrowUpRight, Calculator, CheckCircle2, LockKeyhole, Wallet } from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type { AuthSession, StoreSnapshot } from '../types/pos';
import { computeShiftSummary, formatDateTime, formatVnd } from '../utils/posMath';
import { FixedCostsCard } from './FixedCostsCard';

interface CashShiftViewProps {
  snapshot: StoreSnapshot;
  session: AuthSession;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error' | 'order', title: string, description?: string) => void;
}

export function CashShiftView({ snapshot, session, onNotify }: CashShiftViewProps) {
  const activeShift = useMemo(() => snapshot.shifts.find((s) => s.status === 'open') || null, [snapshot.shifts]);
  const closedShifts = useMemo(() => snapshot.shifts.filter((s) => s.status === 'closed'), [snapshot.shifts]);

  const [openingCash, setOpeningCash] = useState('500000');
  const [voucherType, setVoucherType] = useState<'in' | 'out'>('out');
  const [voucherAmount, setVoucherAmount] = useState('');
  const [voucherReason, setVoucherReason] = useState('');
  const [actualCash, setActualCash] = useState('');
  const [closeNote, setCloseNote] = useState('');
  const [busy, setBusy] = useState(false);

  const liveSummary = useMemo(() => {
    if (!activeShift) return null;
    const actualParsed = actualCash === '' ? undefined : Number(actualCash) || 0;
    return computeShiftSummary(activeShift, actualParsed);
  }, [activeShift, actualCash]);

  async function handleOpenShift(e: FormEvent) {
    e.preventDefault();
    const val = Number(openingCash);
    if (!Number.isFinite(val) || val < 0) {
      onNotify('error', 'Số tiền đầu ca không hợp lệ.');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.openShift(snapshot.store.id, val, session.name);
      onNotify('success', 'Đã mở ca thu ngân', `Tiền lẻ đầu ca: ${formatVnd(val)}`);
    } catch (err) {
      onNotify('error', 'Không thể mở ca', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddVoucher(e: FormEvent) {
    e.preventDefault();
    if (!activeShift) return;
    const amt = Number(voucherAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify('warning', 'Vui lòng nhập số tiền thu/chi lớn hơn 0.');
      return;
    }
    if (!voucherReason.trim()) {
      onNotify('warning', 'Vui lòng ghi rõ lý do thu/chi ngoài luồng.');
      return;
    }
    setBusy(true);
    try {
      await dopiBackend.addCashVoucher(snapshot.store.id, activeShift.id, {
        type: voucherType,
        amount: amt,
        reason: voucherReason.trim(),
        createdByName: session.name,
      });
      setVoucherAmount('');
      setVoucherReason('');
      onNotify(
        'success',
        voucherType === 'out' ? `Đã lập Phiếu Chi ${formatVnd(amt)}` : `Đã lập Phiếu Thu ${formatVnd(amt)}`,
        voucherReason.trim()
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCloseShift(e: FormEvent) {
    e.preventDefault();
    if (!activeShift) return;
    if (actualCash === '') {
      onNotify('warning', 'Vui lòng nhập số tiền mặt thực đếm trong két.');
      return;
    }
    const actual = Number(actualCash);
    if (!Number.isFinite(actual) || actual < 0) {
      onNotify('error', 'Số tiền thực đếm không hợp lệ.');
      return;
    }
    setBusy(true);
    try {
      const closed = await dopiBackend.closeShift(
        snapshot.store.id,
        activeShift.id,
        actual,
        closeNote,
        session
      );
      setActualCash('');
      setCloseNote('');
      const diff = closed.variance || 0;
      if (diff === 0) {
        onNotify('success', 'Chốt ca khớp quỹ 100%', `Tiền mặt trong két: ${formatVnd(actual)}`);
      } else {
        onNotify(
          'warning',
          `Chốt ca ${diff < 0 ? 'thiếu' : 'thừa'} ${formatVnd(Math.abs(diff))}`,
          'Hệ thống đã lưu báo cáo chốt ca và ghi Nhật ký kiểm soát.'
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 min-w-0">
      {!activeShift ? (
        <form
          onSubmit={handleOpenShift}
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 max-w-lg space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#0F172A] text-white flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900">Mở ca bán hàng mới</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Khai báo tiền mặt đầu ca trong két để tự đối soát doanh thu và thu/chi.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="opening-cash" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tiền mặt đầu ca (VNĐ)
            </label>
            <input
              id="opening-cash"
              type="number"
              min={0}
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              className="w-full h-10 px-3 text-base font-bold font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
          >
            Bắt đầu ca làm việc
          </button>
        </form>
      ) : (
        <>
          {/* Active Shift KPI Strip */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#059669]" aria-hidden="true" />
                  <h2 className="text-sm sm:text-base font-bold text-slate-900">Ca hiện tại đang mở</h2>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Mở bởi {activeShift.openedByName} · {formatDateTime(activeShift.openedAt)}
                </p>
              </div>
              <div className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-600 tabular-nums">
                VietQR trong ca: <strong className="text-slate-900">{formatVnd(activeShift.transferSales)}</strong>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4 divide-y sm:divide-y-0 border-slate-100">
              <div className="pt-1 sm:pt-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Đầu ca</p>
                <p className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900">
                  {formatVnd(activeShift.openingCash)}
                </p>
              </div>
              <div className="pt-1 sm:pt-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Bán tiền mặt</p>
                <p className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-[#059669]">
                  +{formatVnd(activeShift.cashSales)}
                </p>
              </div>
              <div className="pt-2.5 sm:pt-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Thu ngoài</p>
                <p className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-[#059669]">
                  +{formatVnd(liveSummary?.totalCashIn || 0)}
                </p>
              </div>
              <div className="pt-2.5 sm:pt-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Chi ngoài</p>
                <p className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-[#E11D48]">
                  -{formatVnd(liveSummary?.totalCashOut || 0)}
                </p>
              </div>
              <div className="col-span-2 lg:col-span-1 pt-3 lg:pt-0 lg:pl-4 lg:border-l border-slate-200">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#2563EB]">
                  Tiền mặt lý thuyết
                </p>
                <p className="mt-1 text-xl font-extrabold font-mono tabular-nums text-slate-900">
                  {formatVnd(liveSummary?.expectedCash || 0)}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {/* Voucher Form & List */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Phiếu Thu / Phiếu Chi ngoài luồng</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ghi nhận chi mua đá bi, chanh, gas hoặc vật tư phát sinh trong ca.
                </p>
              </div>

              <form onSubmit={handleAddVoucher} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-4 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg h-10">
                  <button
                    type="button"
                    onClick={() => setVoucherType('out')}
                    className={`rounded-md text-xs font-semibold transition-colors ${
                      voucherType === 'out' ? 'bg-[#E11D48] text-white' : 'text-slate-600'
                    }`}
                  >
                    Phiếu Chi
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoucherType('in')}
                    className={`rounded-md text-xs font-semibold transition-colors ${
                      voucherType === 'in' ? 'bg-[#059669] text-white' : 'text-slate-600'
                    }`}
                  >
                    Phiếu Thu
                  </button>
                </div>

                <input
                  type="number"
                  min={1000}
                  aria-label="Số tiền thu chi"
                  value={voucherAmount}
                  onChange={(e) => setVoucherAmount(e.target.value)}
                  placeholder="Số tiền (VD: 30000)"
                  className="sm:col-span-3 h-10 px-3 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />

                <input
                  type="text"
                  aria-label="Lý do thu chi"
                  value={voucherReason}
                  onChange={(e) => setVoucherReason(e.target.value)}
                  placeholder="VD: Mua đá bi 30k..."
                  className="sm:col-span-5 h-10 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />

                <div className="sm:col-span-12 flex justify-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
                  >
                    Lưu phiếu {voucherType === 'out' ? 'chi' : 'thu'}
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-100 border-t border-slate-100 pt-1">
                {activeShift.vouchers.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    Chưa có phiếu thu/chi ngoài luồng trong ca này.
                  </p>
                ) : (
                  activeShift.vouchers.map((v) => (
                    <div key={v.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            v.type === 'out' ? 'bg-[#FFF1F2] text-[#E11D48]' : 'bg-[#ECFDF5] text-[#059669]'
                          }`}
                        >
                          {v.type === 'out' ? (
                            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-slate-900 truncate">{v.reason}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {v.createdByName} · {formatDateTime(v.createdAt)}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-sm font-bold font-mono tabular-nums shrink-0 ${
                          v.type === 'out' ? 'text-[#E11D48]' : 'text-[#059669]'
                        }`}
                      >
                        {v.type === 'out' ? '-' : '+'}
                        {formatVnd(v.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Close Shift Reconciliation */}
            <form
              onSubmit={handleCloseShift}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 h-fit shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-900">Đối soát &amp; Kết ca</h3>
              </div>

              <div>
                <label htmlFor="actual-cash" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tiền mặt thực đếm trong két (VNĐ)
                </label>
                <input
                  id="actual-cash"
                  type="number"
                  min={0}
                  value={actualCash}
                  onChange={(e) => setActualCash(e.target.value)}
                  placeholder={`Lý thuyết: ${liveSummary?.expectedCash || 0}`}
                  className="w-full h-10 px-3 text-base font-bold font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>

              {actualCash !== '' && liveSummary && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-center justify-between ${
                    liveSummary.varianceStatus === 'matched'
                      ? 'bg-[#ECFDF5] border-emerald-200 text-[#059669]'
                      : liveSummary.varianceStatus === 'surplus'
                        ? 'bg-[#FFFBEB] border-amber-200 text-[#D97706]'
                        : 'bg-[#FFF1F2] border-rose-200 text-[#E11D48]'
                  }`}
                >
                  <span className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {liveSummary.varianceStatus === 'matched'
                      ? 'Khớp quỹ chính xác'
                      : liveSummary.varianceStatus === 'surplus'
                        ? 'Chênh lệch thừa quỹ'
                        : 'Chênh lệch thiếu quỹ'}
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    {liveSummary.variance > 0 ? '+' : ''}
                    {formatVnd(liveSummary.variance)}
                  </span>
                </div>
              )}

              <div>
                <label htmlFor="close-note" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Ghi chú bàn giao ca
                </label>
                <textarea
                  id="close-note"
                  rows={2}
                  value={closeNote}
                  onChange={(e) => setCloseNote(e.target.value)}
                  placeholder="Ghi chú lý do chênh lệch hoặc bàn giao ca sau..."
                  className="w-full p-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/15 focus:border-[#2563EB]"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <LockKeyhole className="w-4 h-4" aria-hidden="true" />
                <span>Xác nhận chốt quỹ &amp; Kết ca</span>
              </button>
            </form>
          </div>
        </>
      )}

      {/* Closed Shifts History (Desktop Table + Mobile Smart Cards) */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-bold text-slate-900">Lịch sử chốt ca ({closedShifts.length})</h3>
        {closedShifts.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            Chưa có ca làm việc nào đã chốt.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500 font-semibold uppercase tracking-wider text-[11px]">
                      <th className="py-3 px-4">Thời gian chốt</th>
                      <th className="py-3 px-4">Nhân viên</th>
                      <th className="py-3 px-4 text-right">Lý thuyết</th>
                      <th className="py-3 px-4 text-right">Thực đếm</th>
                      <th className="py-3 px-4 text-right">Chênh lệch</th>
                      <th className="py-3 px-4">Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {closedShifts.map((s) => {
                      const v = s.variance || 0;
                      return (
                        <tr key={s.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {formatDateTime(s.closedAt || s.openedAt)}
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900">
                            {s.closedByName || s.openedByName}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {formatVnd(s.expectedCash || 0)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatVnd(s.actualCash || 0)}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                              v === 0 ? 'text-[#059669]' : v > 0 ? 'text-[#D97706]' : 'text-[#E11D48]'
                            }`}
                          >
                            {v === 0 ? 'Khớp quỹ' : `${v > 0 ? '+' : ''}${formatVnd(v)}`}
                          </td>
                          <td className="py-3 px-4 text-slate-500 max-w-xs truncate">{s.closeNote || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Smart Card List */}
            <div className="md:hidden space-y-2.5">
              {closedShifts.map((s) => {
                const v = s.variance || 0;
                return (
                  <div
                    key={s.id}
                    className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[14px] font-bold text-slate-900 truncate">
                          {s.closedByName || s.openedByName}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                          {formatDateTime(s.closedAt || s.openedAt)}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold tabular-nums shrink-0 ${
                          v === 0
                            ? 'bg-[#ECFDF5] text-[#059669]'
                            : v > 0
                              ? 'bg-[#FFFBEB] text-[#D97706]'
                              : 'bg-[#FFF1F2] text-[#E11D48]'
                        }`}
                      >
                        {v === 0 ? 'Khớp quỹ' : `${v > 0 ? '+' : ''}${formatVnd(v)}`}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs tabular-nums font-mono">
                      <span className="text-slate-500">LT: {formatVnd(s.expectedCash || 0)}</span>
                      <span className="font-bold text-slate-900">Thực: {formatVnd(s.actualCash || 0)}</span>
                    </div>
                    {s.closeNote && <p className="text-xs text-slate-500 break-words">{s.closeNote}</p>}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {(session.role === 'owner' || session.role === 'super_admin') && (
        <FixedCostsCard
          snapshot={snapshot}
          onNotify={(type, msg) => onNotify(type, msg)}
        />
      )}
    </div>
  );
}
