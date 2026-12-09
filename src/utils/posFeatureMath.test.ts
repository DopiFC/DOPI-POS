import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultFixedCostsForMonth,
  buildTableQrUrl,
  computeMonthlyPayrollSummary,
  computeMonthlyProfitAndBreakEven,
  computeShiftDurationMinutes,
  computeShiftEstimatedPay,
  computeShoppingList,
  formatHoursFromMinutes,
  formatShiftTimerClock,
  formatShoppingListForZalo,
  getMonthKeyFromTimestamp,
  parseGuestQrHash,
} from './posFeatureMath';
import { buildCsvContent } from './posMath';
import type { Ingredient, StaffMember, TimeLog } from '../types/pos';

test('Table QR URL builder & #guest hash parser work cleanly with GitHub Pages base paths', () => {
  const url = buildTableQrUrl('CAFE01', 'ban_03', 'https://dopifc.github.io/DOPI-POS/?old=1#pos');
  assert.equal(url, 'https://dopifc.github.io/DOPI-POS/#guest?store=CAFE01&table=ban_03');

  const parsed = parseGuestQrHash(url);
  assert.deepEqual(parsed, { store: 'CAFE01', table: 'ban_03' });

  const parsedHashOnly = parseGuestQrHash('#guest?store=store_abc&table=t%2002');
  assert.deepEqual(parsedHashOnly, { store: 'store_abc', table: 't 02' });

  assert.equal(parseGuestQrHash('#order?store=CAFE01'), null);
  assert.equal(parseGuestQrHash('#guest?store=CAFE01'), null);
});

test('Staff shift duration, hourly/per_shift pay, clock formatting, and monthly payroll backward compatibility', () => {
  const checkIn = new Date(2026, 11, 5, 8, 0, 0).getTime();
  const checkOut = new Date(2026, 11, 5, 12, 30, 0).getTime(); // 4.5 hours = 270 mins
  const mins = computeShiftDurationMinutes(checkIn, checkOut);
  assert.equal(mins, 270);

  assert.equal(computeShiftEstimatedPay(mins, 'hourly', 25000), 112500);
  assert.equal(computeShiftEstimatedPay(mins, 'per_shift', 150000), 150000);
  assert.equal(computeShiftEstimatedPay(mins, 'hourly', 0), 0);

  assert.equal(formatShiftTimerClock(3665 * 1000), '01:01:05');
  assert.equal(formatHoursFromMinutes(270), '4g 30p');
  assert.equal(getMonthKeyFromTimestamp(checkIn), '2026-12');

  // Legacy staff docs without wageType/wageRate remain compatible (defaults to hourly / 0)
  const staff: StaffMember[] = [
    {
      id: 'st_1',
      name: 'Lan Order',
      email: 'lan@dopi.vn',
      phone: '0901111111',
      role: 'order',
      active: true,
      wageType: 'hourly',
      wageRate: 25000,
      createdAt: checkIn,
    },
    {
      id: 'st_legacy',
      name: 'Minh Thu ngân',
      email: 'minh@dopi.vn',
      phone: '0902222222',
      role: 'cashier',
      active: true,
      createdAt: checkIn,
    },
  ];

  const logs: TimeLog[] = [
    {
      id: 'tl_1',
      storeId: 's1',
      staffId: 'st_1',
      staffName: 'Lan Order',
      checkIn,
      checkOut,
      totalMinutes: 270,
      wageType: 'hourly',
      wageRate: 25000,
      estimatedPay: 112500,
      createdAt: checkIn,
    },
    {
      id: 'tl_2',
      storeId: 's1',
      staffId: 'st_1',
      staffName: 'Lan Order',
      checkIn: new Date(2026, 11, 6, 14, 0, 0).getTime(),
      checkOut: new Date(2026, 11, 6, 18, 0, 0).getTime(),
      totalMinutes: 240,
      wageType: 'hourly',
      wageRate: 25000,
      estimatedPay: 100000,
      createdAt: checkIn,
    },
    {
      id: 'tl_other_month',
      storeId: 's1',
      staffId: 'st_1',
      staffName: 'Lan Order',
      checkIn: new Date(2026, 10, 20, 8, 0, 0).getTime(),
      checkOut: new Date(2026, 10, 20, 12, 0, 0).getTime(),
      totalMinutes: 240,
      wageType: 'hourly',
      wageRate: 25000,
      estimatedPay: 100000,
      createdAt: checkIn,
    },
  ];

  const payroll = computeMonthlyPayrollSummary(staff, logs, '2026-12');
  assert.equal(payroll.totalShifts, 2);
  assert.equal(payroll.totalMinutes, 510);
  assert.equal(payroll.totalPayroll, 212500);
  assert.equal(payroll.rows[0].staffId, 'st_1');
  assert.equal(payroll.rows[0].totalHours, 8.5);
  assert.equal(payroll.rows[1].staffId, 'st_legacy');
  assert.equal(payroll.rows[1].totalPay, 0);
});

