import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCsvContent,
  computeChannelMarginPreview,
  computeCategoryBreakdown,
  computeChannelBreakdown,
  computeDraftRecipeCost,
  computeInventoryValuation,
  computeItemUnitPrice,
  computeLoyaltyPointsEarned,
  computeMaxRedeemablePoints,
  computeOrderTotals,
  computePeakHourBuckets,
  computePeriodRevenueSeries,
  computePlatformFee,
  computePurchaseOrderTotals,
  computeRecipeCogs,
  computeShiftSummary,
  computeStaffSalesLeaderboard,
  computeStockDeductions,
  computeStoreLicenseState,
  computeToppingCogs,
  computeVietQrUrl,
  encodeCode39Bars,
  evaluateLoyaltyReward,
  evaluatePromotionDiscount,
  extendLicenseExpiry,
  formatCompactLicenseRemaining,
  formatInvoiceAmount,
  generateNextCode,
  generateStoreCode,
  hashStaffCredential,
  normalizeStoreCode,
  numberToVietnameseWords,
  parseCustomerMessage,
  resolveLoyaltyConfig,
  resolveMenuItemPriceForChannel,
  resolveStoreToppings,
  suggestPartnerChannelPrice,
  summarizeTableLiveItems,
} from './posMath';
import {
  DOPI_INCOME_APP_URL,
  firebaseConfig,
  isFirebaseConfigured,
  MASTER_PLANS,
  resolveFirebaseConfig,
} from '../config/firebaseConfig';
import { matchRecipeSuggestion } from '../data/recipeSuggestions';

test('computeItemUnitPrice adds size surcharge and toppings for drinks only', () => {
  const drinkPrice = computeItemUnitPrice(35000, 'L', true, [
    { id: 't1', name: 'Trân châu', price: 8000 },
    { id: 't2', name: 'Kem cheese', price: 10000 },
  ]);
  assert.equal(drinkPrice, 63000);

  const foodPrice = computeItemUnitPrice(49000, 'L', false, []);
  assert.equal(foodPrice, 49000);
});

test('computeOrderTotals ignores cancelled items and applies promo, points discount, VAT & platform fee', () => {
  const res = computeOrderTotals({
    items: [
      { unitPrice: 30000, unitCogs: 8000, quantity: 2, status: 'active' },
      { unitPrice: 40000, unitCogs: 10000, quantity: 1, status: 'active' },
      { unitPrice: 50000, unitCogs: 15000, quantity: 1, status: 'cancelled' },
    ],
    discountType: 'percent',
    discountValue: 10,
    pointsDiscount: 5000,
    vatPercent: 8,
    platformFeePercent: 25,
  });

  assert.equal(res.subtotal, 100000);
  assert.equal(res.discountAmount, 10000);
  assert.equal(res.pointsDiscount, 5000);
  // afterAllDiscount = 85000, vat 8% = 6800, total = 91800
  assert.equal(res.vatAmount, 6800);
  assert.equal(res.totalAmount, 91800);
  assert.equal(res.platformFeeAmount, 22950);
  assert.equal(res.netRevenueAfterPlatformFee, 68850);
  assert.equal(res.totalCogs, 26000);
  assert.equal(res.activeItemCount, 3);
});

