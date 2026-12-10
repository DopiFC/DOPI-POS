import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BellRing,
  CheckCircle2,
  ChefHat,
  Clock,
  Coffee,
  Copy,
  MapPin,
  PhoneCall,
  QrCode,
  Send,
  Star,
  Store,
  Truck,
  XCircle,
} from 'lucide-react';
import { dopiBackend } from '../services/backend';
import type { PublicOrder, PublicOrderStatus } from '../types/pos';
import { computeVietQrUrl, formatVnd } from '../utils/posMath';
import { buildDeliveryOrderUrl, buildTableOrderUrl } from '../utils/posFeatureMath';
import { clearActiveTrackedOrder } from '../utils/publicMenuCache';
import { playChime } from '../utils/sound';

interface PublicOrderTrackViewProps {
  storeIdentifier: string;
  orderId: string;
}

const STEPS: Array<{
  key: Exclude<PublicOrderStatus, 'cancelled'>;
  titleDelivery: string;
  titlePickup: string;
  titleTable: string;
}> = [
  {
    key: 'pending',
    titleDelivery: 'Chờ quán xác nhận',
    titlePickup: 'Chờ quán xác nhận',
    titleTable: 'Chờ quầy duyệt',
  },
  {
    key: 'preparing',
    titleDelivery: 'Quán đã nhận · Đang lên món',
    titlePickup: 'Quán đã nhận · Đang chuẩn bị',
    titleTable: 'Quầy đã nhận · Đang pha chế',
  },
  {
    key: 'delivering',
    titleDelivery: 'Đang giao hàng đến bạn',
    titlePickup: 'Đã sẵn sàng · Mời bạn đến lấy',
    titleTable: 'Đang mang ra bàn',
  },
  {
    key: 'completed',
    titleDelivery: 'Đã giao thành công',
    titlePickup: 'Đã nhận món hoàn tất',
    titleTable: 'Hoàn thành phục vụ',
  },
];

function stepIndexOf(status: PublicOrderStatus): number {
  if (status === 'pending') return 0;
  if (status === 'preparing') return 1;
  if (status === 'delivering') return 2;
  if (status === 'completed') return 3;
  return -1;
}

