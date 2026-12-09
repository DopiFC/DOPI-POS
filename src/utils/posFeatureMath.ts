import type {
  FixedCostCategory,
  FixedCostItem,
  Ingredient,
  StaffMember,
  TimeLog,
  WageType,
} from '../types/pos';
import { formatVnd } from './posMath';

// =====================================================================
// 1. MÃ QR ĐỂ BÀN & HASH ROUTING (#guest?store=...&table=...)
// =====================================================================

export function buildTableQrUrl(
  storeIdentifier: string,
  tableId: string,
  baseHref?: string
): string {
  const safeStore = encodeURIComponent(storeIdentifier.trim());
  const safeTable = encodeURIComponent(tableId.trim());
  let originAndPath = '';
  let localQuery = '';
  if (baseHref) {
    originAndPath = baseHref.split('#')[0].split('?')[0];
  } else if (typeof window !== 'undefined') {
    originAndPath = `${window.location.origin}${window.location.pathname}`;
    const isLocalHost =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (isLocalHost && new URLSearchParams(window.location.search).get('preview') === 'local') {
      localQuery = '?preview=local';
    }
  }
  return `${originAndPath}${localQuery}#guest?store=${safeStore}&table=${safeTable}`;
}

export function parseGuestQrHash(hashOrUrl: string): { store: string; table: string } | null {
  const raw = String(hashOrUrl || '').trim();
  const hashIdx = raw.indexOf('#');
  const hashPart = hashIdx >= 0 ? raw.slice(hashIdx) : raw;
  const clean = hashPart.startsWith('#') ? hashPart.slice(1) : hashPart;
  const [route, query = ''] = clean.split('?');
  if (route !== 'guest') return null;
  const params = new URLSearchParams(query);
  const store = (params.get('store') || '').trim();
  const table = (params.get('table') || '').trim();
  if (!store || !table) return null;
  return { store, table };
}

// =====================================================================
// 2. CHẤM CÔNG NHÂN VIÊN & TẠM TÍNH LƯƠNG TỰ ĐỘNG
// =====================================================================

export function computeShiftDurationMinutes(
  checkIn: number,
  checkOut: number | null,
  now = Date.now()
): number {
  const end = typeof checkOut === 'number' && Number.isFinite(checkOut) ? checkOut : now;
  const diffMs = Math.max(0, end - checkIn);
  return Math.max(1, Math.round(diffMs / 60000));
}

export function computeShiftEstimatedPay(
  totalMinutes: number,
  wageType: WageType = 'hourly',
  wageRate = 0
): number {
  const rate = Math.max(0, Number(wageRate) || 0);
  if (rate <= 0) return 0;
  if (wageType === 'per_shift') {
    return totalMinutes > 0 ? Math.round(rate) : 0;
  }
  return Math.round((Math.max(0, totalMinutes) / 60) * rate);
}