test('computeRecipeCogs flags high cost recipes and supports Combos', () => {
  const ingredients = [
    {
      id: 'ing_chicken',
      name: 'Gà',
      baseUnit: 'phần',
      purchaseUnit: 'khay',
      conversionRate: 10,
      lastImportPrice: 285000,
      currentStock: 20,
      minThreshold: 5,
      history: [],
    },
    {
      id: 'ing_coffee',
      name: 'Cà phê',
      baseUnit: 'g',
      purchaseUnit: 'kg',
      conversionRate: 1000,
      lastImportPrice: 240000,
      currentStock: 4000,
      minThreshold: 500,
      history: [],
    },
  ];

  const highCost = computeRecipeCogs(
    { price: 55000, recipe: [{ ingredientId: 'ing_chicken', quantity: 1 }] },
    ingredients
  );
  assert.equal(highCost.cogs, 28500);
  assert.equal(highCost.isHighCost, true);

  const healthy = computeRecipeCogs(
    { price: 30000, recipe: [{ ingredientId: 'ing_coffee', quantity: 25 }] },
    ingredients
  );
  assert.equal(healthy.cogs, 6000);
  assert.equal(healthy.isHighCost, false);

  const comboCogs = computeRecipeCogs(
    {
      price: 75000,
      recipe: [],
      isCombo: true,
      comboItems: [
        { menuItemId: 'm_cf', menuItemName: 'Cà phê', quantity: 2 },
        { menuItemId: 'm_ga', menuItemName: 'Gà', quantity: 1 },
      ],
    },
    ingredients,
    [
      { id: 'm_cf', recipe: [{ ingredientId: 'ing_coffee', quantity: 25 }] },
      { id: 'm_ga', recipe: [{ ingredientId: 'ing_chicken', quantity: 1 }] },
    ]
  );
  assert.equal(comboCogs.cogs, 40500);
  assert.equal(comboCogs.isHighCost, true);
});

test('computeStockDeductions aggregates single items and combo components', () => {
  const deductions = computeStockDeductions(
    [
      { menuItemId: 'm1', quantity: 2, status: 'active' },
      { menuItemId: 'm1', quantity: 1, status: 'cancelled' },
      { menuItemId: 'combo1', quantity: 1, status: 'active' },
    ],
    [
      { id: 'm1', recipe: [{ ingredientId: 'coffee', quantity: 25 }] },
      { id: 'm2', recipe: [{ ingredientId: 'bread', quantity: 1 }] },
      {
        id: 'combo1',
        recipe: [],
        isCombo: true,
        comboItems: [
          { menuItemId: 'm1', menuItemName: 'CF', quantity: 1 },
          { menuItemId: 'm2', menuItemName: 'Bánh', quantity: 2 },
        ],
      },
    ]
  );
  assert.equal(deductions.coffee, 75);
  assert.equal(deductions.bread, 2);
});

test('computeShiftSummary calculates expected cash and variance', () => {
  const summary = computeShiftSummary(
    {
      openingCash: 500000,
      cashSales: 1200000,
      vouchers: [
        { id: 'v1', type: 'out', amount: 30000, reason: 'Đá bi', createdByName: 'A', createdAt: 1 },
        { id: 'v2', type: 'in', amount: 100000, reason: 'Nạp tiền lẻ', createdByName: 'A', createdAt: 2 },
      ],
    },
    1750000
  );
  assert.equal(summary.expectedCash, 1770000);
  assert.equal(summary.variance, -20000);
  assert.equal(summary.varianceStatus, 'shortage');
});

test('computeStoreLicenseState and extendLicenseExpiry enforce 24h trial and stacking', () => {
  const now = 1_700_000_000_000;
  const trialOnly = computeStoreLicenseState(
    { trialEndsAt: now + 3600_000, licenseEndsAt: null, planLabel: 'Trial' },
    now
  );
  assert.equal(trialOnly.isActive, true);
  assert.equal(trialOnly.isTrial, true);

  const expired = computeStoreLicenseState(
    { trialEndsAt: now - 1000, licenseEndsAt: null, planLabel: 'Trial' },
    now
  );
  assert.equal(expired.isActive, false);

  const extended = extendLicenseExpiry(now + 5 * 86400_000, 30, now);
  assert.equal(extended, now + 35 * 86400_000);
});

test('store code helpers and store-scoped staff credential hashing work cleanly', () => {
  const generated = generateStoreCode();
  assert.match(generated, /^DOPI-\d{4}$/);
  assert.equal(normalizeStoreCode('  dopi-4829  '), 'DOPI-4829');

  const h1 = hashStaffCredential('Order@DopiPos.vn ', '0901 234 567', 'store_A');
  const h2 = hashStaffCredential('order@dopipos.vn', '0901234567', 'store_A');
  const h3 = hashStaffCredential('order@dopipos.vn', '0901234567', 'store_B');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.match(h1, /^[a-zA-Z0-9_-]+$/);

  const url = computeVietQrUrl(
    { bankBin: '970422', bankShortName: 'MB', accountNo: '0909 888 666', accountName: 'NGUYEN AN' },
    45000,
    'DP102030'
  );
  assert.ok(url?.includes('970422-0909888666-compact2.png'));
  assert.ok(url?.includes('amount=45000'));
});

