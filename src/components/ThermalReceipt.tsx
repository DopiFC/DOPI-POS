import { useRef, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import type { Order, OrderItem, StoreProfile } from '../types/pos';
import {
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

function formatInvoiceDateTime(ts: number): string {
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function getStoreInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'DP';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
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
  const totalDiscount = (order.discountAmount || 0) + (order.pointsDiscount || 0);
  const shippingFee = order.delivery?.shippingFee || 0;
  const totalPayable =
    order.totalAmount || Math.max(0, displaySubtotal - totalDiscount + shippingFee + (order.vatAmount || 0));

  const paidAmount = isProforma
    ? 0
    : order.paymentMethod === 'debt'
      ? 0
      : order.orderType === 'online' && order.delivery?.deliveryStatus !== 'completed'
        ? 0
        : order.status === 'paid'
          ? totalPayable
          : Math.max(0, (order.cashPaid || 0) + (order.transferPaid || 0) - (order.changeGiven || 0));

  const remainingAmount = Math.max(0, totalPayable - paidAmount);
  const invoiceNote = (order.orderNote || '').trim();
  const displayCustomer = (order.customerName || '').trim() || 'Khách lẻ';
  const saleDateStr = formatInvoiceDateTime(order.paidAt || order.createdAt || Date.now());
  const amountWords = numberToVietnameseWords(totalPayable);
  const channelLabel = getSalesChannelLabel(order.channel);

  const isCompactPaper = paperSize === 'k58';
  const isK80 = paperSize === 'k80';

  const baseFontPx = isCompactPaper ? 10.5 : isK80 ? 11.5 : 12.5;
  const headerNamePx = isCompactPaper ? 14 : isK80 ? 15.5 : 17.5;
  const titlePx = isCompactPaper ? 13.5 : isK80 ? 15 : 16.5;
  const tableFontPx = isCompactPaper ? 10 : isK80 ? 11 : 12;
  const cellPadV = isCompactPaper ? 4 : 6;
  const cellPadH = isCompactPaper ? 4 : 7;
  const logoSize = isCompactPaper ? 38 : isK80 ? 44 : 52;

  const colWidths = isCompactPaper
    ? ['40%', '13%', '23%', '24%']
    : isK80
      ? ['42%', '13%', '22%', '23%']
      : ['45%', '13%', '20%', '22%'];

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
      const canvas = await window.html2canvas(receiptRef.current, {
        backgroundColor: '#ffffff',
        scale: 2,
        useCORS: true,
        logging: false,
        onclone: (clonedDoc: Document) => {
          clonedDoc.documentElement.style.backgroundColor = '#ffffff';
          clonedDoc.body.style.backgroundColor = '#ffffff';
          // Sanitize Tailwind v4 oklch/oklab/color-mix tokens in cloned stylesheets so html2canvas 1.4.1 renders cleanly
          clonedDoc.querySelectorAll('style').forEach((styleTag) => {
            if (styleTag.textContent && /(oklch|oklab|color-mix)\(/i.test(styleTag.textContent)) {
              styleTag.textContent = styleTag.textContent
                .replace(/oklch\([^)]*\)/gi, '#111827')
                .replace(/oklab\([^)]*\)/gi, '#111827')
                .replace(/color-mix\([^)]*\)/gi, '#e5e7eb');
            }
          });
          const receiptEl = clonedDoc.getElementById('dopi-thermal-receipt');
          if (receiptEl) {
            receiptEl.style.boxShadow = 'none';
            receiptEl.style.fontFamily = RECEIPT_FONT_STACK;
            receiptEl.style.letterSpacing = '0px';
            let parent = receiptEl.parentElement;
            while (parent && parent !== clonedDoc.body) {
              parent.style.backgroundColor = '#ffffff';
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
      ? 'w-[260px] receipt-k58'
      : paperSize === 'k80'
        ? 'w-[340px] receipt-k80'
        : 'w-full max-w-[440px]';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
      className="fixed inset-0 z-[85] flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/60"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-[0_16px_48px_rgba(15,23,42,0.18)] overflow-hidden flex flex-col max-h-[94vh]">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h2 id="receipt-modal-title" className="text-[15px] font-bold text-[#0F172A] truncate">
              {isProforma ? 'Phiếu tạm tính' : 'Xem & Xuất Hóa Đơn'}
            </h2>
            <p className="text-[11px] text-[#64748B] truncate">
              Khổ chuẩn gửi Zalo/Facebook hoặc in nhiệt K80 / K58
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

        {/* Invoice Preview Canvas (table-based layout + unified Be Vietnam Pro font to prevent all font/PNG drift) */}
        <div className="p-3 sm:p-5 bg-[#F8FAFC] flex justify-center overflow-y-auto flex-1">
          <div
            ref={receiptRef}
            id="dopi-thermal-receipt"
            className={`mx-auto ${widthClass}`}
            style={{
              fontFamily: RECEIPT_FONT_STACK,
              fontSize: `${baseFontPx}px`,
              lineHeight: 1.45,
              color: '#111827',
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '4px',
              padding: isCompactPaper ? '12px' : isK80 ? '16px' : '22px',
              boxSizing: 'border-box',
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '0px',
            }}
          >
            {/* 1. Store Header (Table layout for razor-sharp vertical alignment in screen, print, and PNG) */}
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                borderBottom: '1.5px solid #111827',
                marginBottom: '12px',
              }}
            >
              <tbody>
                <tr>
                  <td
                    style={{
                      width: `${logoSize + 10}px`,
                      verticalAlign: 'middle',
                      paddingBottom: '10px',
                    }}
                  >
                    <div
                      style={{
                        width: `${logoSize}px`,
                        height: `${logoSize}px`,
                        borderRadius: '9999px',
                        overflow: 'hidden',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#f1f5f9',
                        textAlign: 'center',
                        lineHeight: `${logoSize - 2}px`,
                        fontWeight: 700,
                        fontSize: `${isCompactPaper ? 13 : 15}px`,
                        color: '#0f172a',
                      }}
                    >
                      {store.logoBase64 ? (
                        <img
                          src={store.logoBase64}
                          alt={`Logo ${store.name}`}
                          style={{
                            width: '100%',
                            height: '100%',
                            objectFit: 'cover',
                            display: 'block',
                          }}
                        />
                      ) : (
                        getStoreInitials(store.name)
                      )}
                    </div>
                  </td>
                  <td
                    style={{
                      verticalAlign: 'middle',
                      paddingBottom: '10px',
                      paddingLeft: '4px',
                      wordBreak: 'break-word',
                    }}
                  >
                    <div
                      style={{
                        fontSize: `${headerNamePx}px`,
                        fontWeight: 700,
                        color: '#000000',
                        lineHeight: 1.25,
                      }}
                    >
                      {store.name}
                    </div>
                    {store.address && (
                      <div
                        style={{
                          fontSize: `${baseFontPx - 0.5}px`,
                          color: '#374151',
                          lineHeight: 1.35,
                          marginTop: '2px',
                        }}
                      >
                        {store.address}
                      </div>
                    )}
                    {store.phone && (
                      <div
                        style={{
                          fontSize: `${baseFontPx - 1}px`,
                          color: '#4b5563',
                          marginTop: '2px',
                        }}
                      >
                        ĐT: {store.phone}
                      </div>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* 2. Centered Invoice Title */}
            <div
              style={{
                textAlign: 'center',
                fontSize: `${titlePx}px`,
                fontWeight: 700,
                textTransform: 'uppercase',
                color: '#000000',
                letterSpacing: '0.03em',
                marginBottom: '10px',
              }}
            >
              {isProforma ? 'PHIẾU TẠM TÍNH' : 'HÓA ĐƠN BÁN HÀNG'}
            </div>

            {/* 3. Invoice Metadata Table */}
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                marginBottom: '10px',
                fontSize: `${baseFontPx - 0.5}px`,
              }}
            >
              <tbody>
                <tr>
                  <td style={{ padding: '2px 0', color: '#4b5563', width: '58%', verticalAlign: 'top' }}>
                    Khách hàng:{' '}
                    <span style={{ fontWeight: 600, color: '#000000' }}>{displayCustomer}</span>
                    {order.customerPhone ? ` (${order.customerPhone})` : ''}
                  </td>
                  <td
                    style={{
                      padding: '2px 0',
                      textAlign: 'right',
                      color: '#4b5563',
                      width: '42%',
                      verticalAlign: 'top',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Mã: <span style={{ fontWeight: 700, color: '#000000' }}>{order.orderCode}</span>
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: '2px 0', color: '#4b5563', verticalAlign: 'top' }}>
                    Ngày: <span style={{ fontWeight: 500, color: '#111827' }}>{saleDateStr}</span>
                  </td>
                  <td
                    style={{
                      padding: '2px 0',
                      textAlign: 'right',
                      color: '#4b5563',
                      verticalAlign: 'top',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Kênh: <span style={{ fontWeight: 600, color: '#000000' }}>{channelLabel}</span>
                  </td>
                </tr>
                {order.tableName && order.orderType !== 'online' && (
                  <tr>
                    <td colSpan={2} style={{ padding: '2px 0', color: '#4b5563' }}>
                      Bàn / Khu vực:{' '}
                      <span style={{ fontWeight: 600, color: '#111827' }}>{order.tableName}</span>
                    </td>
                  </tr>
                )}
                {order.delivery?.address && (
                  <tr>
                    <td colSpan={2} style={{ padding: '2px 0', color: '#4b5563', wordBreak: 'break-word' }}>
                      Giao tới: <span style={{ color: '#111827' }}>{order.delivery.address}</span>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {/* 4. Fixed-Column 4-Column Bordered Item Table */}
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                tableLayout: 'fixed',
                border: '1px solid #111827',
                fontSize: `${tableFontPx}px`,
                color: '#000000',
              }}
            >
              <colgroup>
                <col style={{ width: colWidths[0] }} />
                <col style={{ width: colWidths[1] }} />
                <col style={{ width: colWidths[2] }} />
                <col style={{ width: colWidths[3] }} />
              </colgroup>
              <thead>
                <tr style={{ backgroundColor: '#f3f4f6' }}>
                  <th
                    style={{
                      border: '1px solid #111827',
                      padding: `${cellPadV}px ${cellPadH}px`,
                      textAlign: 'left',
                      fontWeight: 700,
                      verticalAlign: 'middle',
                    }}
                  >
                    Món / Hàng hóa
                  </th>
                  <th
                    style={{
                      border: '1px solid #111827',
                      padding: `${cellPadV}px 3px`,
                      textAlign: 'center',
                      fontWeight: 700,
                      verticalAlign: 'middle',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    SL
                  </th>
                  <th
                    style={{
                      border: '1px solid #111827',
                      padding: `${cellPadV}px ${cellPadH - 1}px`,
                      textAlign: 'right',
                      fontWeight: 700,
                      verticalAlign: 'middle',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Đ.Giá
                  </th>
                  <th
                    style={{
                      border: '1px solid #111827',
                      padding: `${cellPadV}px ${cellPadH}px`,
                      textAlign: 'right',
                      fontWeight: 700,
                      verticalAlign: 'middle',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    T.Tiền
                  </th>
                </tr>
              </thead>
              <tbody>
                {activeItems.map((it, idx) => {
                  const unitLabel = (it.unit || '').trim();
                  const hasDiscountedUnit =
                    typeof it.originalPrice === 'number' && it.originalPrice > it.unitPrice;
                  const subDetails = [
                    it.size && it.size !== 'M' ? `Size ${it.size}` : '',
                    (it.toppings || []).map((t) => `+${t.name}`).join(', '),
                    it.note ? it.note : '',
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <tr key={it.id}>
                      <td
                        style={{
                          border: '1px solid #111827',
                          padding: `${cellPadV}px ${cellPadH}px`,
                          verticalAlign: 'top',
                          wordBreak: 'break-word',
                          lineHeight: 1.35,
                        }}
                      >
                        <div style={{ fontWeight: 500, color: '#000000' }}>
                          {idx + 1}. {it.menuItemName}
                          {unitLabel && !isCompactPaper ? (
                            <span style={{ color: '#6b7280', fontWeight: 400 }}> ({unitLabel})</span>
                          ) : null}
                        </div>
                        {subDetails && (
                          <div
                            style={{
                              fontSize: `${tableFontPx - 1.5}px`,
                              color: '#4b5563',
                              marginTop: '2px',
                              lineHeight: 1.3,
                            }}
                          >
                            {subDetails}
                          </div>
                        )}
                      </td>
                      <td
                        style={{
                          border: '1px solid #111827',
                          padding: `${cellPadV}px 3px`,
                          textAlign: 'center',
                          verticalAlign: 'top',
                          whiteSpace: 'nowrap',
                          fontWeight: 500,
                        }}
                      >
                        {it.quantity}
                      </td>
                      <td
                        style={{
                          border: '1px solid #111827',
                          padding: `${cellPadV}px ${cellPadH - 1}px`,
                          textAlign: 'right',
                          verticalAlign: 'top',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <div style={{ fontWeight: 500 }}>{formatInvoiceAmount(it.unitPrice)}</div>
                        {hasDiscountedUnit && (
                          <div
                            style={{
                              fontSize: `${tableFontPx - 1.5}px`,
                              color: '#6b7280',
                              textDecoration: 'line-through',
                            }}
                          >
                            {formatInvoiceAmount(it.originalPrice!)}
                          </div>
                        )}
                      </td>
                      <td
                        style={{
                          border: '1px solid #111827',
                          padding: `${cellPadV}px ${cellPadH}px`,
                          textAlign: 'right',
                          verticalAlign: 'top',
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatInvoiceAmount(it.unitPrice * it.quantity)}
                      </td>
                    </tr>
                  );
                })}

                {/* Summary Row inside table */}
                <tr style={{ backgroundColor: '#f9fafb' }}>
                  <td
                    style={{
                      border: '1px solid #111827',
                      padding: `${cellPadV}px ${cellPadH}px`,
                      fontWeight: 700,
                    }}
                  >
                    Tổng cộng
                  </td>
                  <td
                    style={{
                      border: '1px solid #111827',
                      padding: `${cellPadV}px 3px`,
                      textAlign: 'center',
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {totalQty}
                  </td>
                  <td
                    colSpan={2}
                    style={{
                      border: '1px solid #111827',
                      padding: `${cellPadV}px ${cellPadH}px`,
                      textAlign: 'right',
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {formatInvoiceAmount(displaySubtotal)}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* 5. Footer Totals (Table layout for exact right alignment) */}
            {invoiceNote && (
              <div
                style={{
                  marginTop: '10px',
                  paddingBottom: '6px',
                  borderBottom: '1px dashed #cbd5e1',
                  fontSize: `${baseFontPx - 0.5}px`,
                  wordBreak: 'break-word',
                }}
              >
                <span style={{ fontWeight: 600 }}>Ghi chú: </span>
                <span>{invoiceNote}</span>
              </div>
            )}

            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                marginTop: '10px',
                fontSize: `${baseFontPx}px`,
              }}
            >
              <tbody>
                <tr>
                  <td style={{ padding: '3px 0', color: '#374151' }}>Tổng tiền hàng</td>
                  <td style={{ padding: '3px 0', textAlign: 'right', fontWeight: 500, whiteSpace: 'nowrap' }}>
                    {formatInvoiceAmount(displaySubtotal)}
                  </td>
                </tr>

                {(order.discountAmount || 0) > 0 && (
                  <tr>
                    <td style={{ padding: '3px 0', color: '#374151' }}>
                      Giảm giá{order.promotionCode ? ` (${order.promotionCode})` : ''}
                    </td>
                    <td style={{ padding: '3px 0', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      -{formatInvoiceAmount(order.discountAmount || 0)}
                    </td>
                  </tr>
                )}

                {(order.pointsDiscount || 0) > 0 && (
                  <tr>
                    <td style={{ padding: '3px 0', color: '#374151' }}>
                      {order.loyaltyRewardName
                        ? `Đổi điểm: ${order.loyaltyRewardName}`
                        : `Đổi điểm tích lũy${order.pointsRedeemed ? ` (${order.pointsRedeemed}đ)` : ''}`}
                    </td>
                    <td style={{ padding: '3px 0', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      -{formatInvoiceAmount(order.pointsDiscount || 0)}
                    </td>
                  </tr>
                )}

                {shippingFee > 0 && (
                  <tr>
                    <td style={{ padding: '3px 0', color: '#374151' }}>Phí giao hàng</td>
                    <td style={{ padding: '3px 0', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      +{formatInvoiceAmount(shippingFee)}
                    </td>
                  </tr>
                )}

                {(order.vatAmount || 0) > 0 && (
                  <tr>
                    <td style={{ padding: '3px 0', color: '#374151' }}>Phụ thu / VAT ({order.vatPercent}%)</td>
                    <td style={{ padding: '3px 0', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      +{formatInvoiceAmount(order.vatAmount)}
                    </td>
                  </tr>
                )}

                <tr>
                  <td
                    style={{
                      padding: '7px 0 4px 0',
                      borderTop: '1.5px solid #111827',
                      fontSize: `${baseFontPx + 2}px`,
                      fontWeight: 700,
                      color: '#000000',
                    }}
                  >
                    Tổng thanh toán
                  </td>
                  <td
                    style={{
                      padding: '7px 0 4px 0',
                      borderTop: '1.5px solid #111827',
                      textAlign: 'right',
                      fontSize: `${baseFontPx + 2}px`,
                      fontWeight: 700,
                      color: '#000000',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {formatInvoiceAmount(totalPayable)}
                  </td>
                </tr>

                <tr>
                  <td style={{ padding: '3px 0', color: '#374151' }}>Đã thanh toán</td>
                  <td style={{ padding: '3px 0', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {formatInvoiceAmount(paidAmount)}
                  </td>
                </tr>

                {remainingAmount > 0 && (
                  <tr>
                    <td style={{ padding: '3px 0', fontWeight: 700, color: '#000000' }}>
                      {order.paymentMethod === 'debt'
                        ? 'Còn nợ'
                        : order.orderType === 'online'
                          ? 'Thu hộ (COD)'
                          : 'Còn phải thanh toán'}
                    </td>
                    <td
                      style={{
                        padding: '3px 0',
                        textAlign: 'right',
                        fontWeight: 700,
                        color: '#000000',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {formatInvoiceAmount(remainingAmount)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            <div
              style={{
                marginTop: '10px',
                paddingTop: '8px',
                borderTop: '1px dashed #cbd5e1',
                textAlign: 'center',
                fontStyle: 'italic',
                fontSize: `${baseFontPx - 0.5}px`,
                color: '#1f2937',
                lineHeight: 1.4,
              }}
            >
              ({amountWords})
            </div>

            {store.receiptFooter && (
              <div
                style={{
                  marginTop: '6px',
                  textAlign: 'center',
                  fontSize: `${baseFontPx - 1.5}px`,
                  color: '#4b5563',
                  lineHeight: 1.35,
                }}
              >
                {store.receiptFooter}
              </div>
            )}
          </div>
        </div>

        {downloadError && (
          <div className="px-4 py-2 bg-[#FFF1F2] text-[#E11D48] text-xs font-medium border-t border-rose-200">
            {downloadError}
          </div>
        )}

        {/* 2 Primary Action Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-white shrink-0">
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadPng}
            className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <Download className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            <span>{downloading ? 'Đang tạo ảnh...' : 'Tải ảnh hóa đơn (PNG)'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-10 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>{isProforma ? 'In phiếu tạm tính' : 'In hóa đơn'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