test('OPEX & Break-Even Tracker computes Lãi gộp thực tế, Net Profit, and break-even progress accurately', () => {
  const defaults = buildDefaultFixedCostsForMonth('s1', '2026-12', []);
  assert.equal(defaults.length, 4);

  // Progressing toward break-even (75%)
  const progress = computeMonthlyProfitAndBreakEven({
    netRevenue: 30_000_000,
    cogs: 10_000_000,
    platformFees: 3_000_000,
    nonSalesOutflows: 2_000_000,
    totalFixedCosts: 20_000_000,
  });
  assert.equal(progress.grossProfitReal, 15_000_000);
  assert.equal(progress.netProfitReal, -5_000_000);
  assert.equal(progress.breakEvenPercent, 75);
  assert.equal(progress.progressBarPercent, 75);
  assert.equal(progress.isBreakEven, false);
  assert.equal(progress.profitGapToBreakEven, 5_000_000);
  assert.equal(progress.additionalRevenueNeeded, 10_000_000);

  // Surpassed break-even (125%)
  const surpassed = computeMonthlyProfitAndBreakEven({
    netRevenue: 50_000_000,
    cogs: 20_000_000,
    platformFees: 3_000_000,
    nonSalesOutflows: 2_000_000,
    totalFixedCosts: 20_000_000,
  });
  assert.equal(surpassed.grossProfitReal, 25_000_000);
  assert.equal(surpassed.netProfitReal, 5_000_000);
  assert.equal(surpassed.breakEvenPercent, 125);
  assert.equal(surpassed.progressBarPercent, 100);
  assert.equal(surpassed.isBreakEven, true);
  assert.equal(surpassed.surplusProfit, 5_000_000);
  assert.equal(surpassed.additionalRevenueNeeded, 0);
});

test('Auto Shopping List filters low-stock items, computes cost, formats Zalo message, and CSV has UTF-8 BOM', () => {
  const ingredients: Ingredient[] = [
    {
      id: 'ing_1',
      code: 'NL01',
      name: 'Sữa đặc Ngôi Sao',
      baseUnit: 'hộp',
      purchaseUnit: 'hộp',
      conversionRate: 1,
      currentStock: 2,
      minThreshold: 5,
      lastImportPrice: 22000,
      history: [],
    },
    {
      id: 'ing_2',
      code: 'NL02',
      name: 'Cà phê hạt Robusta',
      baseUnit: 'g',
      purchaseUnit: 'kg',
      conversionRate: 1000,
      currentStock: 8000,
      minThreshold: 3000,
      lastImportPrice: 180000,
      history: [],
    },
    {
      id: 'ing_3',
      code: 'NL03',
      name: 'Trân châu đen',
      baseUnit: 'g',
      purchaseUnit: 'gói',
      conversionRate: 1000,
      currentStock: 0,
      minThreshold: 0,
      lastImportPrice: 45000,
      history: [],
    },
  ];

  const list = computeShoppingList(ingredients);
  assert.equal(list.lowCount, 2);
  // ing_1: target = 5*2 = 10 hộp, suggested = 10 - 2 = 8 -> 8 * 22000 = 176000
  // ing_3: target = 1000g (1 gói), suggested = 1 -> 1 * 45000 = 45000
  const item1 = list.items.find((i) => i.ingredientId === 'ing_1');
  const item3 = list.items.find((i) => i.ingredientId === 'ing_3');
  assert.equal(item1?.suggestedPurchaseQty, 8);
  assert.equal(item3?.suggestedPurchaseQty, 1);
  assert.equal(list.totalEstimatedCost, 221000);

  const zaloText = formatShoppingListForZalo('DOPI Coffee', list.items, list.totalEstimatedCost);
  assert.ok(zaloText.includes('DOPI Coffee'));
  assert.ok(zaloText.includes('Sữa đặc Ngôi Sao'));
  assert.ok(zaloText.includes('221.000'));

  const csv = buildCsvContent(['Tên món', 'Số lượng'], [['Cà phê sữa', 2]]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('Cà phê sữa,2'));
});
