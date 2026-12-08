import { useMemo, useRef, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import type { Order, OrderItem, StoreProfile } from '../types/pos';
import {
  encodeCode39Bars,
  formatInvoiceAmount,
  getSalesChannelLabel,
  isItemCancelled,
  numberToVietnameseWords,
} from '../utils/posMath';

interface ThermalReceiptProps {
  order: Order;
  items: OrderItem[];
  store: StoreProfile;
  isProforma?: boolean;
  onClose: () => void;
}

const RECEIPT_FONT_STACK = '"Be Vietnam Pro", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const RECEIPT_MONO_STACK = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

function formatInvoiceDateTime(ts: number): string {
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function getPaymentMethodLabel(method?: Order['paymentMethod']): string {
  switch (method) {
    case 'cash':
      return 'Tiền mặt';
    case 'transfer':
      return 'Chuyển khoản';
    case 'mixed':
      return 'Tiền mặt + CK';
    case 'debt':
      return 'Ghi nợ';
    default:
      return '';
  }
}

/** Crisp SVG serrated thermal paper edge — renders deterministically on screen and in html2canvas PNG */
function ThermalSerratedEdge({ position }: { position: 'top' | 'bottom' }) {
  const teethCount = 34;
  const toothWidth = 10;
  const height = 7;
  const totalW = teethCount * toothWidth;

  const polygonPoints = useMemo(() => {
    const pts: string[] = [];
    if (position === 'top') {
      pts.push(`0,${height}`);
      for (let i = 0; i < teethCount; i++) {
        const xMid = i * toothWidth + toothWidth / 2;
        const xEnd = (i + 1) * toothWidth;
        pts.push(`${xMid},0`);
        pts.push(`${xEnd},${height}`);
      }
      pts.push(`${totalW},${height}`);
    } else {
      pts.push(`0,0`);
      pts.push(`${totalW},0`);
      for (let i = teethCount - 1; i >= 0; i--) {
        const xMid = i * toothWidth + toothWidth / 2;
        const xStart = i * toothWidth;
        pts.push(`${xMid},${height}`);
        pts.push(`${xStart},0`);
      }
    }
    return pts.join(' ');
  }, [position, teethCount, toothWidth, height, totalW]);

  const ridgePath = useMemo(() => {
    const segs: string[] = [];
    if (position === 'top') {
      segs.push(`M 0 ${height}`);
      for (let i = 0; i < teethCount; i++) {
        segs.push(`L ${i * toothWidth + toothWidth / 2} 0.5`);
        segs.push(`L ${(i + 1) * toothWidth} ${height}`);
      }
    } else {
      segs.push(`M 0 0`);
      for (let i = 0; i < teethCount; i++) {
        segs.push(`L ${i * toothWidth + toothWidth / 2} ${height - 0.5}`);
        segs.push(`L ${(i + 1) * toothWidth} 0`);
      }
    }
    return segs.join(' ');
  }, [position, teethCount, toothWidth, height]);

  return (
    <svg
      viewBox={`0 0 ${totalW} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className="receipt-serrated-edge block w-full"
      style={{
        display: 'block',
        width: '100%',
        height: `${height}px`,
        backgroundColor: 'transparent',
      }}
    >
      <polygon points={polygonPoints} fill="#ffffff" />
      <path d={ridgePath} fill="none" stroke="#cbd5e1" strokeWidth="1" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Pure SVG Code 39 barcode generated from orderCode (zero external library) */
function ReceiptBarcodeSvg({ code, compact }: { code: string; compact: boolean }) {
  const encoded = useMemo(() => encodeCode39Bars(code), [code]);
  const barHeight = compact ? 32 : 40;

  return (
    <div style={{ textAlign: 'center', marginTop: '10px', marginBottom: '6px' }}>
      <svg
        viewBox={`0 0 ${encoded.totalWidth} ${barHeight}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Mã vạch đơn hàng ${encoded.normalizedText}`}
        style={{
          display: 'block',
          margin: '0 auto',
          width: compact ? '84%' : '76%',
          maxWidth: compact ? '196px' : '250px',
          height: `${barHeight}px`,
        }}
      >
        <rect x="0" y="0" width={encoded.totalWidth} height={barHeight} fill="#ffffff" />
        {encoded.bars.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x}
            y={0}
            width={bar.width}
            height={barHeight}
            fill="#0f172a"
          />
        ))}
      </svg>
      <div
        style={{
          marginTop: '4px',
          fontFamily: RECEIPT_MONO_STACK,
          fontSize: compact ? '9.5px' : '10.5px',
          fontWeight: 600,
          letterSpacing: '2px',
          color: '#334155',
        }}
      >
        {encoded.normalizedText}
      </div>
    </div>
  );
}

export function ThermalReceiptModal({
  order,
  items,
  store,
  isProforma = false,
  onClose,
}: ThermalReceiptProps) {
  const [paperSize, setPaperSize] = useState<'standard' | 'k80' | 'k58'>('standard');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const receiptRef = useRef<HTMLDivElement | null>(null);

  const activeItems = items.filter((i) => !isItemCancelled(i));
  const totalQty = activeItems.reduce((sum, i) => sum + (i.quantity || 0), 0);
  const itemsSubtotal = activeItems.reduce(
    (sum, i) => sum + Math.round(i.unitPrice || 0) * (i.quantity || 0),
    0
  );
  const displaySubtotal = itemsSubtotal > 0 ? itemsSubtotal : order.subtotal || 0;
  const promoDiscount = order.discountAmount || 0;
  const loyaltyDiscount = order.pointsDiscount || 0;
  const totalDiscount = promoDiscount + loyaltyDiscount;
  const shippingFee = order.delivery?.shippingFee || 0;
  const vatAmount = order.vatAmount || 0;
  const totalPayable =
    order.totalAmount || Math.max(0, displaySubtotal - totalDiscount + shippingFee + vatAmount);

  const paidAmount = isProforma
    ? 0
    : order.paymentMethod === 'debt'
      ? 0
      : order.orderType === 'online' && order.delivery?.deliveryStatus !== 'completed'
        ? 0
        : order.status === 'paid'
          ? totalPayable
          : Math.max(0, (order.cashPaid || 0) + (order.transferPaid || 0) - (order.changeGiven || 0));

  const receivedAmount =
    order.paymentMethod === 'cash' && (order.cashPaid || 0) > 0
      ? order.cashPaid
      : paidAmount;
  const changeGiven = Math.max(0, order.changeGiven || 0);
  const remainingAmount = Math.max(0, totalPayable - paidAmount);

  const invoiceNote = (order.orderNote || '').trim();
  const displayCustomer = (order.customerName || '').trim() || 'Khách lẻ';
  const saleDateStr = formatInvoiceDateTime(order.paidAt || order.createdAt || Date.now());
  const amountWords = numberToVietnameseWords(totalPayable);
  const channelLabel = getSalesChannelLabel(order.channel);
  const channelAndTable =
    order.orderType === 'online'
      ? `Online (${order.delivery?.carrier || channelLabel})`
      : order.tableName
        ? order.channel && order.channel !== 'dine_in'
          ? `${channelLabel} · ${order.tableName}`
          : order.tableName
        : channelLabel;

  const paymentMethodLabel = getPaymentMethodLabel(order.paymentMethod);

  const wifiName = (store.wifiName || '').trim();
  const wifiPassword = (store.wifiPassword || '').trim();
  const wifiDisplayText =
    wifiName && wifiPassword
      ? `Wi-Fi: ${wifiName} · Pass: ${wifiPassword}`
      : wifiName
        ? `Wi-Fi: ${wifiName}`
        : wifiPassword
          ? `Pass Wi-Fi: ${wifiPassword}`
          : '';

  const thankYouText = (store.receiptFooter || '').trim() || 'Cảm ơn quý khách! Hẹn gặp lại.';

  const isCompactPaper = paperSize === 'k58';
  const isK80 = paperSize === 'k80';

  const baseFontPx = isCompactPaper ? 10.5 : isK80 ? 11.5 : 12.5;
  const storeNamePx = isCompactPaper ? 14 : isK80 ? 15.5 : 17;
  const titlePx = isCompactPaper ? 12.5 : isK80 ? 14 : 15;
  const totalPx = isCompactPaper ? 14.5 : isK80 ? 16 : 18;
  const logoSize = isCompactPaper ? 42 : isK80 ? 48 : 54;
  const bodyPadX = isCompactPaper ? 12 : isK80 ? 16 : 22;
  const bodyPadTop = isCompactPaper ? 12 : isK80 ? 16 : 20;
  const bodyPadBottom = isCompactPaper ? 20 : isK80 ? 24 : 28;

  async function handleDownloadPng() {
    if (!receiptRef.current) return;
    setDownloadError('');
    if (typeof window.html2canvas !== 'function') {
      setDownloadError('Thư viện xuất ảnh đang tải, vui lòng thử lại sau 2 giây.');
      return;
    }
    setDownloading(true);
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      const targetEl = receiptRef.current;
      const fullHeight = Math.ceil(targetEl.scrollHeight);
      const canvas = await window.html2canvas(targetEl, {
        backgroundColor: '#eef2f6',
        scale: 2,
        useCORS: true,
        logging: false,
        scrollX: 0,
        scrollY: 0,
        height: fullHeight,
        windowHeight: Math.max(document.documentElement.scrollHeight, fullHeight + 240),
        onclone: (clonedDoc: Document) => {
          clonedDoc.documentElement.style.backgroundColor = '#eef2f6';
          clonedDoc.body.style.backgroundColor = '#eef2f6';
          // Sanitize Tailwind v4 oklch/oklab/color-mix tokens in cloned stylesheets so html2canvas 1.4.1 renders cleanly
          clonedDoc.querySelectorAll('style').forEach((styleTag) => {
            if (styleTag.textContent && /(oklch|oklab|color-mix)\(/i.test(styleTag.textContent)) {
              styleTag.textContent = styleTag.textContent
                .replace(/oklch\([^)]*\)/gi, '#0f172a')
                .replace(/oklab\([^)]*\)/gi, '#0f172a')
                .replace(/color-mix\([^)]*\)/gi, '#e2e8f0');
            }
          });
          const clonedReceipt = clonedDoc.getElementById('dopi-thermal-receipt');
          if (clonedReceipt) {
            clonedReceipt.style.boxShadow = 'none';
            clonedReceipt.style.fontFamily = RECEIPT_FONT_STACK;
            clonedReceipt.style.letterSpacing = '0px';
            clonedReceipt.style.height = 'auto';
            clonedReceipt.style.maxHeight = 'none';
            clonedReceipt.style.overflow = 'visible';
            let parent = clonedReceipt.parentElement;
            while (parent && parent !== clonedDoc.body) {
              parent.style.maxHeight = 'none';
              parent.style.height = 'auto';
              parent.style.overflow = 'visible';
              parent.style.boxShadow = 'none';
              parent = parent.parentElement;
            }
          }
        },
      });
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `hoa-don-${order.orderCode || 'dopi'}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      setDownloadError('Không thể tạo ảnh hóa đơn. Vui lòng thử In hoặc chụp màn hình.');
    } finally {
      setDownloading(false);
    }
  }

  const widthClass =
    paperSize === 'k58'
      ? 'w-[264px] receipt-k58'
      : paperSize === 'k80'
        ? 'w-[342px] receipt-k80'
        : 'w-full max-w-[408px]';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
      className="fixed inset-0 z-[85] flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/60"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-[0_16px_48px_rgba(15,23,42,0.2)] overflow-hidden flex flex-col max-h-[94vh]">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-200 shrink-0 bg-white">
          <div className="min-w-0">
            <h2 id="receipt-modal-title" className="text-[15px] font-bold text-[#0F172A] truncate">
              {isProforma ? 'Phiếu tạm tính' : 'Xem & Xuất Hóa Đơn'}
            </h2>
            <p className="text-[11px] text-[#64748B] truncate">
              Café Thermal Pro · Hỗ trợ khổ Chuẩn / K80 / K58
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center p-0.5 bg-slate-100 rounded-lg text-[11px] font-semibold">
              {[
                { id: 'standard', label: 'Chuẩn' },
                { id: 'k80', label: 'K80' },
                { id: 'k58', label: 'K58' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaperSize(opt.id as typeof paperSize)}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    paperSize === opt.id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng xem trước hóa đơn"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Preview Area (block container + generous bottom padding so footer is NEVER clipped) */}
        <div className="flex-1 overflow-y-auto bg-[#EEF2F6] px-3 sm:px-6 pt-5 pb-12">
          <div
            ref={receiptRef}
            id="dopi-thermal-receipt"
            className={`mx-auto ${widthClass}`}
            style={{
              fontFamily: RECEIPT_FONT_STACK,
              fontSize: `${baseFontPx}px`,
              lineHeight: 1.45,
              color: '#0f172a',
              backgroundColor: 'transparent',
              boxSizing: 'border-box',
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '0px',
              filter: 'drop-shadow(0 6px 18px rgba(15, 23, 42, 0.08))',
            }}
          >
            {/* Top Serrated Thermal Paper Edge */}
            <ThermalSerratedEdge position="top" />

            {/* Thermal Paper White Body */}
            <div
              className="receipt-paper-body"
              style={{
                backgroundColor: '#ffffff',
                borderLeft: '1px solid #cbd5e1',
                borderRight: '1px solid #cbd5e1',
                paddingTop: `${bodyPadTop}px`,
                paddingRight: `${bodyPadX}px`,
                paddingBottom: `${bodyPadBottom}px`,
                paddingLeft: `${bodyPadX}px`,
              }}
            >
              {/* 1. Centered Store Header */}
              <div style={{ textAlign: 'center', marginBottom: '12px' }}>
                {store.logoBase64 && (
                  <div
                    style={{
                      width: `${logoSize}px`,
                      height: `${logoSize}px`,
                      borderRadius: '9999px',
                      overflow: 'hidden',
                      border: '1.5px solid #e2e8f0',
                      margin: '0 auto 8px auto',
                      backgroundColor: '#ffffff',
                    }}
                  >
                    <img
                      src={store.logoBase64}
                      alt={store.name}
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        display: 'block',
                      }}
                    />
                  </div>
                )}

                <div
                  style={{
                    fontSize: `${storeNamePx}px`,
                    fontWeight: 800,
                    color: '#0f172a',
                    textTransform: 'uppercase',
                    lineHeight: 1.25,
                    letterSpacing: '0.3px',
                  }}
                >
                  {store.name || 'DOPI POS'}
                </div>

                {store.address && (
                  <div
                    style={{
                      fontSize: `${Math.max(9.5, baseFontPx - 1.5)}px`,
                      color: '#334155',
                      marginTop: '3px',
                      lineHeight: 1.35,
                    }}
                  >
                    {store.address}
                  </div>
                )}

                {store.phone && (
                  <div
                    style={{
                      fontSize: `${Math.max(9.5, baseFontPx - 1.5)}px`,
                      color: '#334155',
                      marginTop: '1px',
                    }}
                  >
                    ĐT: <strong style={{ fontWeight: 600, color: '#0f172a' }}>{store.phone}</strong>
                  </div>
                )}
              </div>

              {/* 2. Dashed Separator & Centered Title */}
              <div
                style={{
                  borderTop: '1px dashed #0f172a',
                  paddingTop: '9px',
                  paddingBottom: '9px',
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    fontSize: `${titlePx}px`,
                    fontWeight: 800,
                    color: '#0f172a',
                    letterSpacing: '0.6px',
                  }}
                >
                  {isProforma ? 'PHIẾU TẠM TÍNH' : 'PHIẾU THANH TOÁN'}
                </div>
              </div>

              {/* 3. Order Metadata (Clean 2-Column Layout) */}
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: `${Math.max(9.5, baseFontPx - 1)}px`,
                  marginBottom: '10px',
                }}
              >
                <tbody>
                  <tr>
                    <td style={{ padding: '2px 6px 2px 0', color: '#334155', verticalAlign: 'top' }}>
                      Mã đơn:{' '}
                      <strong style={{ color: '#0f172a', fontWeight: 700, fontFamily: RECEIPT_MONO_STACK }}>
                        {order.orderCode}
                      </strong>
                    </td>
                    <td
                      style={{
                        padding: '2px 0 2px 6px',
                        color: '#334155',
                        textAlign: 'right',
                        verticalAlign: 'top',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Ngày: <span style={{ color: '#0f172a', fontWeight: 600 }}>{saleDateStr}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style={{ padding: '2px 6px 2px 0', color: '#334155', verticalAlign: 'top' }}>
                      Khách: <strong style={{ color: '#0f172a', fontWeight: 600 }}>{displayCustomer}</strong>
                      {order.customerPhone ? (
                        <span style={{ color: '#475569' }}> · {order.customerPhone}</span>
                      ) : null}
                    </td>
                    <td
                      style={{
                        padding: '2px 0 2px 6px',
                        color: '#334155',
                        textAlign: 'right',
                        verticalAlign: 'top',
                      }}
                    >
                      Kênh / Bàn: <strong style={{ color: '#0f172a', fontWeight: 600 }}>{channelAndTable}</strong>
                    </td>
                  </tr>
                  {order.delivery?.address && (
                    <tr>
                      <td colSpan={2} style={{ padding: '3px 0 1px 0', color: '#334155' }}>
                        Giao tới: <span style={{ color: '#0f172a' }}>{order.delivery.address}</span>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>

              {/* 4. Thermal Pro Item List (Borderless Dashed Dividers) */}
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  tableLayout: 'fixed',
                  fontSize: `${Math.max(10, baseFontPx - 0.5)}px`,
                }}
              >
                <colgroup>
                  <col style={{ width: isCompactPaper ? '50%' : '52%' }} />
                  <col style={{ width: isCompactPaper ? '24%' : '23%' }} />
                  <col style={{ width: isCompactPaper ? '26%' : '25%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th
                      style={{
                        textAlign: 'left',
                        fontWeight: 700,
                        color: '#0f172a',
                        padding: '6px 4px 6px 0',
                        borderTop: '1px dashed #0f172a',
                        borderBottom: '1px dashed #0f172a',
                        fontSize: `${Math.max(9.5, baseFontPx - 1)}px`,
                      }}
                    >
                      Món / SL
                    </th>
                    <th
                      style={{
                        textAlign: 'right',
                        fontWeight: 700,
                        color: '#0f172a',
                        padding: '6px 4px',
                        borderTop: '1px dashed #0f172a',
                        borderBottom: '1px dashed #0f172a',
                        fontSize: `${Math.max(9.5, baseFontPx - 1)}px`,
                      }}
                    >
                      Đ.Giá
                    </th>
                    <th
                      style={{
                        textAlign: 'right',
                        fontWeight: 700,
                        color: '#0f172a',
                        padding: '6px 0 6px 4px',
                        borderTop: '1px dashed #0f172a',
                        borderBottom: '1px dashed #0f172a',
                        fontSize: `${Math.max(9.5, baseFontPx - 1)}px`,
                      }}
                    >
                      T.Tiền
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activeItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={3}
                        style={{
                          textAlign: 'center',
                          color: '#64748b',
                          padding: '12px 0',
                        }}
                      >
                        Chưa có món trong đơn hàng
                      </td>
                    </tr>
                  ) : (
                    activeItems.map((item, idx) => {
                      const unitPrice = Math.round(item.unitPrice || 0);
                      const originalUnitPrice =
                        item.originalPrice && item.originalPrice > unitPrice
                          ? Math.round(item.originalPrice)
                          : 0;
                      const lineTotal = unitPrice * (item.quantity || 0);
                      const isLastItem = idx === activeItems.length - 1;

                      const subDetails = [
                        item.size ? `Size ${item.size}` : '',
                        item.sugar ? `Đường ${item.sugar}` : '',
                        item.ice ? item.ice : '',
                        ...(item.toppings || []).map((t) => `+${t.name}`),
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      const rowBorderStyle = isLastItem ? 'none' : '1px dashed #cbd5e1';

                      return (
                        <tr key={item.id}>
                          <td
                            style={{
                              padding: '7px 4px 7px 0',
                              verticalAlign: 'top',
                              borderBottom: rowBorderStyle,
                              wordBreak: 'break-word',
                            }}
                          >
                            <div style={{ fontWeight: 700, color: '#0f172a', lineHeight: 1.3 }}>
                              {item.menuItemName}
                              {item.unit ? (
                                <span style={{ fontWeight: 400, color: '#475569' }}> ({item.unit})</span>
                              ) : null}
                            </div>
                            <div
                              style={{
                                marginTop: '2px',
                                fontSize: `${Math.max(9, baseFontPx - 1.5)}px`,
                                color: '#475569',
                                lineHeight: 1.35,
                              }}
                            >
                              <strong
                                style={{
                                  color: '#0f172a',
                                  fontWeight: 700,
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                SL: {item.quantity}
                              </strong>
                              {subDetails ? <span> · {subDetails}</span> : null}
                            </div>
                            {item.note && (
                              <div
                                style={{
                                  marginTop: '1px',
                                  fontSize: `${Math.max(9, baseFontPx - 1.8)}px`,
                                  color: '#475569',
                                  fontStyle: 'italic',
                                  lineHeight: 1.3,
                                }}
                              >
                                Ghi chú: {item.note}
                              </div>
                            )}
                          </td>

                          <td
                            style={{
                              padding: '7px 4px',
                              textAlign: 'right',
                              verticalAlign: 'top',
                              borderBottom: rowBorderStyle,
                              whiteSpace: 'nowrap',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            <div style={{ color: '#0f172a', fontWeight: 500 }}>
                              {formatInvoiceAmount(unitPrice)}
                            </div>
                            {originalUnitPrice > 0 && (
                              <div
                                style={{
                                  fontSize: `${Math.max(8.5, baseFontPx - 2)}px`,
                                  color: '#64748b',
                                  textDecoration: 'line-through',
                                  marginTop: '1px',
                                }}
                              >
                                {formatInvoiceAmount(originalUnitPrice)}
                              </div>
                            )}
                          </td>

                          <td
                            style={{
                              padding: '7px 0 7px 4px',
                              textAlign: 'right',
                              verticalAlign: 'top',
                              borderBottom: rowBorderStyle,
                              whiteSpace: 'nowrap',
                              fontWeight: 700,
                              color: '#0f172a',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {formatInvoiceAmount(lineTotal)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>

              {/* 5. Totals Section (Separated by Double Dashed Line) */}
              <div
                style={{
                  marginTop: '6px',
                  borderTop: '1px dashed #0f172a',
                  paddingTop: '2px',
                }}
              >
                <div
                  style={{
                    borderTop: '1px dashed #0f172a',
                    paddingTop: '8px',
                  }}
                >
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      fontSize: `${baseFontPx}px`,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <tbody>
                      <tr>
                        <td style={{ padding: '2px 0', color: '#334155' }}>Tổng SL:</td>
                        <td style={{ padding: '2px 0', textAlign: 'right', fontWeight: 600, color: '#0f172a' }}>
                          {totalQty} món
                        </td>
                      </tr>
                      <tr>
                        <td style={{ padding: '2px 0', color: '#334155' }}>Tạm tính:</td>
                        <td style={{ padding: '2px 0', textAlign: 'right', fontWeight: 600, color: '#0f172a' }}>
                          {formatInvoiceAmount(displaySubtotal)}đ
                        </td>
                      </tr>

                      {promoDiscount > 0 && (
                        <tr>
                          <td style={{ padding: '2px 0', color: '#334155' }}>
                            Giảm giá{order.promotionCode ? ` (${order.promotionCode})` : ''}:
                          </td>
                          <td style={{ padding: '2px 0', textAlign: 'right', fontWeight: 600, color: '#0f172a' }}>
                            -{formatInvoiceAmount(promoDiscount)}đ
                          </td>
                        </tr>
                      )}

                      {loyaltyDiscount > 0 && (
                        <tr>
                          <td style={{ padding: '2px 0', color: '#334155' }}>
                            {order.loyaltyRewardName
                              ? `Ưu đãi điểm (${order.loyaltyRewardName}):`
                              : `Đổi ${order.pointsRedeemed || 0} điểm:`}
                          </td>
                          <td style={{ padding: '2px 0', textAlign: 'right', fontWeight: 600, color: '#0f172a' }}>
                            -{formatInvoiceAmount(loyaltyDiscount)}đ
                          </td>
                        </tr>
                      )}

                      {shippingFee > 0 && (
                        <tr>
                          <td style={{ padding: '2px 0', color: '#334155' }}>Phí giao hàng:</td>
                          <td style={{ padding: '2px 0', textAlign: 'right', fontWeight: 600, color: '#0f172a' }}>
                            {formatInvoiceAmount(shippingFee)}đ
                          </td>
                        </tr>
                      )}

                      {vatAmount > 0 && (
                        <tr>
                          <td style={{ padding: '2px 0', color: '#334155' }}>
                            Thuế VAT ({order.vatPercent || 0}%):
                          </td>
                          <td style={{ padding: '2px 0', textAlign: 'right', fontWeight: 600, color: '#0f172a' }}>
                            {formatInvoiceAmount(vatAmount)}đ
                          </td>
                        </tr>
                      )}

                      {/* Grand Total */}
                      <tr>
                        <td
                          style={{
                            paddingTop: '8px',
                            paddingBottom: '4px',
                            borderTop: '1px dashed #94a3b8',
                            fontWeight: 800,
                            fontSize: `${Math.max(12.5, baseFontPx + 1.5)}px`,
                            color: '#0f172a',
                          }}
                        >
                          TỔNG THANH TOÁN
                        </td>
                        <td
                          style={{
                            paddingTop: '8px',
                            paddingBottom: '4px',
                            borderTop: '1px dashed #94a3b8',
                            textAlign: 'right',
                            fontWeight: 800,
                            fontSize: `${totalPx}px`,
                            color: '#0f172a',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {formatInvoiceAmount(totalPayable)}đ
                        </td>
                      </tr>

                      {/* Payment / Change / Debt breakdown */}
                      {!isProforma && (
                        <>
                          <tr>
                            <td style={{ padding: '2px 0', color: '#334155' }}>
                              Đã thanh toán{paymentMethodLabel && paidAmount > 0 ? ` (${paymentMethodLabel})` : ''}:
                            </td>
                            <td style={{ padding: '2px 0', textAlign: 'right', fontWeight: 600, color: '#0f172a' }}>
                              {formatInvoiceAmount(receivedAmount)}đ
                            </td>
                          </tr>

                          {changeGiven > 0 && (
                            <tr>
                              <td style={{ padding: '2px 0', color: '#334155' }}>Tiền thừa:</td>
                              <td style={{ padding: '2px 0', textAlign: 'right', fontWeight: 600, color: '#0f172a' }}>
                                {formatInvoiceAmount(changeGiven)}đ
                              </td>
                            </tr>
                          )}

                          {remainingAmount > 0 && (
                            <tr>
                              <td style={{ padding: '2px 0', fontWeight: 700, color: '#0f172a' }}>
                                {order.orderType === 'online' ? 'Thu hộ (COD):' : 'Còn nợ:'}
                              </td>
                              <td style={{ padding: '2px 0', textAlign: 'right', fontWeight: 700, color: '#0f172a' }}>
                                {formatInvoiceAmount(remainingAmount)}đ
                              </td>
                            </tr>
                          )}
                        </>
                      )}
                    </tbody>
                  </table>

                  {invoiceNote && (
                    <div
                      style={{
                        marginTop: '6px',
                        padding: '5px 8px',
                        backgroundColor: '#f8fafc',
                        border: '1px dashed #cbd5e1',
                        borderRadius: '4px',
                        fontSize: `${Math.max(9.5, baseFontPx - 1.2)}px`,
                        color: '#334155',
                      }}
                    >
                      <strong>Ghi chú:</strong> {invoiceNote}
                    </div>
                  )}

                  {/* Centered Italic Vietnamese Amount in Words */}
                  <div
                    style={{
                      marginTop: '9px',
                      textAlign: 'center',
                      fontStyle: 'italic',
                      fontSize: `${Math.max(9.5, baseFontPx - 1.2)}px`,
                      color: '#334155',
                      lineHeight: 1.4,
                    }}
                  >
                    ({amountWords})
                  </div>
                </div>
              </div>

              {/* 6. Café Thermal Pro Signature Footer: Wi-Fi + SVG Barcode + Thank-You */}
              <div
                style={{
                  marginTop: '12px',
                  paddingTop: '10px',
                  borderTop: '1px dashed #0f172a',
                  textAlign: 'center',
                }}
              >
                {wifiDisplayText && (
                  <div
                    style={{
                      fontSize: `${Math.max(9.5, baseFontPx - 1)}px`,
                      fontWeight: 600,
                      color: '#0f172a',
                      marginBottom: '6px',
                      padding: '4px 8px',
                      backgroundColor: '#f8fafc',
                      borderRadius: '4px',
                      display: 'inline-block',
                    }}
                  >
                    {wifiDisplayText}
                  </div>
                )}

                <ReceiptBarcodeSvg code={order.orderCode || 'DOPI0001'} compact={isCompactPaper} />

                <div
                  style={{
                    marginTop: '8px',
                    fontSize: `${Math.max(10, baseFontPx - 0.5)}px`,
                    fontWeight: 600,
                    color: '#0f172a',
                    lineHeight: 1.45,
                  }}
                >
                  {thankYouText}
                </div>
              </div>
            </div>

            {/* Bottom Serrated Thermal Paper Edge */}
            <ThermalSerratedEdge position="bottom" />
          </div>
        </div>

        {/* Download Error Notice */}
        {downloadError && (
          <div className="px-4 py-2 bg-[#FFF1F2] border-t border-rose-200 text-xs text-[#E11D48] font-medium shrink-0">
            {downloadError}
          </div>
        )}

        {/* Modal Footer Action Buttons */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadPng}
            className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>{downloading ? 'Đang xuất ảnh...' : 'Tải ảnh hóa đơn (PNG)'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-10 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>In hóa đơn</span>
          </button>
        </div>
      </div>
    </div>
  );
}
