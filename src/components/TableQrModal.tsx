import { useEffect, useRef, useState } from 'react';
import { Copy, Download, ExternalLink, QrCode, X } from 'lucide-react';
import type { DiningTable, StoreProfile } from '../types/pos';
import { buildTableOrderUrl } from '../utils/posFeatureMath';

interface TableQrModalProps {
  store: StoreProfile;
  table: DiningTable;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function TableQrModal({ store, table, onClose, onNotify }: TableQrModalProps) {
  const qrContainerRef = useRef<HTMLDivElement | null>(null);
  const cardCaptureRef = useRef<HTMLDivElement | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [qrReady, setQrReady] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);

  const storeIdentifier = store.storeCode || store.id;
  const qrUrl = buildTableOrderUrl(storeIdentifier, table.id);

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
            text: qrUrl,
            width: 172,
            height: 172,
            colorDark: '#0f172a',
            colorLight: '#ffffff',
            correctLevel: window.QRCode.CorrectLevel?.M ?? 0,
          });
          // Ensure QRCode img/canvas renders cleanly inside html2canvas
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
  }, [qrUrl]);

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(qrUrl);
      onNotify('success', `Đã copy link gọi món của ${table.name}`);
    } catch {
      onNotify('info', `Link bàn: ${qrUrl}`);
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
      const safeName = table.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-');
      link.download = `qr-${storeIdentifier}-${safeName}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onNotify('success', `Đã tải ảnh thẻ QR của ${table.name}`);
    } catch {
      onNotify('error', 'Không thể tạo ảnh PNG thẻ QR. Vui lòng thử lại.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-md max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-4 sm:px-5 py-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Thẻ QR Để Bàn</h3>
              <p className="text-xs text-slate-500">Khách quét mã để xem menu &amp; tự gọi món</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Capture Card Area */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-3.5 flex justify-center">
          <div
            ref={cardCaptureRef}
            style={{
              width: '100%',
              maxWidth: '304px',
              backgroundColor: '#ffffff',
              border: '2px solid #e2e8f0',
              borderRadius: '20px',
              overflow: 'hidden',
              color: '#0f172a',
              fontFamily: "'Be Vietnam Pro', 'Inter', sans-serif",
              height: 'fit-content',
            }}
          >
            {/* Header Band */}
            <div
              style={{
                background: 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%)',
                padding: '14px 18px 12px',
                textAlign: 'center',
                color: '#ffffff',
              }}
            >
              {store.logoBase64 && (
                <img
                  src={store.logoBase64}
                  alt={store.name}
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '10px',
                    objectFit: 'cover',
                    margin: '0 auto 6px',
                    border: '2px solid rgba(255,255,255,0.45)',
                    backgroundColor: '#ffffff',
                  }}
                />
              )}
              <div
                style={{
                  fontSize: '15px',
                  fontWeight: 800,
                  letterSpacing: '-0.01em',
                  lineHeight: 1.25,
                }}
              >
                {store.name}
              </div>
              <div
                style={{
                  marginTop: '3px',
                  fontSize: '11px',
                  opacity: 0.9,
                  fontWeight: 500,
                }}
              >
                {store.address ? store.address : `Mã quán: ${storeIdentifier}`}
              </div>
            </div>

            {/* Table Badge + QR Body */}
            <div style={{ padding: '14px 18px 14px', textAlign: 'center', backgroundColor: '#ffffff' }}>
              <div
                style={{
                  display: 'inline-block',
                  padding: '4px 14px',
                  borderRadius: '999px',
                  backgroundColor: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1d4ed8',
                  fontSize: '14px',
                  fontWeight: 800,
                }}
              >
                {table.name}
              </div>
              {table.zone && (
                <div style={{ marginTop: '4px', fontSize: '11px', color: '#64748b', fontWeight: 500 }}>
                  Khu vực: {table.zone}
                </div>
              )}

              <div
                style={{
                  margin: '12px auto',
                  padding: '10px',
                  width: '196px',
                  minHeight: '196px',
                  borderRadius: '14px',
                  backgroundColor: '#ffffff',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div ref={qrContainerRef} className="flex items-center justify-center" />
                {!qrReady && !qrFailed && (
                  <span style={{ fontSize: '12px', color: '#64748b' }}>Đang tạo mã QR...</span>
                )}
                {qrFailed && (
                  <span style={{ fontSize: '11px', color: '#dc2626' }}>
                    Không tải được thư viện QR. Hãy dùng nút Copy Link bàn bên dưới.
                  </span>
                )}
              </div>

              <div
                style={{
                  fontSize: '13px',
                  fontWeight: 700,
                  color: '#0f172a',
                }}
              >
                Quét mã để xem Menu &amp; Gọi món
              </div>
              <div
                style={{
                  marginTop: '3px',
                  fontSize: '11px',
                  color: '#64748b',
                  lineHeight: 1.35,
                }}
              >
                Mở Camera điện thoại hoặc Zalo → Quét QR → Chọn món gửi thẳng tới quầy
              </div>
            </div>

            <div
              style={{
                borderTop: '1px dashed #cbd5e1',
                backgroundColor: '#f8fafc',
                padding: '7px 14px',
                textAlign: 'center',
                fontSize: '10px',
                color: '#64748b',
                fontWeight: 600,
              }}
            >
              DOPI POS · Đặt món nhanh tại bàn
            </div>
          </div>
        </div>

        {/* Sticky Footer: Link Preview & Actions */}
        <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-slate-100 bg-slate-50/70 space-y-2.5">
          <div className="rounded-xl bg-white border border-slate-200 px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-slate-600 truncate select-all">
              {qrUrl}
            </span>
            <a
              href={qrUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
            >
              Xem thử <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={downloading || !qrReady}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{downloading ? 'Đang xuất PNG...' : 'Tải ảnh thẻ QR (PNG)'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Copy className="w-4 h-4 shrink-0" />
              <span>Copy Link bàn</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