test('loyalty points, platform fee, and Happy Hour promotions evaluate accurately', () => {
  assert.equal(computePlatformFee(100000, 25), 25000);
  assert.equal(computeLoyaltyPointsEarned(95000, { enabled: true, vndPerPoint: 10000, pointRedeemValue: 1000 }), 9);

  const maxRedeem = computeMaxRedeemablePoints(50, 35000, {
    enabled: true,
    vndPerPoint: 10000,
    pointRedeemValue: 1000,
  });
  assert.equal(maxRedeem.maxPoints, 35);
  assert.equal(maxRedeem.maxDiscountVnd, 35000);

  const happyPromo = {
    id: 'p1',
    code: 'GIOVANG',
    name: 'Giờ vàng chiều',
    discountType: 'percent' as const,
    discountValue: 15,
    minOrderAmount: 50000,
    happyHourStart: '14:00',
    happyHourEnd: '17:00',
    active: true,
    createdAt: 1,
  };
  const at15h = new Date(2026, 10, 29, 15, 30, 0).getTime();
  const at10h = new Date(2026, 10, 29, 10, 0, 0).getTime();

  const okEval = evaluatePromotionDiscount(happyPromo, 100000, at15h);
  assert.equal(okEval.eligible, true);
  assert.equal(okEval.discountAmount, 15000);

  const wrongHour = evaluatePromotionDiscount(happyPromo, 100000, at10h);
  assert.equal(wrongHour.eligible, false);

  const tooLow = evaluatePromotionDiscount(happyPromo, 30000, at15h);
  assert.equal(tooLow.eligible, false);
});

test('computeInventoryValuation and computePurchaseOrderTotals work accurately', () => {
  const val = computeInventoryValuation([
    {
      id: 'i1',
      name: 'Coffee',
      baseUnit: 'g',
      purchaseUnit: 'kg',
      conversionRate: 1000,
      lastImportPrice: 200000,
      currentStock: 500,
      minThreshold: 600,
      history: [],
    },
    {
      id: 'i2',
      name: 'Milk',
      baseUnit: 'ml',
      purchaseUnit: 'lít',
      conversionRate: 1000,
      lastImportPrice: 30000,
      currentStock: 2000,
      minThreshold: 500,
      history: [],
    },
  ]);
  assert.equal(val.totalStockValue, 160000);
  assert.equal(val.lowStockCount, 1);
  assert.equal(val.outOfStockCount, 0);

  const po = computePurchaseOrderTotals(
    [
      { quantityPurchaseUnit: 2, unitPrice: 200000 },
      { quantityPurchaseUnit: 5, unitPrice: 30000 },
    ],
    20000,
    15000
  );
  assert.equal(po.subtotal, 550000);
  assert.equal(po.totalAmount, 545000);
});

