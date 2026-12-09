import { useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Minus,
  Plus,
  QrCode,
  Split,
  Wallet,
  X,
} from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type {
  AuthSession,
  DiningTable,
  Order,
  OrderItem,
  StoreProfile,
} from '../types/pos';
import {
  computeOrderTotals,
  computeVietQrUrl,
  formatVnd,
  resolveChannelCommissions,
} from '../utils/posMath';

interface SplitBillModalProps {
  store: StoreProfile;
  table: DiningTable;
  order: Order;
  activeItems: OrderItem[];
  actor: AuthSession;
  onClose: () => void;
  onCompleted: (splitOrder: Order, splitItems: OrderItem[]) => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function SplitBillModal({
  store,
  table,
  order,
  activeItems,
  actor,
  onClose,
  onCompleted,
  onNotify,
}: SplitBillModalProps) {
  const [selectedQtyMap, setSelectedQtyMap] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    // Mặc định chọn sẵn 1 đơn vị của món đầu tiên để nhân viên thao tác nhanh
    if (activeItems.length > 0) {
      init[activeItems[0].id] = 1;
    }
    return init;
  });

  const [vatPercent, setVatPercent] = useState<number>(order.vatPercent || 0);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'transfer' | 'mixed'>('cash');
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [mixedCashInput, setMixedCashInput] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const totalUnitsOnTable = useMemo(
    () => activeItems.reduce((s, it) => s + it.quantity, 0),
    [activeItems]
  );

  const selectedItemsPreview = useMemo(() => {
    return activeItems
      .map((it) => {
        const qty = Math.min(it.quantity, Math.max(0, selectedQtyMap[it.id] || 0));
        return qty > 0 ? { ...it, quantity: qty } : null;
      })
      .filter((x): x is OrderItem => x !== null);
  }, [activeItems, selectedQtyMap]);

  const splitUnits = useMemo(
    () => selectedItemsPreview.reduce((s, it) => s + it.quantity, 0),
    [selectedItemsPreview]
  );

  const remainingUnits = totalUnitsOnTable - splitUnits;

  const channelComms = resolveChannelCommissions(store.channelCommissions);
  const platformFeePercent = channelComms[order.channel] || 0;

  const totals = useMemo(() => {
    return computeOrderTotals({
      items: selectedItemsPreview,
      discountType: 'amount',
      discountValue: 0,
      vatPercent,
      pointsDiscount: 0,
      platformFeePercent,
    });
  }, [selectedItemsPreview, vatPercent, platformFeePercent]);

  const payable = totals.totalAmount;
  const parsedCashInput = Math.max(0, Number(cashReceivedInput) || 0);
  const effectiveCashPaid =
    paymentMethod === 'cash'
      ? parsedCashInput > 0
        ? parsedCashInput
        : payable
      : paymentMethod === 'mixed'
        ? Math.min(payable, Math.max(0, Number(mixedCashInput) || 0))
        : 0;
  const effectiveTransferPaid =
    paymentMethod === 'transfer'
      ? payable
      : paymentMethod === 'mixed'
        ? Math.max(0, payable - effectiveCashPaid)
        : 0;
  const changeGiven =
    paymentMethod === 'cash' ? Math.max(0, effectiveCashPaid - payable) : 0;

  const qrPreviewUrl =
    effectiveTransferPaid > 0
      ? computeVietQrUrl(store.bank, effectiveTransferPaid, `${order.orderCode}-TACH`)
      : null;

  function setItemQty(itemId: string, maxQty: number, nextQty: number) {
    const clamped = Math.max(0, Math.min(maxQty, Math.round(nextQty)));
    setSelectedQtyMap((prev) => ({ ...prev, [itemId]: clamped }));
  }

  async function handleConfirmSplit() {
    if (splitUnits <= 0 || submitting) return;
    if (paymentMethod === 'cash' && parsedCashInput > 0 && parsedCashInput < payable) {
      onNotify('error', 'Tiền khách đưa chưa đủ thanh toán hóa đơn tách.');
      return;
    }

    setSubmitting(true);
    try {
      const splitOrder = await dopiBackend.splitAndCheckoutOrder(actor.storeId, {
        orderId: order.id,
        tableId: table.id,
        selections: selectedItemsPreview.map((it) => ({
          orderItemId: it.id,
          quantity: it.quantity,
        })),
        channel: order.channel,
        platformFeePercent,
        vatPercent,
        paymentMethod,
        cashPaid: effectiveCashPaid,
        transferPaid: effectiveTransferPaid,
        changeGiven,
        orderNote: orderNote.trim() || undefined,
        actor,
      });

      const receiptItems: OrderItem[] = selectedItemsPreview.map((it) => ({
        ...it,
        orderId: splitOrder.id,
      }));
      onCompleted(splitOrder, receiptItems);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Không thể tách đơn thanh toán lúc này.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Split className="w-4.5 h-4.5" />
            </span>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Tách đơn thanh toán · {table.name}
              </h3>
              <p className="text-xs text-slate-500">
                Chọn số lượng món tách ra thanh toán ngay; các món còn lại giữ nguyên trên bàn
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Left: Pick items & quantities to split */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Chọn món muốn tách ({splitUnits}/{totalUnitsOnTable})
              </h4>
              <button
                type="button"
                onClick={() => setSelectedQtyMap({})}
                className="text-xs font-semibold text-blue-600 hover:underline"
              >
                Bỏ chọn hết
              </button>
            </div>

            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
              {activeItems.map((it) => {
                const picked = Math.min(it.quantity, Math.max(0, selectedQtyMap[it.id] || 0));
                return (
                  <div
                    key={it.id}
                    className={`rounded-xl border p-2.5 transition-colors ${
                      picked > 0
                        ? 'border-blue-300 bg-blue-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                          {it.menuItemName}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {formatVnd(it.unitPrice)} × đang có {it.quantity}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setItemQty(it.id, it.quantity, picked === it.quantity ? 0 : it.quantity)
                        }
                        className="shrink-0 text-[11px] font-semibold text-blue-600 hover:underline"
                      >
                        {picked === it.quantity ? 'Bỏ hết' : 'Tách hết'}
                      </button>
                    </div>

                    <div className="mt-2 flex items-center justify-between">
                      <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                        <button
                          type="button"
                          onClick={() => setItemQty(it.id, it.quantity, picked - 1)}
                          disabled={picked <= 0}
                          className="p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center text-xs font-bold tabular-nums">
                          {picked}
                        </span>
                        <button
                          type="button"
                          onClick={() => setItemQty(it.id, it.quantity, picked + 1)}
                          disabled={picked >= it.quantity}
                          className="p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="text-xs font-bold text-slate-800 tabular-nums">
                        {formatVnd(it.unitPrice * picked)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {remainingUnits === 0 && splitUnits > 0 && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                Lưu ý: Bạn đang chọn toàn bộ {totalUnitsOnTable} món — xác nhận sẽ đóng luôn bàn{' '}
                <strong>{table.name}</strong>.
              </div>
            )}
          </div>

          {/* Right: Payment method & summary */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              2. Thanh toán hóa đơn tách
            </h4>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Tiền món tách ({splitUnits} phần)</span>
                <span className="font-semibold tabular-nums">{formatVnd(totals.subtotal)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Thuế VAT</span>
                <div className="flex gap-1">
                  {[0, 8, 10].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setVatPercent(v)}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                        vatPercent === v
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
              </div>
              <div className="pt-1.5 border-t border-slate-200 flex justify-between items-baseline">
                <span className="font-bold text-slate-900">Khách trả hóa đơn tách</span>
                <span className="text-lg font-extrabold text-blue-600 tabular-nums">
                  {formatVnd(payable)}
                </span>
              </div>
            </div>

            {/* Payment Method */}
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'cash', label: 'Tiền mặt', Icon: Banknote },
                  { id: 'transfer', label: 'VietQR', Icon: QrCode },
                  { id: 'mixed', label: 'Kết hợp', Icon: Wallet },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPaymentMethod(id)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 px-2 text-xs font-semibold ${
                    paymentMethod === id
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {paymentMethod === 'cash' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-600">
                  Tiền khách đưa (bỏ trống = thu đủ)
                </label>
                <input
                  type="number"
                  min={0}
                  value={cashReceivedInput}
                  onChange={(e) => setCashReceivedInput(e.target.value)}
                  placeholder={String(payable)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold tabular-nums focus:border-blue-500 focus:outline-none"
                />
                {changeGiven > 0 && (
                  <p className="text-xs font-semibold text-emerald-700 tabular-nums">
                    Tiền thừa trả khách: {formatVnd(changeGiven)}
                  </p>
                )}
              </div>
            )}

            {paymentMethod === 'mixed' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-600">
                  Phần tiền mặt (còn lại chuyển khoản)
                </label>
                <input
                  type="number"
                  min={0}
                  max={payable}
                  value={mixedCashInput}
                  onChange={(e) => setMixedCashInput(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold tabular-nums focus:border-blue-500 focus:outline-none"
                />
                <div className="flex justify-between text-xs text-slate-600 tabular-nums">
                  <span>Tiền mặt: {formatVnd(effectiveCashPaid)}</span>
                  <span>VietQR: {formatVnd(effectiveTransferPaid)}</span>
                </div>
              </div>
            )}

            {qrPreviewUrl && (
              <div className="rounded-xl border border-slate-200 bg-white p-2.5 text-center">
                <img
                  src={qrPreviewUrl}
                  alt="VietQR tách đơn"
                  className="w-36 h-36 mx-auto object-contain rounded-lg"
                />
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  Quét chuyển khoản {formatVnd(effectiveTransferPaid)}
                </p>
              </div>
            )}

            {!qrPreviewUrl && effectiveTransferPaid > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-500 flex items-center gap-2">
                <CreditCard className="w-4 h-4 shrink-0 text-slate-400" />
                Chuyển khoản {formatVnd(effectiveTransferPaid)} (Chưa cấu hình tài khoản VietQR trong Cài đặt quán).
              </div>
            )}

            <input
              type="text"
              value={orderNote}
              onChange={(e) => setOrderNote(e.target.value)}
              placeholder="Ghi chú tách đơn (VD: Bạn Nam trả)..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <p className="text-xs text-slate-500">
            Còn lại trên bàn:{' '}
            <strong className="text-slate-800 tabular-nums">{remainingUnits} phần</strong>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={splitUnits <= 0 || submitting}
              onClick={handleConfirmSplit}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-4 py-2 text-sm font-bold shadow-xs"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'Đang tách...' : `Thanh toán ${formatVnd(payable)}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
