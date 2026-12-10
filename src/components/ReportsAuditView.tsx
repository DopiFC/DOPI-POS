import { useMemo, useState } from 'react';
import {
  BarChart3,
  Bike,
  Clock,
  Download,
  Receipt,
  Search,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { AuditActionType, Order, OrderItem, StoreSnapshot } from '../types/pos';
import {
  buildCsvContent,
  computeCategoryBreakdown,
  computeChannelBreakdown,
  computePeakHourBuckets,
  computePeriodRevenueSeries,
  computeStaffSalesLeaderboard,
  downloadCsvFile,
  formatCompactVnd,
  formatDateTime,
  formatVnd,
  getSalesChannelLabel,
  isItemCancelled,
} from '../utils/posMath';
import {
  computeMonthlyProfitAndBreakEven,
  getMonthKeyFromTimestamp,
} from '../utils/posFeatureMath';
import { FixedCostsCard } from './FixedCostsCard';
import { ThermalReceiptModal } from './ThermalReceipt';

interface ReportsAuditViewProps {
  snapshot: StoreSnapshot;
  onNotify?: (
    kind: 'success' | 'info' | 'warning' | 'error' | 'order',
    title: string,
    description?: string
  ) => void;
}

const AUDIT_LABELS: Record<AuditActionType, string> = {
  cancel_item: 'Hủy món đã order',
  delete_order: 'Hủy hóa đơn',
  high_discount: 'Áp giảm giá cao',
  table_transfer: 'Chuyển bàn',
  table_merge: 'Gộp bàn',
  shift_variance: 'Chốt ca lệch quỹ',
  stock_adjustment: 'Điều chỉnh kiểm kho',
  purchase_order: 'Lập phiếu nhập kho',
  debt_created: 'Ghi nợ khách quen',
  debt_collected: 'Thu tiền công nợ',
  online_order: 'Cập nhật đơn Online',
  split_bill: 'Tách đơn thanh toán',
  qr_order: 'Duyệt / hủy đơn QR tại bàn',
};

function toDateInputValue(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function ReportsAuditView({ snapshot, onNotify }: ReportsAuditViewProps) {
  const [period, setPeriod] = useState<'today' | 'yesterday' | '7d' | 'month' | 'custom'>('today');
  const [customFrom, setCustomFrom] = useState(() => toDateInputValue(new Date(Date.now() - 6 * 86400000)));
  const [customTo, setCustomTo] = useState(() => toDateInputValue(new Date()));
  const [opexMonthKey, setOpexMonthKey] = useState(() => getMonthKeyFromTimestamp(Date.now()));

  // Invoice table filters & reprint modal
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'cash' | 'transfer' | 'mixed' | 'debt'>('all');
  const [reprintData, setReprintData] = useState<{ order: Order; items: OrderItem[] } | null>(null);

  const rangeBounds = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const todayEnd = todayStart + 86400000 - 1;

    if (period === 'today') {
      return { startTs: todayStart, endTs: todayEnd, granularity: 'hour' as const };
    }
    if (period === 'yesterday') {
      return { startTs: todayStart - 86400000, endTs: todayStart - 1, granularity: 'hour' as const };
    }
    if (period === '7d') {
      return { startTs: todayStart - 6 * 86400000, endTs: todayEnd, granularity: 'day' as const };
    }
    if (period === 'month') {
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      return { startTs: monthStart, endTs: todayEnd, granularity: 'day' as const };
    }

    const fromDate = customFrom ? new Date(`${customFrom}T00:00:00`) : new Date(todayStart);
    const toDate = customTo ? new Date(`${customTo}T23:59:59`) : new Date(todayEnd);
    const sTs = Math.min(fromDate.getTime(), toDate.getTime());
    const eTs = Math.max(fromDate.getTime(), toDate.getTime());
    const isSingleDay = eTs - sTs <= 86400000;
    return { startTs: sTs, endTs: eTs, granularity: isSingleDay ? ('hour' as const) : ('day' as const) };
  }, [period, customFrom, customTo]);

  const metrics = useMemo(() => {
    const { startTs, endTs } = rangeBounds;
    const paidOrders = snapshot.orders.filter((o) => {
      if (o.status !== 'paid') return false;
      const ts = o.paidAt || o.createdAt;
      return ts >= startTs && ts <= endTs;
    });

    const totalRevenue = paidOrders.reduce((s, o) => s + o.totalAmount, 0);
    const totalPlatformFee = paidOrders.reduce((s, o) => s + (o.platformFeeAmount || 0), 0);
    const totalDiscount = paidOrders.reduce((s, o) => s + o.discountAmount + (o.pointsDiscount || 0), 0);
    const totalVat = paidOrders.reduce((s, o) => s + o.vatAmount, 0);
    const totalCogs = paidOrders.reduce((s, o) => s + o.totalCogs, 0);
    const grossProfit = totalRevenue - totalPlatformFee - totalCogs;
    const grossMarginPercent = totalRevenue > 0 ? Math.round((grossProfit / totalRevenue) * 1000) / 10 : 0;

    let cashRev = 0;
    let transferRev = 0;
    let debtRev = 0;
    for (const o of paidOrders) {
      if (o.paymentMethod === 'debt') {
        debtRev += o.totalAmount;
      } else {
        cashRev += Math.max(0, o.cashPaid - o.changeGiven);
        transferRev += o.transferPaid;
      }
    }

    const purchaseSpend = snapshot.purchaseOrders
      .filter((po) => po.createdAt >= startTs && po.createdAt <= endTs)
      .reduce((s, po) => s + po.totalAmount, 0);

    let externalExpenses = 0;
    for (const shift of snapshot.shifts) {
      for (const v of shift.vouchers) {
        if (v.type === 'out' && v.createdAt >= startTs && v.createdAt <= endTs) {
          externalExpenses += v.amount;
        }
      }
    }

    const netProfit = totalRevenue - totalPlatformFee - totalCogs - externalExpenses;
    const avgOrder = paidOrders.length > 0 ? Math.round(totalRevenue / paidOrders.length) : 0;

    const paidOrderIdSet = new Set(paidOrders.map((o) => o.id));
    const itemStats = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const it of snapshot.orderItems) {
      if (isItemCancelled(it) || !paidOrderIdSet.has(it.orderId)) continue;
      const prev = itemStats.get(it.menuItemId) || { name: it.menuItemName, qty: 0, revenue: 0 };
      prev.qty += it.quantity;
      prev.revenue += it.unitPrice * it.quantity;
      itemStats.set(it.menuItemId, prev);
    }
    const topItems = Array.from(itemStats.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    const series = computePeriodRevenueSeries(paidOrders, startTs, endTs, rangeBounds.granularity);
    const categoryBreakdown = computeCategoryBreakdown(paidOrders, snapshot.orderItems, snapshot.menuItems);
    const channelBreakdown = computeChannelBreakdown(paidOrders);
    const staffLeaderboard = computeStaffSalesLeaderboard(paidOrders);
    const peakHours = computePeakHourBuckets(paidOrders);

    return {
      paidOrders,
      orderCount: paidOrders.length,
      totalRevenue,
      totalPlatformFee,
      totalDiscount,
      totalVat,
      totalCogs,
      grossProfit,
      grossMarginPercent,
      purchaseSpend,
      externalExpenses,
      netProfit,
      avgOrder,
      cashRev,
      transferRev,
      debtRev,
      topItems,
      series,
      categoryBreakdown,
      channelBreakdown,
      staffLeaderboard,
      peakHours,
    };
  }, [snapshot.orders, snapshot.orderItems, snapshot.shifts, snapshot.purchaseOrders, snapshot.menuItems, rangeBounds]);

  const monthlyBreakEven = useMemo(() => {
    const paidInMonth = snapshot.orders.filter(
      (o) =>
        o.status === 'paid' &&
        getMonthKeyFromTimestamp(o.paidAt || o.createdAt) === opexMonthKey
    );
    const netRevenue = paidInMonth.reduce((s, o) => s + o.totalAmount, 0);
    const cogs = paidInMonth.reduce((s, o) => s + o.totalCogs, 0);
    const platformFees = paidInMonth.reduce((s, o) => s + (o.platformFeeAmount || 0), 0);
    let nonSalesOutflows = 0;
    for (const shift of snapshot.shifts) {
      for (const v of shift.vouchers) {
        if (v.type === 'out' && getMonthKeyFromTimestamp(v.createdAt) === opexMonthKey) {
          nonSalesOutflows += v.amount;
        }
      }
    }
    const totalFixedCosts = (snapshot.fixedCosts || [])
      .filter((c) => c.monthKey === opexMonthKey)
      .reduce((s, c) => s + Math.max(0, Number(c.amount) || 0), 0);

    return computeMonthlyProfitAndBreakEven({
      netRevenue,
      cogs,
      platformFees,
      nonSalesOutflows,
      totalFixedCosts,
    });
  }, [snapshot.orders, snapshot.shifts, snapshot.fixedCosts, opexMonthKey]);

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return metrics.paidOrders.filter((o) => {
      if (paymentFilter !== 'all' && o.paymentMethod !== paymentFilter) return false;
      if (
        q &&
        !o.orderCode.toLowerCase().includes(q) &&
        !o.tableName.toLowerCase().includes(q) &&
        !(o.paidByName || o.createdByName).toLowerCase().includes(q) &&
        !getSalesChannelLabel(o.channel).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [metrics.paidOrders, invoiceSearch, paymentFilter]);

  const filteredLogs = useMemo(
    () =>
      snapshot.auditLogs.filter(
        (l) => l.createdAt >= rangeBounds.startTs && l.createdAt <= rangeBounds.endTs
      ),
    [snapshot.auditLogs, rangeBounds]
  );

  const paymentTotal = Math.max(1, metrics.cashRev + metrics.transferRev + metrics.debtRev);
  const cashPct = Math.round((metrics.cashRev / paymentTotal) * 100);
  const transferPct = Math.round((metrics.transferRev / paymentTotal) * 100);
  const debtPct = metrics.debtRev > 0 ? Math.max(0, 100 - cashPct - transferPct) : 0;
  const maxBucketRev = Math.max(1, ...metrics.series.map((b) => b.revenue));
  const maxPeakOrders = Math.max(1, ...metrics.peakHours.map((b) => b.orderCount));

  function handleExportInvoicesCsv() {
    const headers = [
      'Mã đơn',
      'Bàn / Kênh',
      'Kênh bán',
      'Nhân viên',
      'Phương thức thanh toán',
      'Tạm tính (VNĐ)',
      'Giảm giá (VNĐ)',
      'VAT (VNĐ)',
      'Doanh thu thuần (VNĐ)',
      'Chiết khấu sàn (VNĐ)',
      'Giá vốn COGS (VNĐ)',
      'Thời gian thanh toán',
    ];
    const rows = filteredInvoices.map((o) => [
      o.orderCode,
      o.tableName,
      getSalesChannelLabel(o.channel),
      o.createdByName || o.paidByName || '',
      o.paymentMethod === 'cash'
        ? 'Tiền mặt'
        : o.paymentMethod === 'transfer'
          ? 'VietQR'
          : o.paymentMethod === 'debt'
            ? 'Ghi nợ'
            : 'Kết hợp',
      o.subtotal,
      o.discountAmount + (o.pointsDiscount || 0),
      o.vatAmount,
      o.totalAmount,
      o.platformFeeAmount || 0,
      o.totalCogs,
      formatDateTime(o.paidAt || o.createdAt),
    ]);
    downloadCsvFile(
      `doanh-thu-don-hang-${new Date().toISOString().slice(0, 10)}.csv`,
      buildCsvContent(headers, rows)
    );
    onNotify?.('success', `Đã xuất ${filteredInvoices.length} đơn hàng ra Excel (.csv)`);
  }

  function handleExportAuditCsv() {
    const headers = ['Thời gian', 'Hành động', 'Người thực hiện', 'Chi tiết', 'Ảnh hưởng tiền (VNĐ)'];
    const rows = filteredLogs.map((l) => [
      formatDateTime(l.createdAt),
      AUDIT_LABELS[l.action],
      l.actorName,
      l.details,
      l.amountImpact,
    ]);
    downloadCsvFile(
      `nhat-ky-kiem-soat-${new Date().toISOString().slice(0, 10)}.csv`,
      buildCsvContent(headers, rows)
    );
    onNotify?.('success', 'Đã xuất Nhật ký kiểm soát ra Excel (.csv)');
  }

  return (
    <div className="space-y-6">
      {/* Period Selector & Custom Date Range */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl overflow-x-auto">
            {[
              { id: 'today', label: 'Hôm nay' },
              { id: 'yesterday', label: 'Hôm qua' },
              { id: '7d', label: '7 ngày qua' },
              { id: 'month', label: 'Tháng này' },
              { id: 'custom', label: 'Tùy chọn' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id as typeof period)}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  period === p.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs">
              <input
                type="date"
                aria-label="Từ ngày"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="font-mono text-xs text-slate-800 focus:outline-none"
              />
              <span className="text-slate-400">→</span>
              <input
                type="date"
                aria-label="Đến ngày"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="font-mono text-xs text-slate-800 focus:outline-none"
              />
            </div>
          )}
        </div>

        <p className="text-xs text-slate-500 font-mono tabular-nums">
          {metrics.orderCount} hóa đơn · Trung bình {formatVnd(metrics.avgOrder)}/đơn
        </p>
      </div>

      {/* 6 Financial KPIs: Tách rõ Doanh thu tổng, Chiết khấu sàn, Giá vốn COGS, Nhập hàng, Chi ngoài và Lợi nhuận thực nhận */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-medium text-[#64748B]">Doanh thu tổng</p>
          <p className="mt-2 text-lg sm:text-xl font-bold font-mono tabular-nums text-[#0F172A]">
            {formatVnd(metrics.totalRevenue)}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B] font-mono tabular-nums">
            Giảm {formatCompactVnd(metrics.totalDiscount)} · VAT {formatCompactVnd(metrics.totalVat)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-medium text-[#64748B]">Chiết khấu sàn (App)</p>
          <p className="mt-2 text-lg sm:text-xl font-bold font-mono tabular-nums text-[#D97706]">
            {formatVnd(metrics.totalPlatformFee)}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B] font-mono tabular-nums">
            {metrics.totalRevenue > 0
              ? `${Math.round((metrics.totalPlatformFee / metrics.totalRevenue) * 1000) / 10}% doanh thu`
              : 'Grab / Shopee / Be'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-medium text-[#64748B]">Giá vốn (COGS)</p>
          <p className="mt-2 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-800">
            {formatVnd(metrics.totalCogs)}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B] font-mono tabular-nums">
            {metrics.totalRevenue > 0
              ? `${Math.round((metrics.totalCogs / metrics.totalRevenue) * 1000) / 10}% doanh thu`
              : '0% doanh thu'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-medium text-[#64748B]">Nhập hàng trong kỳ</p>
          <p className="mt-2 text-lg sm:text-xl font-bold font-mono tabular-nums text-[#0F172A]">
            {formatVnd(metrics.purchaseSpend)}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">Theo phiếu nhập PNK</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-xs font-medium text-[#64748B]">Chi phí ngoài luồng</p>
          <p className="mt-2 text-lg sm:text-xl font-bold font-mono tabular-nums text-[#E11D48]">
            {formatVnd(metrics.externalExpenses)}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">Từ phiếu chi trong ca</p>
        </div>

        <div className="bg-[#0F172A] text-white rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.08)]">
          <p className="text-xs font-medium text-slate-300">Lãi gộp thực tế (kỳ lọc)</p>
          <p className="mt-2 text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-400">
            {formatVnd(metrics.netProfit)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">DT − COGS − Phí sàn − Chi ngoài</p>
        </div>
      </div>

      {/* Break-Even Tracker & Monthly Net Profit (Tháng OPEX) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-5 rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-2xs flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Điểm hòa vốn tháng {opexMonthKey}
                </p>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">
                  Đã đạt{' '}
                  <span
                    className={
                      monthlyBreakEven.isBreakEven ? 'text-[#059669]' : 'text-[#2563EB]'
                    }
                  >
                    {monthlyBreakEven.breakEvenPercent}%
                  </span>{' '}
                  điểm hòa vốn tháng này
                </h3>
              </div>
              <span
                className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-bold ${
                  monthlyBreakEven.isBreakEven
                    ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                    : 'bg-blue-50 text-[#2563EB] border border-blue-200'
                }`}
              >
                {monthlyBreakEven.isBreakEven ? 'Đã hòa vốn' : 'Đang tích lũy'}
              </span>
            </div>

            {/* Fintech Minimal Progress Bar */}
            <div className="w-full h-3.5 rounded-full bg-slate-100 overflow-hidden border border-slate-200/60">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  monthlyBreakEven.isBreakEven ? 'bg-[#059669]' : 'bg-[#2563EB]'
                }`}
                style={{ width: `${monthlyBreakEven.progressBarPercent}%` }}
              />
            </div>

            {monthlyBreakEven.isBreakEven ? (
              <p className="text-xs sm:text-sm font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 tabular-nums">
                🎉 Đã vượt mốc hòa vốn! Lợi nhuận ròng thực đang dương{' '}
                <strong>+{formatVnd(monthlyBreakEven.surplusProfit)}</strong>.
              </p>
            ) : (
              <p className="text-xs sm:text-sm font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2 tabular-nums">
                {monthlyBreakEven.additionalRevenueNeeded !== null ? (
                  <>
                    Cần bán thêm khoảng{' '}
                    <strong>{formatVnd(monthlyBreakEven.additionalRevenueNeeded)}</strong> doanh thu
                    (tương đương thiếu <strong>{formatVnd(monthlyBreakEven.profitGapToBreakEven)}</strong>{' '}
                    lãi gộp) để hòa vốn tháng này.
                  </>
                ) : (
                  <>
                    Còn thiếu{' '}
                    <strong>{formatVnd(monthlyBreakEven.profitGapToBreakEven)}</strong> lãi gộp thực
                    để bù đủ chi phí cố định tháng này.
                  </>
                )}
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-xs">
            <div>
              <p className="text-slate-500">Lãi gộp thực tế</p>
              <p className="font-bold text-slate-900 tabular-nums mt-0.5">
                {formatVnd(monthlyBreakEven.grossProfitReal)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Chi phí cố định</p>
              <p className="font-bold text-amber-700 tabular-nums mt-0.5">
                {formatVnd(monthlyBreakEven.totalFixedCosts)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Lợi nhuận ròng thực</p>
              <p
                className={`font-extrabold tabular-nums mt-0.5 ${
                  monthlyBreakEven.netProfitReal >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'
                }`}
              >
                {monthlyBreakEven.netProfitReal >= 0 ? '+' : ''}
                {formatVnd(monthlyBreakEven.netProfitReal)}
              </p>
            </div>
          </div>
        </div>

        <div className="xl:col-span-7">
          <FixedCostsCard
            snapshot={snapshot}
            monthKey={opexMonthKey}
            onMonthKeyChange={setOpexMonthKey}
            onNotify={(type, msg) => onNotify?.(type, msg)}
          />
        </div>
      </div>

      {/* Revenue & Net Profit Bar Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[#0F172A]">
              Biểu đồ Doanh thu &amp; Lợi nhuận sau phí sàn ({rangeBounds.granularity === 'hour' ? 'Theo giờ' : 'Theo ngày'})
            </h3>
          </div>
          <div className="flex items-center gap-4 text-[11px] font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#2563EB]" />
              Doanh thu tổng
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#0F172A]" />
              Lợi nhuận gộp
            </span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="min-w-[560px] h-48 flex items-end gap-1.5 pt-6 border-b border-slate-200">
            {metrics.series.map((b) => {
              const revPct = b.revenue > 0 ? Math.max(6, Math.round((b.revenue / maxBucketRev) * 100)) : 2;
              const profitPct = b.grossProfit > 0 ? Math.max(4, Math.round((b.grossProfit / maxBucketRev) * 100)) : 0;
              return (
                <div
                  key={b.key}
                  className="flex-1 flex flex-col items-center justify-end h-full group relative"
                  title={`${b.label}: DT ${formatVnd(b.revenue)} · Phí sàn ${formatVnd(b.platformFee)} · Lãi ${formatVnd(b.grossProfit)} (${b.orderCount} đơn)`}
                >
                  {b.revenue > 0 && (
                    <span className="text-[10px] font-mono text-slate-500 mb-1 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                      {formatCompactVnd(b.revenue)}
                    </span>
                  )}
                  <div className="w-full max-w-[26px] flex items-end justify-center gap-0.5 h-36">
                    <div
                      className={`flex-1 rounded-t-sm transition-all ${b.revenue > 0 ? 'bg-[#2563EB]' : 'bg-slate-100'}`}
                      style={{ height: `${revPct}%` }}
                    />
                    {profitPct > 0 && (
                      <div
                        className="flex-1 rounded-t-sm bg-[#0F172A] transition-all"
                        style={{ height: `${profitPct}%` }}
                      />
                    )}
                  </div>
                  <span className="mt-1.5 text-[10px] font-mono text-slate-500 whitespace-nowrap">{b.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Staff Order KPI Leaderboard + Peak Hours Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[#0F172A]">Biểu đồ Khung giờ vàng (Peak Hours)</h3>
            </div>
            <span className="text-[11px] text-[#64748B]">Tối ưu lịch sắp ca</span>
          </div>

          <div className="space-y-3.5">
            {metrics.peakHours.map((slot) => {
              const barPct = slot.orderCount > 0 ? Math.max(8, Math.round((slot.orderCount / maxPeakOrders) * 100)) : 0;
              const isPeak = slot.orderCount > 0 && slot.orderCount === maxPeakOrders;
              return (
                <div key={slot.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div>
                      <span className="font-bold text-[#0F172A]">{slot.label}</span>
                      <span className="text-[#64748B] font-mono ml-1.5">({slot.rangeLabel})</span>
                      {isPeak && (
                        <span className="ml-2 text-[11px] font-bold text-[#2563EB]">Cao điểm nhất</span>
                      )}
                    </div>
                    <div className="font-mono tabular-nums text-right shrink-0">
                      <span className="font-bold text-[#0F172A]">{slot.orderCount} đơn</span>
                      <span className="text-[#64748B] ml-1.5">({slot.sharePercent}%)</span>
                      <span className="text-slate-300 mx-1">·</span>
                      <span className="font-semibold text-slate-700">{formatCompactVnd(slot.revenue)}</span>
                    </div>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${isPeak ? 'bg-[#2563EB]' : 'bg-[#0F172A]'}`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[#0F172A]">Bảng xếp hạng nhân viên Order (KPI)</h3>
            </div>
            <span className="text-[11px] text-[#64748B]">Theo đơn đã tạo</span>
          </div>
          {metrics.staffLeaderboard.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#64748B]">Chưa có dữ liệu hiệu suất nhân viên trong kỳ này.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {metrics.staffLeaderboard.map((st, idx) => (
                <div key={st.staffName} className="py-2.5 flex items-center justify-between text-xs gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-lg font-mono font-bold flex items-center justify-center shrink-0 ${
                        idx === 0 ? 'bg-[#0F172A] text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="font-bold text-[#0F172A] truncate">{st.staffName}</p>
                      <p className="text-[11px] text-[#64748B] tabular-nums">
                        {st.orderCount} đơn đã tạo · TB {formatVnd(Math.round(st.totalRevenue / Math.max(1, st.orderCount)))}/đơn
                      </p>
                    </div>
                  </div>
                  <div className="font-mono tabular-nums text-right shrink-0">
                    <span className="font-bold text-[#0F172A]">{formatVnd(st.totalRevenue)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Sales Channel Performance Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bike className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[#0F172A]">Hiệu quả theo Kênh bán hàng &amp; App giao hàng</h3>
          </div>
          <span className="text-[11px] text-[#64748B] hidden sm:inline">Tách rõ phí sàn &amp; lợi nhuận ròng</span>
        </div>

        {metrics.channelBreakdown.length === 0 ? (
          <p className="p-8 text-center text-xs text-[#64748B]">Chưa có dữ liệu kênh bán hàng trong khoảng thời gian này.</p>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                    <th className="py-3 px-4">Kênh bán hàng</th>
                    <th className="py-3 px-4 text-right">Số đơn</th>
                    <th className="py-3 px-4 text-right">Doanh thu tổng</th>
                    <th className="py-3 px-4 text-right">Chiết khấu sàn</th>
                    <th className="py-3 px-4 text-right">Giá vốn (COGS)</th>
                    <th className="py-3 px-4 text-right">Lợi nhuận thực nhận</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {metrics.channelBreakdown.map((ch) => (
                    <tr key={ch.channel} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-bold text-[#0F172A]">{ch.label}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">{ch.orderCount}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#0F172A]">
                        {formatVnd(ch.grossRevenue)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#D97706]">
                        {ch.platformFee > 0 ? `-${formatVnd(ch.platformFee)}` : '0đ'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#64748B]">
                        {formatVnd(ch.cogs)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#059669]">
                        {formatVnd(ch.netProfit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Smart Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {metrics.channelBreakdown.map((ch) => (
                <div key={ch.channel} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-[#0F172A] truncate">{ch.label}</p>
                      <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                        {ch.orderCount} đơn · Tổng {formatVnd(ch.grossRevenue)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono font-bold tabular-nums text-[#059669]">
                        {formatVnd(ch.netProfit)}
                      </p>
                      <p className="text-[10px] text-[#64748B]">Lợi nhuận</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#64748B] font-mono tabular-nums pt-1 border-t border-slate-100">
                    <span>Phí sàn: {ch.platformFee > 0 ? `-${formatVnd(ch.platformFee)}` : '0đ'}</span>
                    <span>COGS: {formatVnd(ch.cogs)}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Payment Breakdown + Category Breakdown + Top Items */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[#0F172A]">Tỷ trọng Thanh toán</h3>
            </div>
            <div className="space-y-3.5">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-semibold text-slate-700">Tiền mặt</span>
                  <span className="font-mono font-bold tabular-nums text-[#0F172A]">
                    {formatVnd(metrics.cashRev)} ({cashPct}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full bg-[#0F172A] rounded-full" style={{ width: `${cashPct}%` }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-semibold text-slate-700">Chuyển khoản (VietQR)</span>
                  <span className="font-mono font-bold tabular-nums text-[#2563EB]">
                    {formatVnd(metrics.transferRev)} ({transferPct}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full bg-[#2563EB] rounded-full" style={{ width: `${transferPct}%` }} />
                </div>
              </div>
              {metrics.debtRev > 0 && (
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-semibold text-slate-700">Ghi nợ khách quen</span>
                    <span className="font-mono font-bold tabular-nums text-[#E11D48]">
                      {formatVnd(metrics.debtRev)} ({debtPct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full bg-[#E11D48] rounded-full" style={{ width: `${debtPct}%` }} />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <h3 className="text-sm font-bold text-[#0F172A]">Doanh thu theo Nhóm món</h3>
            {metrics.categoryBreakdown.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#64748B]">Chưa có dữ liệu hóa đơn.</p>
            ) : (
              <div className="space-y-3">
                {metrics.categoryBreakdown.map((c) => (
                  <div key={c.category} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        {c.category} <span className="text-slate-400 font-normal">· {c.quantity} món</span>
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[#0F172A]">
                        {formatVnd(c.revenue)} ({c.sharePercent}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full bg-[#0F172A] rounded-full" style={{ width: `${Math.max(4, c.sharePercent)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h3 className="text-sm font-bold text-[#0F172A]">Top món bán chạy</h3>
          {metrics.topItems.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#64748B]">Chưa có dữ liệu hóa đơn trong khoảng thời gian này.</p>
          ) : (
            <div className="space-y-3">
              {metrics.topItems.map((it, idx) => {
                const maxRev = Math.max(1, metrics.topItems[0].revenue);
                const widthPct = Math.max(8, Math.round((it.revenue / maxRev) * 100));
                return (
                  <div key={it.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0F172A]">
                        {idx + 1}. {it.name} <span className="text-[#64748B] font-normal">· {it.qty} ly/phần</span>
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[#0F172A]">
                        {formatVnd(it.revenue)}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full bg-[#2563EB] rounded-full" style={{ width: `${widthPct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Invoice History + Reprint Thermal Receipt */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[#0F172A]">Lịch sử Hóa đơn ({filteredInvoices.length})</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                value={invoiceSearch}
                onChange={(e) => setInvoiceSearch(e.target.value)}
                placeholder="Tìm mã đơn, bàn, kênh..."
                className="w-full h-9 pl-8 pr-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <select
              aria-label="Lọc phương thức thanh toán"
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value as typeof paymentFilter)}
              className="h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="all">Tất cả PT thanh toán</option>
              <option value="cash">Tiền mặt</option>
              <option value="transfer">VietQR</option>
              <option value="mixed">Kết hợp</option>
              <option value="debt">Ghi nợ</option>
            </select>

            <button
              type="button"
              onClick={handleExportInvoicesCsv}
              className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Xuất Excel (.csv)</span>
            </button>
          </div>
        </div>

        {filteredInvoices.length === 0 ? (
          <p className="px-5 py-10 text-center text-xs text-[#64748B]">Không có hóa đơn nào trong khoảng thời gian đã chọn.</p>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                    <th className="py-3 px-4">Mã đơn</th>
                    <th className="py-3 px-4">Bàn / Kênh</th>
                    <th className="py-3 px-4">Nhân viên</th>
                    <th className="py-3 px-4">Thanh toán</th>
                    <th className="py-3 px-4 text-right">Tổng thu</th>
                    <th className="py-3 px-4 text-right">Phí sàn</th>
                    <th className="py-3 px-4 text-right">Lợi nhuận</th>
                    <th className="py-3 px-4">Thời gian</th>
                    <th className="py-3 px-4 text-right">Hóa đơn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.slice(0, 100).map((ord) => {
                    const payLabel =
                      ord.paymentMethod === 'cash'
                        ? 'Tiền mặt'
                        : ord.paymentMethod === 'transfer'
                          ? 'VietQR'
                          : ord.paymentMethod === 'debt'
                            ? 'Ghi nợ'
                            : 'Kết hợp';
                    const fee = ord.platformFeeAmount || 0;
                    return (
                      <tr key={ord.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-bold text-[#0F172A] whitespace-nowrap">{ord.orderCode}</td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-800">{ord.tableName}</p>
                          <p className="text-[11px] text-[#64748B]">{getSalesChannelLabel(ord.channel)}</p>
                        </td>
                        <td className="py-3 px-4 text-slate-700">{ord.createdByName || ord.paidByName}</td>
                        <td className="py-3 px-4 text-[#64748B] whitespace-nowrap">{payLabel}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#0F172A] whitespace-nowrap">
                          {formatVnd(ord.totalAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#D97706] whitespace-nowrap">
                          {fee > 0 ? `-${formatVnd(fee)}` : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#059669] whitespace-nowrap">
                          {formatVnd(ord.totalAmount - fee - ord.totalCogs)}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[#64748B] tabular-nums whitespace-nowrap">
                          {formatDateTime(ord.paidAt || ord.createdAt)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setReprintData({
                                order: ord,
                                items: snapshot.orderItems.filter((it) => it.orderId === ord.id),
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-[#E5E9F0] hover:bg-slate-50 text-[#0F172A] font-semibold inline-flex items-center gap-1"
                          >
                            <Receipt className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                            <span>Bill / PNG</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Smart Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredInvoices.slice(0, 60).map((ord) => {
                const fee = ord.platformFeeAmount || 0;
                return (
                  <div key={ord.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-[#0F172A]">
                        {ord.orderCode} · <span className="font-sans font-semibold">{ord.tableName}</span>
                      </p>
                      <p className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                        {formatDateTime(ord.paidAt || ord.createdAt)} · Lãi {formatVnd(ord.totalAmount - fee - ord.totalCogs)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-bold tabular-nums text-[#0F172A]">
                        {formatVnd(ord.totalAmount)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setReprintData({
                            order: ord,
                            items: snapshot.orderItems.filter((it) => it.orderId === ord.id),
                          })
                        }
                        aria-label={`Xem hóa đơn ${ord.orderCode}`}
                        className="w-9 h-9 rounded-lg border border-[#E5E9F0] flex items-center justify-center text-[#2563EB]"
                      >
                        <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Anti-Loss Audit Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[#0F172A]">Nhật ký kiểm soát chống thất thoát (Audit Log)</h3>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-[#64748B] font-mono tabular-nums">{filteredLogs.length} bản ghi</span>
            <button
              type="button"
              onClick={handleExportAuditCsv}
              className="h-8 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Xuất Excel (.csv)</span>
            </button>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <p className="px-5 py-10 text-center text-xs text-[#64748B]">
            Chưa ghi nhận thao tác nhạy cảm nào trong khoảng thời gian này.
          </p>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                    <th className="py-3 px-4">Thời gian</th>
                    <th className="py-3 px-4">Hành động</th>
                    <th className="py-3 px-4">Người thực hiện</th>
                    <th className="py-3 px-4">Chi tiết</th>
                    <th className="py-3 px-4 text-right">Ảnh hưởng tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="py-3 px-4 font-bold text-[#E11D48] whitespace-nowrap">
                        {AUDIT_LABELS[log.action] || log.action}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#0F172A] whitespace-nowrap">
                        {log.actorName}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{log.details}</td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          log.amountImpact < 0
                            ? 'text-[#E11D48]'
                            : log.amountImpact > 0
                              ? 'text-[#059669]'
                              : 'text-slate-400'
                        }`}
                      >
                        {log.amountImpact === 0 ? '—' : formatVnd(log.amountImpact)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100">
              {filteredLogs.slice(0, 50).map((log) => (
                <div key={log.id} className="p-3.5 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#E11D48]">{AUDIT_LABELS[log.action] || log.action}</span>
                    <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                  <p className="text-slate-700">{log.details}</p>
                  <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                    <span>Bởi {log.actorName}</span>
                    {log.amountImpact !== 0 && (
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          log.amountImpact < 0 ? 'text-[#E11D48]' : 'text-[#059669]'
                        }`}
                      >
                        {formatVnd(log.amountImpact)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {reprintData && (
        <ThermalReceiptModal
          order={reprintData.order}
          items={reprintData.items}
          store={snapshot.store}
          onClose={() => setReprintData(null)}
        />
      )}
    </div>
  );
}