test('reports: period series, channel breakdown, peak hours, staff order KPI & CSV export', () => {
  const baseDay = new Date(2026, 10, 29, 0, 0, 0, 0).getTime();
  const orders = [
    {
      id: 'o1',
      channel: 'grabfood' as const,
      totalAmount: 100000,
      platformFeeAmount: 25000,
      totalCogs: 30000,
      paidAt: baseDay + 9 * 3600_000,
      createdAt: baseDay + 9 * 3600_000,
      paidByName: 'Lan',
      createdByName: 'An',
    },
    {
      id: 'o2',
      channel: 'dine_in' as const,
      totalAmount: 50000,
      platformFeeAmount: 0,
      totalCogs: 15000,
      paidAt: baseDay + 14 * 3600_000,
      createdAt: baseDay + 14 * 3600_000,
      paidByName: 'Lan',
      createdByName: 'Lan',
    },
    {
      id: 'o3',
      channel: 'dine_in' as const,
      totalAmount: 80000,
      platformFeeAmount: 0,
      totalCogs: 20000,
      paidAt: baseDay + 15 * 3600_000,
      createdAt: baseDay + 15 * 3600_000,
      paidByName: 'Lan',
      createdByName: 'An',
    },
  ];
  const hourly = computePeriodRevenueSeries(orders, baseDay, baseDay + 24 * 3600_000 - 1, 'hour');
  assert.equal(hourly.find((b) => b.label === '9h')?.revenue, 100000);
  assert.equal(hourly.find((b) => b.label === '9h')?.platformFee, 25000);
  assert.equal(hourly.find((b) => b.label === '9h')?.grossProfit, 45000);

  const channels = computeChannelBreakdown(orders);
  const grab = channels.find((c) => c.channel === 'grabfood');
  assert.equal(grab?.grossRevenue, 100000);
  assert.equal(grab?.platformFee, 25000);
  assert.equal(grab?.netProfit, 45000);

  const peaks = computePeakHourBuckets(orders);
  const afternoon = peaks.find((p) => p.id === 'afternoon');
  assert.equal(afternoon?.orderCount, 2);
  assert.equal(afternoon?.revenue, 130000);

  const cats = computeCategoryBreakdown(
    orders,
    [
      { orderId: 'o1', menuItemId: 'm1', quantity: 2, unitPrice: 50000, status: 'active' },
      { orderId: 'o2', menuItemId: 'm2', quantity: 1, unitPrice: 50000, status: 'active' },
    ],
    [
      { id: 'm1', category: 'Cà phê' },
      { id: 'm2', category: 'Trà sữa' },
    ]
  );
  assert.equal(cats[0].category, 'Cà phê');
  assert.equal(cats[0].revenue, 100000);

  const lb = computeStaffSalesLeaderboard(orders);
  assert.equal(lb[0].staffName, 'An');
  assert.equal(lb[0].orderCount, 2);
  assert.equal(lb[0].totalRevenue, 180000);

  const csv = buildCsvContent(['Tên', 'Giá'], [['Cà phê, đá', 29000]]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"Cà phê, đá",29000'));
});

test('numberToVietnameseWords and formatInvoiceAmount format Vietnamese invoices accurately', () => {
  assert.equal(formatInvoiceAmount(374000), '374,000');
  assert.equal(formatInvoiceAmount(18000), '18,000');

  assert.equal(numberToVietnameseWords(0), 'Không đồng');
  assert.equal(numberToVietnameseWords(18000), 'Mười tám nghìn đồng');
  assert.equal(numberToVietnameseWords(15000), 'Mười lăm nghìn đồng');
  assert.equal(numberToVietnameseWords(21000), 'Hai mươi mốt nghìn đồng');
  assert.equal(numberToVietnameseWords(374000), 'Ba trăm bảy mươi bốn nghìn đồng');
  assert.equal(numberToVietnameseWords(1005000), 'Một triệu không trăm lẻ năm nghìn đồng');
  assert.equal(numberToVietnameseWords(2500500), 'Hai triệu năm trăm nghìn năm trăm đồng');
});

test('parseCustomerMessage extracts Vietnamese phone, customer name, address, and item hint', () => {
  const parsed = parseCustomerMessage(
    'Chị Lan 0909123456 giao 123 Nguyễn Trãi Q1 lấy 2 bịch bánh tráng tỏi'
  );
  assert.equal(parsed.phone, '0909123456');
  assert.equal(parsed.name, 'Chị Lan');
  assert.equal(parsed.address, '123 Nguyễn Trãi Q1');
  assert.equal(parsed.itemHint, '2 bịch bánh tráng tỏi');

  const parsedIntl = parseCustomerMessage(
    'Anh Hùng +84 918.222.333 ship tới 45 Lê Lợi Q1 đặt 3 ly trà đào'
  );
  assert.equal(parsedIntl.phone, '0918222333');
  assert.equal(parsedIntl.name, 'Anh Hùng');
  assert.ok(parsedIntl.address.includes('45 Lê Lợi Q1'));
  assert.equal(parsedIntl.itemHint, '3 ly trà đào');
});

test('matchRecipeSuggestion matches accent-insensitive and alias FnB item names', () => {
  const cfDen = matchRecipeSuggestion('CF đen đá');
  assert.equal(cfDen?.id, 'cf_den');

  const traDao = matchRecipeSuggestion('tra dao cam sa');
  assert.equal(traDao?.id, 'tra_dao');

  const btt = matchRecipeSuggestion('Bánh tráng tỏi đặc biệt');
  assert.equal(btt?.id, 'banh_trang_toi');

  const none = matchRecipeSuggestion('abc');
  assert.equal(none, null);
});

test('generateNextCode and computeDraftRecipeCost calculate live SKU and cost tiers', () => {
  assert.equal(generateNextCode('NL', ['NL01', 'NL05', undefined], 2), 'NL06');
  assert.equal(generateNextCode('SP', [], 3), 'SP001');
  assert.equal(generateNextCode('KH', ['KH009'], 3), 'KH010');

  const summary = computeDraftRecipeCost(
    [
      {
        ingredientId: 'ing_cf',
        name: 'Cà phê bột',
        quantity: 20,
        baseUnit: 'g',
        purchaseUnit: 'kg',
        conversionRate: 1000,
        estimatedImportPrice: 220000,
      },
      {
        name: 'Đường cát',
        quantity: 20,
        baseUnit: 'g',
        purchaseUnit: 'kg',
        conversionRate: 1000,
        estimatedImportPrice: 26000,
      },
    ],
    [
      {
        id: 'ing_cf',
        code: 'NL01',
        name: 'Cà phê bột',
        baseUnit: 'g',
        purchaseUnit: 'kg',
        conversionRate: 1000,
        lastImportPrice: 250000, // real price 250đ/g -> 5000đ for 20g
        currentStock: 1000,
        minThreshold: 200,
        history: [],
      },
    ],
    25000
  );
  // 5000 (real) + 520 (estimated) = 5520 -> 22.1% -> good
  assert.equal(summary.cogs, 5520);
  assert.equal(summary.grossProfit, 19480);
  assert.equal(summary.tier, 'good');

  const highCost = computeDraftRecipeCost(
    [
      {
        name: 'Đùi gà',
        quantity: 1,
        baseUnit: 'phần',
        purchaseUnit: 'khay',
        conversionRate: 10,
        estimatedImportPrice: 250000,
      },
    ],
    [],
    50000
  );
  assert.equal(highCost.costRatioPercent, 50);
  assert.equal(highCost.tier, 'danger');
});

test('partner delivery app pricing: channel price resolution, break-even markup & margin preview', () => {
  const item = {
    price: 29000,
    channelPrices: {
      grabfood: 39000,
      shopeefood: 38000,
    },
  };

  assert.equal(resolveMenuItemPriceForChannel(item, 'dine_in'), 29000);
  assert.equal(resolveMenuItemPriceForChannel(item, 'takeaway'), 29000);
  assert.equal(resolveMenuItemPriceForChannel(item, 'grabfood'), 39000);
  assert.equal(resolveMenuItemPriceForChannel(item, 'shopeefood'), 38000);
  // Fallback to store price when BeFood isn't customized
  assert.equal(resolveMenuItemPriceForChannel(item, 'befood'), 29000);

  // 29,000 / (1 - 0.25) = 38,666.67 -> rounded up to nearest 1,000 = 39,000
  const suggestedGrab = suggestPartnerChannelPrice(29000, 25);
  assert.equal(suggestedGrab, 39000);
  // 29,000 / (1 - 0.22) = 37,179.48 -> 38,000
  const suggestedShopee = suggestPartnerChannelPrice(29000, 22);
  assert.equal(suggestedShopee, 38000);
  assert.equal(suggestPartnerChannelPrice(29000, 0), 29000);

  const preview = computeChannelMarginPreview(39000, 25, 29000, 8000);
  assert.equal(preview.platformFeeAmount, 9750);
  assert.equal(preview.netProceeds, 29250);
  assert.equal(preview.diffVsStorePrice, 250);
  assert.equal(preview.grossProfit, 21250);
});

test('MASTER_PLANS pricing follows 59k / 150k / 300k / 600k VND with non-increasing monthly cost and Tính lương perks', () => {
  assert.equal(DOPI_INCOME_APP_URL, 'https://dopifc.github.io/Income/');
  const byId = new Map(MASTER_PLANS.map((p) => [p.id, p]));
  assert.equal(byId.get('1M')?.priceVnd, 59000);
  assert.equal(byId.get('3M')?.priceVnd, 150000);
  assert.equal(byId.get('6M')?.priceVnd, 300000);
  assert.equal(byId.get('1Y')?.priceVnd, 600000);

  // 1M gets 5% discount (not free); 3M+ gets free 3-month Tính lương key
  assert.equal(byId.get('1M')?.incomeAppFree, false);
  assert.ok(byId.get('1M')?.incomeAppPerk.includes('5%'));
  assert.equal(byId.get('3M')?.incomeAppFree, true);
  assert.ok(byId.get('3M')?.incomeAppPerk.includes('FREE'));
  assert.ok(byId.get('3M')?.incomeAppPerk.includes('3 tháng'));

  const monthlyRates = MASTER_PLANS.map((p) => p.priceVnd / (p.durationDays / 30));
  for (let i = 1; i < monthlyRates.length; i += 1) {
    assert.ok(
      monthlyRates[i] <= monthlyRates[i - 1],
      `Plan ${MASTER_PLANS[i].id} monthly rate must not exceed ${MASTER_PLANS[i - 1].id}`
    );
  }
  assert.ok(monthlyRates[1] < monthlyRates[0]);
});

test('resolveFirebaseConfig prioritizes VITE env vars and VITE_FIREBASE_CONFIG_JSON over local fallback', () => {
  const empty = resolveFirebaseConfig({}, {});
  assert.equal(isFirebaseConfigured(empty), false);

  const fromJsonSecret = resolveFirebaseConfig(
    {
      VITE_FIREBASE_CONFIG_JSON: JSON.stringify({
        apiKey: 'secret-key',
        projectId: 'demo-proj',
        firestoreDatabaseId: 'db-1',
        authDomain: 'demo-proj.firebaseapp.com',
      }),
    },
    {}
  );
  assert.equal(isFirebaseConfigured(fromJsonSecret), true);
  assert.equal(fromJsonSecret.apiKey, 'secret-key');
  assert.equal(fromJsonSecret.firestoreDatabaseId, 'db-1');

  const fromIndividual = resolveFirebaseConfig(
    {
      VITE_FIREBASE_API_KEY: 'env-key',
      VITE_FIREBASE_PROJECT_ID: 'env-proj',
      VITE_FIREBASE_DATABASE_ID: 'env-db',
    },
    { apiKey: 'fallback-key', projectId: 'fallback-proj', firestoreDatabaseId: 'fallback-db' }
  );
  assert.equal(fromIndividual.apiKey, 'env-key');
  assert.equal(fromIndividual.projectId, 'env-proj');
  assert.equal(fromIndividual.firestoreDatabaseId, 'env-db');

  const fromFallback = resolveFirebaseConfig(
    {},
    { apiKey: 'local-key', projectId: 'local-proj', firestoreDatabaseId: 'local-db' }
  );
  assert.equal(isFirebaseConfigured(fromFallback), true);
  assert.equal(fromFallback.apiKey, 'local-key');
  assert.equal(typeof isFirebaseConfigured(firebaseConfig), 'boolean');
});

test('customizable toppings: fallback, recipe COGS, and automatic inventory stock deductions', () => {
  // Undefined falls back to 5 default toppings; explicit [] stays empty
  const defaults = resolveStoreToppings(undefined);
  assert.equal(defaults.length, 5);
  assert.equal(defaults[0].available, true);
  assert.deepEqual(resolveStoreToppings([]), []);

  const ingredients = [
    {
      id: 'ing_boba',
      name: 'Trân châu sống',
      baseUnit: 'g',
      purchaseUnit: 'kg',
      conversionRate: 1000,
      lastImportPrice: 60000, // 60đ/g
      currentStock: 2000,
      minThreshold: 500,
      history: [],
    },
    {
      id: 'ing_tea',
      name: 'Trà đen',
      baseUnit: 'g',
      purchaseUnit: 'kg',
      conversionRate: 1000,
      lastImportPrice: 200000,
      currentStock: 1000,
      minThreshold: 200,
      history: [],
    },
  ];

  const bobaTopping = {
    id: 'top_boba_custom',
    name: 'Trân châu đường đen',
    price: 10000,
    available: true,
    recipe: [{ ingredientId: 'ing_boba', quantity: 40 }], // 40g * 60đ = 2400đ
  };

  const cogs = computeToppingCogs(bobaTopping, ingredients);
  assert.equal(cogs.cogs, 2400);
  assert.equal(cogs.grossProfit, 7600);
  assert.equal(cogs.isHighCost, false);

  const deductions = computeStockDeductions(
    [
      {
        menuItemId: 'm_ts',
        quantity: 2,
        status: 'active',
        toppings: [{ id: 'top_boba_custom', name: 'Trân châu đường đen', price: 10000 }],
      },
      {
        menuItemId: 'm_ts',
        quantity: 1,
        status: 'cancelled',
        toppings: [{ id: 'top_boba_custom', name: 'Trân châu đường đen', price: 10000 }],
      },
    ],
    [{ id: 'm_ts', recipe: [{ ingredientId: 'ing_tea', quantity: 10 }] }],
    [bobaTopping]
  );

  // 2 active drinks -> 20g tea + 80g boba; cancelled item ignored
  assert.equal(deductions.ing_tea, 20);
  assert.equal(deductions.ing_boba, 80);
});

test('configurable loyalty reward milestones evaluate Free Up Size, Free Topping, Voucher, Percent, and Free Item accurately', () => {
  const cfg = resolveLoyaltyConfig(undefined);
  assert.ok(cfg.rewards && cfg.rewards.length >= 3);
  assert.equal(cfg.rewards[0].rewardType, 'free_upsize');

  const cartItems = [
    {
      size: 'L' as const,
      unitPrice: 45000,
      quantity: 1,
      status: 'active' as const,
      toppings: [{ id: 'top_cheese', name: 'Kem cheese', price: 10000 }],
    },
    {
      size: 'S' as const,
      unitPrice: 25000,
      quantity: 1,
      status: 'active' as const,
      toppings: [],
    },
  ];

  // 1. Free Up Size on Size L -> 10,000đ discount
  const upsizeOk = evaluateLoyaltyReward(
    { id: 'r1', name: 'Free Up Size', pointsRequired: 10, rewardType: 'free_upsize', maxDiscountVnd: 10000, active: true },
    15,
    cartItems,
    70000
  );
  assert.equal(upsizeOk.eligible, true);
  assert.equal(upsizeOk.discountAmount, 10000);
  assert.equal(upsizeOk.pointsCost, 10);

  // Free Up Size when cart only has Size S -> ineligible with clear reason
  const upsizeNoML = evaluateLoyaltyReward(
    { id: 'r1', name: 'Free Up Size', pointsRequired: 10, rewardType: 'free_upsize', maxDiscountVnd: 10000, active: true },
    15,
    [{ size: 'S', unitPrice: 25000, quantity: 1, status: 'active', toppings: [] }],
    25000
  );
  assert.equal(upsizeNoML.eligible, false);
  assert.ok(upsizeNoML.reason?.includes('Size M/L'));

  // 2. Free Topping -> 10,000đ discount
  const toppingOk = evaluateLoyaltyReward(
    { id: 'r2', name: 'Free Topping', pointsRequired: 12, rewardType: 'free_topping', maxDiscountVnd: 12000, active: true },
    12,
    cartItems,
    70000
  );
  assert.equal(toppingOk.eligible, true);
  assert.equal(toppingOk.discountAmount, 10000);

  // 3. Insufficient points
  const notEnoughPts = evaluateLoyaltyReward(
    { id: 'r3', name: 'Giảm 25k', pointsRequired: 25, rewardType: 'discount_amount', discountValue: 25000, active: true },
    18,
    cartItems,
    70000
  );
  assert.equal(notEnoughPts.eligible, false);
  assert.ok(notEnoughPts.reason?.includes('7 điểm'));

  // 4. Percent discount with max cap
  const pctCapped = evaluateLoyaltyReward(
    {
      id: 'r4',
      name: 'Giảm 30% (tối đa 15k)',
      pointsRequired: 20,
      rewardType: 'discount_percent',
      discountValue: 30,
      maxDiscountVnd: 15000,
      active: true,
    },
    30,
    cartItems,
    70000
  );
  assert.equal(pctCapped.eligible, true);
  assert.equal(pctCapped.discountAmount, 15000);

  // 5. Free Item capped at 35,000đ
  const freeItem = evaluateLoyaltyReward(
    {
      id: 'r5',
      name: 'Tặng 1 ly miễn phí',
      pointsRequired: 40,
      rewardType: 'free_item',
      maxDiscountVnd: 35000,
      active: true,
    },
    45,
    cartItems,
    70000
  );
  assert.equal(freeItem.eligible, true);
  assert.equal(freeItem.discountAmount, 35000);
});

test('formatCompactLicenseRemaining renders single-line mobile countdown accurately', () => {
  assert.equal(formatCompactLicenseRemaining(0), 'Hết hạn');
  assert.equal(formatCompactLicenseRemaining(-5000), 'Hết hạn');
  assert.equal(formatCompactLicenseRemaining(365 * 86400 * 1000 + 3600 * 1000), 'Còn 365 ngày');
  assert.equal(formatCompactLicenseRemaining(1 * 86400 * 1000), 'Còn 1 ngày');
  assert.equal(formatCompactLicenseRemaining(5 * 3600 * 1000 + 12 * 60 * 1000 + 9 * 1000), 'Còn 05:12:09');
});

test('encodeCode39Bars produces deterministic Code 39 barcode bars with sanitization', () => {
  const encoded = encodeCode39Bars('hd-0042');
  assert.equal(encoded.normalizedText, 'HD-0042');
  assert.ok(encoded.bars.length > 20);
  assert.ok(encoded.totalWidth > 80);
  // Every bar must fit within totalWidth and have positive width (1 or 3)
  for (const bar of encoded.bars) {
    assert.ok(bar.width === 1 || bar.width === 3);
    assert.ok(bar.x >= 0 && bar.x + bar.width <= encoded.totalWidth);
  }

  // Empty or invalid input falls back cleanly
  const fallback = encodeCode39Bars('!!!');
  assert.equal(fallback.normalizedText, 'DOPI0001');
  assert.ok(fallback.bars.length > 20);
});

test('summarizeTableLiveItems filters cancelled items and caps preview lines at 3', () => {
  const mkItem = (id: string, name: string, qty: number, price: number, status: 'active' | 'cancelled' = 'active', size: 'S' | 'M' | 'L' = 'M') => ({
    id,
    orderId: 'o1',
    tableId: 't1',
    tableName: 'Bàn 01',
    menuItemId: id,
    menuItemName: name,
    quantity: qty,
    basePrice: price,
    unitPrice: price,
    unitCogs: 10000,
    size,
    sugar: '100%',
    ice: 'Bình thường',
    toppings: [],
    note: '',
    status,
    orderedByName: 'An',
    orderedByRole: 'owner' as const,
    orderedAt: 1000,
    updatedAt: 1000,
  });

  const summary = summarizeTableLiveItems(
    [
      mkItem('i1', 'Cà phê sữa đá', 2, 29000, 'active', 'L'),
      mkItem('i2', 'Trà đào cam sả', 1, 35000),
      mkItem('i3', 'Bánh tráng tỏi', 1, 25000),
      mkItem('i4', 'Trà sữa truyền thống', 3, 32000),
      mkItem('i5', 'Món đã hủy', 2, 40000, 'cancelled'),
    ],
    3
  );

  assert.equal(summary.visibleItems.length, 3);
  assert.equal(summary.remainingLineCount, 1);
  assert.equal(summary.totalQty, 7);
  assert.equal(summary.subtotal, 2 * 29000 + 35000 + 25000 + 3 * 32000);
  assert.equal(summary.visibleItems[0].variant, 'Size L');
  assert.equal(summary.visibleItems[1].variant, undefined);
});