function formatTimeHm(ts?: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function PublicOrderTrackView({ storeIdentifier, orderId }: PublicOrderTrackViewProps) {
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deliveringAlert, setDeliveringAlert] = useState(false);

  // Quick 1-5 star rating state when completed
  const [ratingVal, setRatingVal] = useState(5);
  const [feedback, setFeedback] = useState('');
  const [submittingRating, setSubmittingRating] = useState(false);
  const [ratingDone, setRatingDone] = useState(false);
  const [ratingError, setRatingError] = useState('');
  const [copiedBank, setCopiedBank] = useState(false);

  const prevStatusRef = useRef<PublicOrderStatus | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    prevStatusRef.current = null;

    const unsub = dopiBackend.subscribePublicOrder(
      orderId,
      (live) => {
        if (!active) return;
        setLoading(false);
        if (!live) {
          setOrder(null);
          setError('Không tìm thấy đơn hàng hoặc mã theo dõi không chính xác.');
          return;
        }

        const prev = prevStatusRef.current;
        if (prev && prev !== 'delivering' && live.status === 'delivering') {
          setDeliveringAlert(true);
          try {
            playChime('order');
          } catch {
            // ignore Web Audio block prior to interaction
          }
          try {
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
              navigator.vibrate([200, 100, 200]);
            }
          } catch {
            // ignore vibration errors
          }
        }
        prevStatusRef.current = live.status;

        if (live.status === 'completed' || live.status === 'cancelled') {
          clearActiveTrackedOrder(live.storeId, live.storeCode);
        }

        setOrder(live);
        if (live.rating) {
          setRatingDone(true);
          setRatingVal(live.rating);
        }
      },
      (err) => {
        if (!active) return;
        setLoading(false);
        setError(err.message || 'Không thể kết nối theo dõi đơn hàng.');
      }
    );

    return () => {
      active = false;
      unsub();
    };
  }, [orderId]);

  const vietQrUrl = useMemo(() => {
    if (!order || order.paymentMethod !== 'vietqr' || !order.bank?.bankBin || !order.bank.accountNo) {
      return null;
    }
    return computeVietQrUrl(order.bank, order.totalAmount, order.orderCode);
  }, [order]);

  const backToMenuUrl = useMemo(() => {
    const storeSlug = order?.storeCode || order?.storeId || storeIdentifier;
    if (order?.fulfillment === 'table' && order.tableId) {
      return buildTableOrderUrl(storeSlug, order.tableId);
    }
    return buildDeliveryOrderUrl(storeSlug);
  }, [order, storeIdentifier]);

  async function handleCopyBankAccount() {
    if (!order?.bank?.accountNo) return;
    try {
      await navigator.clipboard.writeText(order.bank.accountNo.replace(/\s+/g, ''));
      setCopiedBank(true);
      setTimeout(() => setCopiedBank(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleSubmitRating(e: React.FormEvent) {
    e.preventDefault();
    if (!order || submittingRating || ratingDone) return;
    setRatingError('');
    setSubmittingRating(true);
    try {
      await dopiBackend.submitPublicOrderRating(order.id, ratingVal, feedback);
      setRatingDone(true);
      setOrder((prev) =>
        prev
          ? { ...prev, rating: ratingVal, feedback: feedback.trim() || undefined, ratedAt: Date.now() }
          : prev
      );
    } catch (err) {
      setRatingError(err instanceof Error ? err.message : 'Không thể gửi đánh giá lúc này.');
    } finally {
      setSubmittingRating(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] p-4 sm:p-6">
        <div className="max-w-xl mx-auto space-y-4">
          <div className="fintech-card p-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl skeleton-shimmer" />
              <div className="space-y-1.5">
                <div className="h-4 w-36 rounded-md skeleton-shimmer" />
                <div className="h-3 w-24 rounded-md skeleton-shimmer" />
              </div>
            </div>
            <div className="h-7 w-20 rounded-full skeleton-shimmer" />
          </div>
          <div className="fintech-card p-5 space-y-4">
            <div className="h-5 w-48 rounded-md skeleton-shimmer" />
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-12 rounded-xl skeleton-shimmer" />
              ))}
            </div>
            <div className="space-y-2 pt-2">
              <div className="h-4 w-full rounded-md skeleton-shimmer" />
              <div className="h-4 w-2/3 rounded-md skeleton-shimmer" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-2xl bg-white border border-rose-200 p-6 text-center shadow-xs space-y-3">
          <div className="mx-auto h-11 w-11 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-base font-bold text-slate-900">Không tìm thấy đơn hàng</h1>
          <p className="text-xs text-slate-600">{error || 'Mã đơn không tồn tại.'}</p>
          <a
            href={buildDeliveryOrderUrl(storeIdentifier)}
            className="inline-flex items-center gap-1.5 px-4 min-h-[42px] rounded-xl bg-slate-900 text-white text-xs font-bold active:scale-[0.98] transition-transform"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Quay lại thực đơn quán
          </a>
        </div>
      </div>
    );
  }

  const currentIdx = stepIndexOf(order.status);
  const isDelivering = order.status === 'delivering';
  const isCancelled = order.status === 'cancelled';
  const isCompleted = order.status === 'completed';

  return (
    <div className="min-h-screen bg-[#F6F8FB] pb-10 text-slate-900 overflow-x-hidden">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/92 backdrop-blur-md border-b border-[#E5E9F0]">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-8 w-8 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Store className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h1 className="text-sm font-bold text-slate-900 truncate">{order.storeName}</h1>
                <p className="text-[11px] font-mono text-slate-500">Đơn {order.orderCode}</p>
              </div>
            </div>
          </div>
          <a
            href={backToMenuUrl}
            className="shrink-0 inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Menu
          </a>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-3.5 sm:px-5 pt-4 space-y-4">
        {/* Alert nổi bật khi vừa chuyển sang Đang giao hàng */}
        {(deliveringAlert || isDelivering) && order.fulfillment === 'delivery' && (
          <div className="rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white p-4 shadow-lg border border-blue-400/50 animate-pulse">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <BellRing className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold">
                  🛵 Đơn hàng của bạn đang trên đường giao!
                </p>
                <p className="text-xs text-blue-50 mt-0.5">
                  Vui lòng để ý điện thoại.
                  {order.shipperName ? ` Người giao: ${order.shipperName}` : ''}
                </p>
                {order.shipperPhone && (
                  <a
                    href={`tel:${order.shipperPhone}`}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-white text-blue-700 px-3 py-1.5 text-xs font-bold shadow-xs"
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    Gọi người giao ({order.shipperPhone})
                  </a>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Cancelled Notice */}
        {isCancelled && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 flex items-start gap-3">
            <XCircle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-rose-900">Đơn hàng đã bị hủy</h2>
              <p className="text-xs text-rose-700 mt-1">
                Lý do: <span className="font-semibold">{order.cancelReason || 'Quán tạm hủy đơn'}</span>
              </p>
              {order.storePhone && (
                <a
                  href={`tel:${order.storePhone}`}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-rose-800 underline"
                >
                  <PhoneCall className="w-3.5 h-3.5" /> Liên hệ quán ({order.storePhone})
                </a>
              )}
            </div>
          </div>
        )}

        {/* 4-Step Live Status Stepper */}
        <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Trạng thái xử lý
              </p>
              <h2 className="text-base font-extrabold text-slate-900 mt-0.5">
                {isCancelled
                  ? 'Đã hủy đơn'
                  : isCompleted
                    ? order.fulfillment === 'table'
                      ? 'Đã phục vụ xong'
                      : 'Giao hàng thành công'
                    : isDelivering
                      ? order.fulfillment === 'pickup'
                        ? 'Món đã xong · Mời đến lấy'
                        : 'Đang giao hàng'
                      : order.status === 'preparing'
                        ? 'Quán đang pha chế / lên món'
                        : 'Đang chờ quán xác nhận'}
              </h2>
            </div>
            {order.estimatedTimeText && !isCompleted && !isCancelled && (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-1 text-[11px] font-bold text-blue-700 shrink-0">
                <Clock className="w-3 h-3" />
                {order.estimatedTimeText}
              </span>
            )}
          </div>

          <div className="space-y-3">
            {STEPS.map((st, idx) => {
              const reached = !isCancelled && currentIdx >= idx;
              const isCurrent = !isCancelled && currentIdx === idx;
              const label =
                order.fulfillment === 'table'
                  ? st.titleTable
                  : order.fulfillment === 'pickup'
                    ? st.titlePickup
                    : st.titleDelivery;
              const ts =
                idx === 0
                  ? order.createdAt
                  : idx === 1
                    ? order.acceptedAt
                    : idx === 2
                      ? order.deliveringAt
                      : order.completedAt;

              return (
                <div key={st.key} className="flex items-start gap-3">
                  <div className="flex flex-col items-center">
                    <div
                      className={`h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold border transition ${
                        reached
                          ? isCurrent && idx === 2
                            ? 'bg-blue-600 border-blue-600 text-white ring-4 ring-blue-100'
                            : isCompleted && idx === 3
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-slate-100 border-slate-200 text-slate-400'
                      }`}
                    >
                      {reached ? (
                        idx === 1 ? (
                          <ChefHat className="w-3.5 h-3.5" />
                        ) : idx === 2 ? (
                          <Truck className="w-3.5 h-3.5" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )
                      ) : (
                        idx + 1
                      )}
                    </div>
                    {idx < STEPS.length - 1 && (
                      <div
                        className={`w-0.5 h-5 my-0.5 ${
                          !isCancelled && currentIdx > idx ? 'bg-slate-900' : 'bg-slate-200'
                        }`}
                      />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 pt-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className={`text-xs sm:text-sm font-bold ${
                          reached ? 'text-slate-900' : 'text-slate-400'
                        }`}
                      >
                        {label}
                      </p>
                      {ts && (
                        <span className="text-[11px] font-medium text-slate-400 tabular-nums shrink-0">
                          {formatTimeHm(ts)}
                        </span>
                      )}
                    </div>
                    {idx === 1 && reached && order.estimatedTimeText && !isCompleted && (
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Thời gian dự kiến: {order.estimatedTimeText}
                      </p>
                    )}
                    {idx === 2 && isDelivering && (order.shipperName || order.shipperPhone) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-blue-700 bg-blue-50 px-2.5 py-1.5 rounded-lg border border-blue-100">
                        <span className="font-semibold">
                          Shipper: {order.shipperName || 'Nhân viên quán'}
                        </span>
                        {order.shipperPhone && (
                          <a
                            href={`tel:${order.shipperPhone}`}
                            className="inline-flex items-center gap-1 font-bold underline"
                          >
                            <PhoneCall className="w-3 h-3" /> {order.shipperPhone}
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* VietQR Payment Block when selected & not cancelled */}
        {vietQrUrl && !isCancelled && !isCompleted && (
          <section className="rounded-2xl bg-white border border-blue-200 p-4 sm:p-5 shadow-2xs space-y-3">
            <div className="flex items-center gap-2 text-blue-800">
              <QrCode className="w-4 h-4 shrink-0" />
              <h3 className="text-xs sm:text-sm font-bold">
                Chuyển khoản nhanh VietQR ({formatVnd(order.totalAmount)})
              </h3>
            </div>
            <div className="flex flex-col sm:flex-row items-center gap-4">
              <img
                src={vietQrUrl}
                alt="VietQR thanh toán"
                className="w-44 h-auto rounded-xl border border-slate-200 bg-white shrink-0"
              />
              <div className="flex-1 w-full text-xs space-y-1.5">
                <p className="text-slate-500">
                  Ngân hàng: <strong className="text-slate-900">{order.bank?.bankShortName}</strong>
                </p>
                <p className="text-slate-500">
                  Chủ TK: <strong className="text-slate-900">{order.bank?.accountName}</strong>
                </p>
                <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                  <div>
                    <span className="text-[10px] text-slate-400 block">Số tài khoản</span>
                    <span className="font-mono font-bold text-slate-900">{order.bank?.accountNo}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyBankAccount}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedBank ? 'Đã chép' : 'Copy'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Nội dung CK: <strong className="font-mono text-slate-900">DOPI {order.orderCode}</strong>
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Quick 1-5 Star Rating when Completed */}
        {isCompleted && (
          <section className="rounded-2xl bg-white border border-emerald-200 p-4 sm:p-5 shadow-2xs space-y-3">
            {ratingDone ? (
              <div className="flex items-center gap-3 text-emerald-800">
                <div className="h-10 w-10 rounded-xl bg-emerald-100 flex items-center justify-center shrink-0">
                  <Star className="w-5 h-5 fill-amber-400 text-amber-500" />
                </div>
                <div>
                  <p className="text-sm font-bold">Cảm ơn bạn đã đánh giá {order.rating}/5 sao!</p>
                  {order.feedback && (
                    <p className="text-xs text-emerald-700 mt-0.5">“{order.feedback}”</p>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitRating} className="space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Trải nghiệm đơn hàng của bạn thế nào?
                  </h3>
                  <p className="text-xs text-slate-500">
                    Đánh giá 1 chạm giúp {order.storeName} phục vụ bạn tốt hơn.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRatingVal(star)}
                      className="p-1.5 rounded-xl hover:bg-amber-50 transition cursor-pointer"
                      aria-label={`${star} sao`}
                    >
                      <Star
                        className={`w-7 h-7 transition ${
                          star <= ratingVal
                            ? 'fill-amber-400 text-amber-500'
                            : 'text-slate-300'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-2 text-xs font-bold text-amber-700">{ratingVal}/5 sao</span>
                </div>
                <textarea
                  rows={2}
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  maxLength={400}
                  placeholder="Góp ý nhanh về đồ uống / giao hàng (không bắt buộc)..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
                />
                {ratingError && (
                  <p className="text-xs font-medium text-rose-600">{ratingError}</p>
                )}
                <button
                  type="submit"
                  disabled={submittingRating}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submittingRating ? 'Đang gửi đánh giá...' : 'Gửi đánh giá cho quán'}
                </button>
              </form>
            )}
          </section>
        )}

        {/* Order Details Summary Card */}
        <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Chi tiết đơn hàng
            </h3>
            <span className="text-xs font-semibold text-slate-600">
              {order.fulfillment === 'table'
                ? order.tableName || 'Tại bàn'
                : order.fulfillment === 'pickup'
                  ? 'Tự đến lấy tại quán'
                  : 'Giao tận nơi'}
            </span>
          </div>

          {order.fulfillment !== 'table' && (
            <div className="text-xs text-slate-600 space-y-1 bg-slate-50 rounded-xl p-3 border border-slate-100">
              <p className="font-bold text-slate-900">
                {order.customerName} · {order.customerPhone}
              </p>
              {order.customerAddress && (
                <p className="flex items-start gap-1.5 text-slate-600">
                  <MapPin className="w-3.5 h-3.5 mt-0.5 text-slate-400 shrink-0" />
                  <span>{order.customerAddress}</span>
                </p>
              )}
              {order.orderNote && (
                <p className="text-amber-700 font-medium">Ghi chú: {order.orderNote}</p>
              )}
            </div>
          )}

          <div className="divide-y divide-slate-100">
            {order.items.map((it) => (
              <div key={it.lineId} className="py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">
                    {it.quantity}x {it.menuItemName}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {it.isDrink ? `Size ${it.size} · Đường ${it.sugar} · Đá ${it.ice}` : it.unit || 'Phần'}
                    {it.toppings?.length ? ` · + ${it.toppings.map((t) => t.name).join(', ')}` : ''}
                  </p>
                  {it.note && (
                    <p className="text-[11px] text-amber-700 mt-0.5">Ghi chú: {it.note}</p>
                  )}
                </div>
                <span className="text-xs sm:text-sm font-bold text-slate-800 tabular-nums shrink-0">
                  {formatVnd(it.lineTotal)}
                </span>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Tạm tính</span>
              <span className="tabular-nums font-medium">{formatVnd(order.subtotal)}</span>
            </div>
            {order.fulfillment === 'delivery' && (
              <div className="flex justify-between text-slate-600">
                <span>Phí giao hàng</span>
                <span className="tabular-nums font-medium">
                  {order.shippingFee > 0 ? formatVnd(order.shippingFee) : 'Miễn phí'}
                </span>
              </div>
            )}
            {order.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>
                  Giảm giá {order.voucherCode ? `(${order.voucherCode})` : ''}
                </span>
                <span className="tabular-nums font-semibold">-{formatVnd(order.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-1.5 border-t border-dashed border-slate-200">
              <span>Tổng thanh toán</span>
              <span className="text-blue-600 tabular-nums">{formatVnd(order.totalAmount)}</span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Phương thức</span>
              <span className="font-semibold">
                {order.paymentMethod === 'vietqr' ? 'Chuyển khoản VietQR' : 'Tiền mặt / COD'}
              </span>
            </div>
          </div>
        </section>

        <div className="text-center pt-1">
          <a
            href={backToMenuUrl}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-5 py-3 text-xs font-bold shadow-sm transition"
          >
            <Coffee className="w-4 h-4" />
            Đặt thêm đơn mới
          </a>
        </div>
      </main>
    </div>
  );
}