export function formatShiftTimerClock(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

export function formatHoursFromMinutes(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} phút`;
  if (m === 0) return `${h} giờ`;
  return `${h}g ${String(m).padStart(2, '0')}p`;
}

export function getMonthKeyFromTimestamp(ts: number): string {
  const d = new Date(ts);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export interface StaffPayrollRow {
  staffId: string;
  staffName: string;
  roleLabel: string;
  wageType: WageType;
  wageRate: number;
  shiftCount: number;
  openShiftCount: number;
  totalMinutes: number;
  totalHours: number;
  totalPay: number;
  logs: TimeLog[];
}

export interface MonthlyPayrollSummary {
  monthKey: string;
  rows: StaffPayrollRow[];
  totalShifts: number;
  totalMinutes: number;
  totalPayroll: number;
}

export function computeMonthlyPayrollSummary(
  staffList: StaffMember[],
  timeLogs: TimeLog[],
  monthKey: string,
  now = Date.now()
): MonthlyPayrollSummary {
  const logsInMonth = timeLogs.filter(
    (log) => getMonthKeyFromTimestamp(log.checkIn) === monthKey
  );

  const byStaff = new Map<string, TimeLog[]>();
  for (const log of logsInMonth) {
    const arr = byStaff.get(log.staffId) || [];
    arr.push(log);
    byStaff.set(log.staffId, arr);
  }

  const seenStaffIds = new Set<string>();
  const rows: StaffPayrollRow[] = [];

  for (const member of staffList) {
    seenStaffIds.add(member.id);
    const logs = (byStaff.get(member.id) || []).slice().sort((a, b) => b.checkIn - a.checkIn);
    const wageType: WageType = member.wageType || 'hourly';
    const wageRate = Math.max(0, Number(member.wageRate) || 0);
    let totalMinutes = 0;
    let totalPay = 0;
    let openShiftCount = 0;

    for (const log of logs) {
      if (log.checkOut === null) {
        openShiftCount += 1;
        const mins = Math.max(0, Math.round(Math.max(0, now - log.checkIn) / 60000));
        totalMinutes += mins;
        totalPay += computeShiftEstimatedPay(
          mins,
          log.wageType || wageType,
          log.wageRate > 0 ? log.wageRate : wageRate
        );
      } else {
        const mins = log.totalMinutes > 0
          ? log.totalMinutes
          : computeShiftDurationMinutes(log.checkIn, log.checkOut);
        totalMinutes += mins;
        totalPay += log.estimatedPay > 0
          ? log.estimatedPay
          : computeShiftEstimatedPay(
              mins,
              log.wageType || wageType,
              log.wageRate > 0 ? log.wageRate : wageRate
            );
      }
    }

    rows.push({
      staffId: member.id,
      staffName: member.name,
      roleLabel: member.role === 'cashier' ? 'Thu ngân' : 'Nhân viên Order',
      wageType,
      wageRate,
      shiftCount: logs.length,
      openShiftCount,
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 100) / 100,
      totalPay: Math.round(totalPay),
      logs,
    });
  }

  // Giữ lại log của nhân viên cũ (nếu đã xóa khỏi danh sách nhân viên)
  for (const [staffId, logs] of byStaff.entries()) {
    if (seenStaffIds.has(staffId)) continue;
    const sorted = logs.slice().sort((a, b) => b.checkIn - a.checkIn);
    const first = sorted[0];
    let totalMinutes = 0;
    let totalPay = 0;
    let openShiftCount = 0;
    for (const log of sorted) {
      if (log.checkOut === null) {
        openShiftCount += 1;
        const mins = Math.max(0, Math.round(Math.max(0, now - log.checkIn) / 60000));
        totalMinutes += mins;
        totalPay += computeShiftEstimatedPay(mins, log.wageType, log.wageRate);
      } else {
        totalMinutes += log.totalMinutes;
        totalPay += log.estimatedPay;
      }
    }
    rows.push({
      staffId,
      staffName: first?.staffName || 'Nhân viên đã xóa',
      roleLabel: first?.staffRole === 'cashier' ? 'Thu ngân' : 'Nhân viên',
      wageType: first?.wageType || 'hourly',
      wageRate: first?.wageRate || 0,
      shiftCount: sorted.length,
      openShiftCount,
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 100) / 100,
      totalPay: Math.round(totalPay),
      logs: sorted,
    });
  }

  rows.sort((a, b) => b.totalPay - a.totalPay || b.totalMinutes - a.totalMinutes);

  return {
    monthKey,
    rows,
    totalShifts: rows.reduce((s, r) => s + r.shiftCount, 0),
    totalMinutes: rows.reduce((s, r) => s + r.totalMinutes, 0),
    totalPayroll: rows.reduce((s, r) => s + r.totalPay, 0),
  };
}

// =====================================================================
// 3. CHI PHÍ CỐ ĐỊNH (OPEX) & ĐIỂM HÒA VỐN (BREAK-EVEN TRACKER)
// =====================================================================

export interface FixedCostTemplate {
  key: string;
  category: FixedCostCategory;
  name: string;
  placeholder: string;
}

export const DEFAULT_FIXED_COST_TEMPLATES: FixedCostTemplate[] = [
  {
    key: 'rent',
    category: 'rent',
    name: 'Tiền mặt bằng',
    placeholder: 'VD: 12.000.000',
  },
  {
    key: 'utilities',
    category: 'utilities',
    name: 'Điện / Nước / Internet',
    placeholder: 'VD: 2.500.000',
  },
  {
    key: 'payroll',
    category: 'payroll',
    name: 'Tổng lương nhân viên',
    placeholder: 'Tự động lấy từ Bảng lương',
  },
  {
    key: 'marketing',
    category: 'marketing',
    name: 'Marketing / Khấu hao',
    placeholder: 'VD: 1.500.000',
  },
];

const FIXED_COST_ORDER: Record<FixedCostCategory, number> = {
  rent: 0,
  utilities: 1,
  payroll: 2,
  marketing: 3,
  other: 4,
};

export function buildDefaultFixedCostsForMonth(
  storeId: string,
  monthKey: string,
  existing: FixedCostItem[]
): FixedCostItem[] {
  const monthItems = existing.filter((c) => c.monthKey === monthKey);
  if (monthItems.length > 0) {
    return monthItems.slice().sort((a, b) => {
      const diff = (FIXED_COST_ORDER[a.category] ?? 9) - (FIXED_COST_ORDER[b.category] ?? 9);
      return diff !== 0 ? diff : a.name.localeCompare(b.name, 'vi');
    });
  }
  const now = Date.now();
  return DEFAULT_FIXED_COST_TEMPLATES.map((tpl) => ({
    id: `opex_${monthKey}_${tpl.key}`,
    storeId,
    monthKey,
    name: tpl.name,
    category: tpl.category,
    amount: 0,
    updatedAt: now,
  }));
}

export interface MonthlyProfitBreakEvenMetrics {
  netRevenue: number;
  cogs: number;
  platformFees: number;
  nonSalesOutflows: number;
  grossProfitReal: number; // Lãi gộp thực tế = Doanh thu thuần - COGS - Phí sàn - Chi ngoài luồng
  totalFixedCosts: number;
  netProfitReal: number; // Lợi nhuận ròng thực = Lãi gộp thực tế - Tổng OPEX tháng
  grossMarginRatio: number; // 0..1
  breakEvenPercent: number; // 0..N%
  progressBarPercent: number; // 0..100
  isBreakEven: boolean;
  breakEvenRevenue: number | null;
  additionalRevenueNeeded: number | null;
  profitGapToBreakEven: number; // >0 nếu còn thiếu lãi gộp, 0 nếu đã hòa vốn
  surplusProfit: number; // >0 nếu đã vượt mốc hòa vốn
}

export function computeMonthlyProfitAndBreakEven(params: {
  netRevenue: number;
  cogs: number;
  platformFees: number;
  nonSalesOutflows: number;
  totalFixedCosts: number;
}): MonthlyProfitBreakEvenMetrics {
  const netRevenue = Math.max(0, Math.round(params.netRevenue || 0));
  const cogs = Math.max(0, Math.round(params.cogs || 0));
  const platformFees = Math.max(0, Math.round(params.platformFees || 0));
  const nonSalesOutflows = Math.max(0, Math.round(params.nonSalesOutflows || 0));
  const totalFixedCosts = Math.max(0, Math.round(params.totalFixedCosts || 0));

  const grossProfitReal = netRevenue - cogs - platformFees - nonSalesOutflows;
  const netProfitReal = grossProfitReal - totalFixedCosts;
  const grossMarginRatio = netRevenue > 0 ? grossProfitReal / netRevenue : 0;

  let breakEvenPercent = 0;
  let isBreakEven = false;
  if (totalFixedCosts === 0) {
    if (grossProfitReal > 0) {
      breakEvenPercent = 100;
      isBreakEven = true;
    } else if (netRevenue > 0 && grossProfitReal === 0) {
      breakEvenPercent = 100;
      isBreakEven = true;
    } else {
      breakEvenPercent = 0;
      isBreakEven = false;
    }
  } else {
    breakEvenPercent = Math.max(0, Math.round((grossProfitReal / totalFixedCosts) * 100));
    isBreakEven = grossProfitReal >= totalFixedCosts;
  }

  const profitGapToBreakEven = isBreakEven ? 0 : Math.max(0, totalFixedCosts - grossProfitReal);
  const surplusProfit = isBreakEven ? Math.max(0, netProfitReal) : 0;

  // Khi có biên lãi gộp dương trên doanh thu, quy đổi số tiền doanh thu cần bán thêm
  const coreContribRatio =
    netRevenue > 0 ? (netRevenue - cogs - platformFees) / netRevenue : 0;
  const usableRatio = grossMarginRatio > 0 ? grossMarginRatio : coreContribRatio;

  let breakEvenRevenue: number | null = null;
  let additionalRevenueNeeded: number | null = null;

  if (totalFixedCosts === 0 && isBreakEven) {
    breakEvenRevenue = 0;
    additionalRevenueNeeded = 0;
  } else if (usableRatio > 0) {
    breakEvenRevenue = Math.ceil(totalFixedCosts / usableRatio);
    additionalRevenueNeeded = isBreakEven
      ? 0
      : Math.ceil(profitGapToBreakEven / usableRatio);
  }

  return {
    netRevenue,
    cogs,
    platformFees,
    nonSalesOutflows,
    grossProfitReal,
    totalFixedCosts,
    netProfitReal,
    grossMarginRatio,
    breakEvenPercent,
    progressBarPercent: Math.min(100, Math.max(0, breakEvenPercent)),
    isBreakEven,
    breakEvenRevenue,
    additionalRevenueNeeded,
    profitGapToBreakEven,
    surplusProfit,
  };
}

// =====================================================================
// 5. PHIẾU DỰ TRÙ ĐI CHỢ TỰ ĐỘNG & FORMAT GỬI ZALO
// =====================================================================

export interface ShoppingListItem {
  ingredientId: string;
  code?: string;
  name: string;
  purchaseUnit: string;
  baseUnit: string;
  conversionRate: number;
  currentStock: number;
  minThreshold: number;
  suggestedPurchaseQty: number;
  unitPrice: number;
  estimatedCost: number;
}

export interface ShoppingListSummary {
  items: ShoppingListItem[];
  lowCount: number;
  totalEstimatedCost: number;
}

export function computeShoppingList(ingredients: Ingredient[]): ShoppingListSummary {
  const lowIngredients = ingredients
    .filter((ing) => Number(ing.currentStock || 0) <= Number(ing.minThreshold || 0))
    .slice()
    .sort((a, b) => a.currentStock - a.minThreshold - (b.currentStock - b.minThreshold));

  const items: ShoppingListItem[] = lowIngredients.map((ing) => {
    const current = Number(ing.currentStock || 0);
    const threshold = Math.max(0, Number(ing.minThreshold || 0));
    const conv = Math.max(1, Number(ing.conversionRate || 1));
    const targetBase =
      threshold > 0
        ? Math.max(threshold * 2, threshold + conv)
        : Math.max(conv, current + conv);
    const deficitBase = Math.max(conv, targetBase - Math.max(0, current));
    const suggestedPurchaseQty = Math.max(1, Math.ceil(deficitBase / conv));
    const unitPrice = Math.max(0, Number(ing.lastImportPrice || 0));
    return {
      ingredientId: ing.id,
      code: ing.code,
      name: ing.name,
      purchaseUnit: ing.purchaseUnit || ing.baseUnit || 'đơn vị',
      baseUnit: ing.baseUnit || 'đơn vị',
      conversionRate: conv,
      currentStock: current,
      minThreshold: threshold,
      suggestedPurchaseQty,
      unitPrice,
      estimatedCost: Math.round(suggestedPurchaseQty * unitPrice),
    };
  });

  const totalEstimatedCost = items.reduce((s, item) => s + item.estimatedCost, 0);

  return {
    items,
    lowCount: items.length,
    totalEstimatedCost,
  };
}

export function formatShoppingListForZalo(
  storeName: string,
  items: ShoppingListItem[],
  totalEstimatedCost: number,
  dateTs = Date.now()
): string {
  const dateStr = new Date(dateTs).toLocaleDateString('vi-VN');
  if (items.length === 0) {
    return `🛒 PHIẾU ĐI CHỢ — ${storeName} (${dateStr})\nHiện tại kho đã đủ định mức an toàn, chưa cần nhập thêm nguyên liệu.`;
  }
  const lines = [
    `🛒 PHIẾU DỰ TRÙ ĐI CHỢ — ${storeName} (${dateStr})`,
    `Tổng mặt hàng cần nhập: ${items.length} món`,
    `--------------------------------`,
    ...items.map((item, idx) => {
      const priceNote =
        item.unitPrice > 0 ? ` (~${formatVnd(item.estimatedCost)})` : '';
      return `${idx + 1}. ${item.name}: Mua ${item.suggestedPurchaseQty} ${item.purchaseUnit}${priceNote} [Tồn: ${item.currentStock}/${item.minThreshold} ${item.baseUnit}]`;
    }),
    `--------------------------------`,
    `💰 Ước tính tổng tiền cần chi: ${formatVnd(totalEstimatedCost)}`,
  ];
  return lines.join('\n');
}
