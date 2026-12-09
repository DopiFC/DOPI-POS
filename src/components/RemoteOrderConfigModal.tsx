import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  PauseCircle,
  QrCode,
  RefreshCw,
  Save,
  Truck,
  X,
} from 'lucide-react';
import type { DeliverySettings, StoreProfile } from '../types/pos';
import { dopiBackend } from '../services/backend';
import { formatVnd, resolveDeliverySettings } from '../utils/posMath';
import { buildDeliveryOrderUrl } from '../utils/posFeatureMath';

interface RemoteOrderConfigModalProps {
  store: StoreProfile;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function RemoteOrderConfigModal({ store, onClose, onNotify }: RemoteOrderConfigModalProps) {
  const initial = resolveDeliverySettings(store.deliverySettings);
  const [onlineOpen, setOnlineOpen] = useState<boolean>(initial.onlineOpen);
  const [pausedMessage, setPausedMessage] = useState<string>(initial.pausedMessage || '');
  const [estimatedTimeText, setEstimatedTimeText] = useState<string>(initial.estimatedTimeText || '15 - 25 phút');
  const [defaultShippingFee, setDefaultShippingFee] = useState<string>(String(initial.defaultShippingFee));
  const [freeshipThreshold, setFreeshipThreshold] = useState<string>(String(initial.freeshipThreshold));
  const [minOrderAmount, setMinOrderAmount] = useState<string>(String(initial.minOrderAmount));
  const [saving, setSaving] = useState(false);
  const [syncingMenu, setSyncingMenu] = useState(false);

  const qrContainerRef = useRef<HTMLDivElement | null>(null);
  const cardCaptureRef = useRef<HTMLDivElement | null>(null);
  const [qrReady, setQrReady] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const storeIdentifier = store.storeCode || store.id;
  const deliveryUrl = buildDeliveryOrderUrl(storeIdentifier);

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;

    const tryRenderQr = () => {
      if (cancelled) return;
      const container = qrContainerRef.current;
      if (!container) return;

      if (typeof window.QRCode === 'function') {
        try {
          container.innerHTML = '';
          new window.QRCode(container, {
            text: deliveryUrl,
            width: 156,
            height: 156,
            colorDark: '#0f172a',
            colorLight: '#ffffff',
            correctLevel: window.QRCode.CorrectLevel?.M ?? 0,
          });
          const img = container.querySelector('img');
          if (img) {
            img.style.display = 'block';
            img.style.margin = '0 auto';
          }
          setQrReady(true);
          setQrFailed(false);
          return;
        } catch {
          setQrFailed(true);
          return;
        }
      }

      attempts += 1;
      if (attempts < 25) {
        setTimeout(tryRenderQr, 150);
      } else {
        setQrFailed(true);
      }
    };

    tryRenderQr();
    return () => {
      cancelled = true;
    };
  }, [deliveryUrl]);

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(deliveryUrl);
      onNotify('success', 'Đã copy link đặt hàng từ xa để gửi Zalo/Facebook');
    } catch {
      onNotify('info', `Link đặt hàng: ${deliveryUrl}`);
    }
  }

  async function handleDownloadPng() {
    const el = cardCaptureRef.current;
    if (!el) return;
    if (typeof window.html2canvas !== 'function') {
      onNotify('error', 'Thư viện xuất ảnh đang tải, vui lòng thử lại sau 2 giây.');
      return;
    }
    setDownloading(true);
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      const canvas = await window.html2canvas(el, {
        backgroundColor: '#ffffff',
        scale: 2,
        useCORS: true,
        logging: false,
        scrollX: 0,
        scrollY: 0,
        onclone: (clonedDoc: Document) => {
          clonedDoc.querySelectorAll('style').forEach((styleTag) => {
            if (styleTag.textContent && /(oklch|oklab|color-mix)\(/i.test(styleTag.textContent)) {
              styleTag.textContent = styleTag.textContent
                .replace(/oklch\([^)]*\)/gi, '#0f172a')
                .replace(/oklab\([^)]*\)/gi, '#0f172a')
                .replace(/color-mix\([^)]*\)/gi, '#e2e8f0');
            }
          });
        },
      });
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `qr-dat-hang-${storeIdentifier.toLowerCase()}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onNotify('success', 'Đã tải ảnh QR đặt hàng từ xa của quán');
    } catch {
      onNotify('error', 'Không thể tạo ảnh PNG thẻ QR. Vui lòng thử lại.');
    } finally {
      setDownloading(false);
    }
  }

  async function handleSyncMenuSnapshotNow() {
    setSyncingMenu(true);
    try {
      const snap = await dopiBackend.syncPublicMenuSnapshot(store.id);
      onNotify('success', `Đã làm mới menu công khai (${snap.menuItems.length} món, ${snap.vouchers.length} voucher).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Không thể đồng bộ menu công khai.');
    } finally {
      setSyncingMenu(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const shipFee = Math.max(0, Math.round(Number(defaultShippingFee) || 0));
    const freeship = Math.max(0, Math.round(Number(freeshipThreshold) || 0));
    const minOrder = Math.max(0, Math.round(Number(minOrderAmount) || 0));

    const payload: DeliverySettings = {
      onlineOpen,
      pausedMessage:
        pausedMessage.trim() || 'Quán đang quá tải, vui lòng quay lại sau ít phút.',
      estimatedTimeText: estimatedTimeText.trim() || '15 - 25 phút',
      defaultShippingFee: shipFee,
      freeshipThreshold: freeship,
      minOrderAmount: minOrder,
    };

    setSaving(true);
    try {
      await dopiBackend.updateStoreProfile(store.id, { deliverySettings: payload });
      onNotify('success', 'Đã lưu cài đặt đặt hàng từ xa & đồng bộ menu cho khách.');
      onClose();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Không thể lưu cài đặt giao hàng.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Link Đặt Hàng Từ Xa & Cài Đặt Giao Hàng"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2.5 sm:p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Truck className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Link Đặt Hàng Từ Xa & Cài Đặt Giao Hàng
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                Quán {store.name} · Mã {storeIdentifier}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveSettings} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* Cột trái: Thẻ QR Cửa hàng + Copy Link */}
            <div className="md:col-span-5 flex flex-col items-center bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
              <div
                ref={cardCaptureRef}
                style={{
                  width: '100%',
                  maxWidth: '272px',
                  backgroundColor: '#ffffff',
                  border: '2px solid #e2e8f0',
                  borderRadius: '18px',
                  overflow: 'hidden',
                  color: '#0f172a',
                  fontFamily: "'Be Vietnam Pro', 'Inter', sans-serif",
                }}
              >
                <div
                  style={{
                    background: 'linear-gradient(135deg, #0f172a 0%, #1d4ed8 100%)',
                    padding: '12px 14px 10px',
                    textAlign: 'center',
                    color: '#ffffff',
                  }}
                >
                  {store.logoBase64 && (
                    <img
                      src={store.logoBase64}
                      alt={store.name}
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '10px',
                        objectFit: 'cover',
                        margin: '0 auto 5px',
                        border: '2px solid rgba(255,255,255,0.45)',
                        backgroundColor: '#ffffff',
                      }}
                    />
                  )}
                  <div style={{ fontSize: '14px', fontWeight: 800, lineHeight: 1.25 }}>
                    {store.name}
                  </div>
                  <div style={{ marginTop: '2px', fontSize: '10px', opacity: 0.9 }}>
                    {store.address || `Mã quán: ${storeIdentifier}`}
                  </div>
                </div>

                <div style={{ padding: '12px 14px', textAlign: 'center', backgroundColor: '#ffffff' }}>
                  <div
                    style={{
                      display: 'inline-block',
                      padding: '3px 12px',
                      borderRadius: '999px',
                      backgroundColor: '#ecfdf5',
                      border: '1px solid #a7f3d0',
                      color: '#047857',
                      fontSize: '11px',
                      fontWeight: 800,
                    }}
                  >
                    ĐẶT ONLINE · GIAO TẬN NƠI
                  </div>

                  <div
                    style={{
                      margin: '10px auto',
                      padding: '8px',
                      width: '176px',
                      minHeight: '176px',
                      borderRadius: '12px',
                      border: '1px solid #e2e8f0',
                      backgroundColor: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div ref={qrContainerRef} />
                    {!qrReady && !qrFailed && (
                      <span style={{ fontSize: '11px', color: '#94a3b8' }}>Đang tạo mã QR...</span>
                    )}
                    {qrFailed && (
                      <div style={{ padding: '8px', fontSize: '11px', color: '#dc2626' }}>
                        <QrCode className="w-6 h-6 mx-auto mb-1 opacity-50" />
                        Không tải được QRCode JS
                      </div>
                    )}
                  </div>

                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#0f172a' }}>
                    Quét mã để xem Menu & Đặt giao ngay
                  </div>
                  <div style={{ marginTop: '3px', fontSize: '10px', color: '#64748b' }}>
                    Dự kiến: {estimatedTimeText || '15 - 25 phút'} · Ship{' '}
                    {Number(defaultShippingFee) > 0
                      ? formatVnd(Number(defaultShippingFee))
                      : 'Miễn phí'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={downloading}
                className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {downloading ? 'Đang xuất ảnh PNG...' : 'Tải ảnh QR đăng bài / in poster'}
              </button>
            </div>

            {/* Cột phải: Link & Cấu hình giao hàng */}
            <div className="md:col-span-7 space-y-4">
              {/* Fixed Delivery URL */}
              <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-blue-900">
                    Link đặt hàng cố định của quán
                  </span>
                  <button
                    type="button"
                    onClick={handleSyncMenuSnapshotNow}
                    disabled={syncingMenu}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingMenu ? 'animate-spin' : ''}`} />
                    Đồng bộ menu ngay
                  </button>
                </div>
                <input
                  readOnly
                  value={deliveryUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full px-3 py-2 text-[11px] font-mono bg-white border border-blue-200 rounded-lg text-slate-700"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="flex-1 py-2 px-3 rounded-lg bg-white hover:bg-blue-100/60 border border-blue-200 text-blue-700 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy Link gửi Zalo/FB
                  </button>
                  <a
                    href={deliveryUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="py-2 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Mở thử
                  </a>
                </div>
              </div>

              {/* Online Open/Pause Switch */}
              <div
                className={`p-3.5 rounded-xl border transition ${
                  onlineOpen
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : 'bg-amber-50/80 border-amber-200'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {onlineOpen ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    ) : (
                      <PauseCircle className="w-5 h-5 text-amber-600 shrink-0" />
                    )}
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        {onlineOpen ? 'Đang mở nhận đơn Online' : 'Tạm ngưng nhận đơn Online'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {onlineOpen
                          ? 'Khách truy cập link có thể chọn món và gửi đơn ngay'
                          : 'Khóa nút đặt hàng và hiển thị lời nhắn tạm ngưng'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOnlineOpen((v) => !v)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition cursor-pointer shrink-0 ${
                      onlineOpen
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-amber-600 text-white hover:bg-amber-700'
                    }`}
                  >
                    {onlineOpen ? 'Đang bật' : 'Đang tắt'}
                  </button>
                </div>

                {!onlineOpen && (
                  <div className="mt-3">
                    <label className="block text-[11px] font-semibold text-amber-900 mb-1">
                      Lời nhắn hiển thị cho khách khi tạm ngưng
                    </label>
                    <input
                      type="text"
                      value={pausedMessage}
                      onChange={(e) => setPausedMessage(e.target.value)}
                      placeholder="VD: Quán đang quá tải, vui lòng quay lại sau 30 phút"
                      className="w-full px-3 py-2 text-xs bg-white border border-amber-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>
                )}
              </div>

              {/* ETA */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  Thời gian giao / chuẩn bị dự kiến
                </label>
                <input
                  type="text"
                  value={estimatedTimeText}
                  onChange={(e) => setEstimatedTimeText(e.target.value)}
                  placeholder="15 - 25 phút"
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {['10 - 15 phút', '15 - 25 phút', '25 - 40 phút'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setEstimatedTimeText(preset)}
                      className="px-2 py-0.5 text-[11px] rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Shipping Fees Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Phí ship mặc định (đ)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={defaultShippingFee}
                    onChange={(e) => setDefaultShippingFee(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold tabular-nums bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Freeship từ đơn (đ)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={5000}
                    value={freeshipThreshold}
                    onChange={(e) => setFreeshipThreshold(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold tabular-nums bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-0.5">0 = không freeship</p>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Đơn tối thiểu giao (đ)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={5000}
                    value={minOrderAmount}
                    onChange={(e) => setMinOrderAmount(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold tabular-nums bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-0.5">0 = không giới hạn</p>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col-reverse sm:flex-row justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Đang lưu...' : 'Lưu cài đặt đặt hàng'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
