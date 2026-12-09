import {
  DEFAULT_CHANNEL_COMMISSIONS,
  DEFAULT_LOYALTY_CONFIG,
  DEFAULT_LOYALTY_REWARDS,
  DEFAULT_STORE_TOPPINGS,
  SALES_CHANNELS,
  SIZE_SURCHARGES,
} from '../config/firebaseConfig';
import type {
  BankConfig,
  CashShift,
  ChannelCommissionConfig,
  DeliverySettings,
  Ingredient,
  LoyaltyConfig,
  LoyaltyRewardRule,
  MenuItem,
  Order,
  OrderItem,
  Promotion,
  PurchaseOrderLine,
  SalesChannel,
  SelectedTopping,
  StoreProfile,
  ToppingOption,
} from '../types/pos';

export function formatVnd(amount: number): string {
  const safe = Math.round(Number.isFinite(amount) ? amount : 0);
  return `${safe.toLocaleString('vi-VN')}đ`;
}

export function formatCompactVnd(amount: number): string {
  const safe = Math.round(Number.isFinite(amount) ? amount : 0);
  if (Math.abs(safe) >= 1_000_000) {
    const m = safe / 1_000_000;
    return `${m.toFixed(m % 1 === 0 ? 0 : 1)}tr`;
  }
  if (Math.abs(safe) >= 1_000) {
    return `${Math.round(safe / 1_000)}k`;
  }
  return `${safe}đ`;
}

export function formatTimeShort(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatElapsedMinutes(startTs: number | null, nowTs: number = Date.now()): string {
  if (!startTs) return '0 phút';
  const diffMin = Math.max(0, Math.floor((nowTs - startTs) / 60000));
  if (diffMin < 60) return `${diffMin} phút`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return `${h}g ${m}p`;
}

export function formatCountdown(remainingMs: number): string {
  const clamped = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) {
    return `${days} ngày ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

export function isItemCancelled(item: Pick<OrderItem, 'status' | 'kdsStatus'>): boolean {
  return item.status === 'cancelled' || item.kdsStatus === 'cancelled';
}

export function getSalesChannelLabel(channel?: SalesChannel | null): string {
  const found = SALES_CHANNELS.find((c) => c.id === channel);
  return found ? found.label : 'Tại bàn';
}

export function resolveChannelCommissions(config?: Partial<ChannelCommissionConfig>): ChannelCommissionConfig {
  return {
    dine_in: config?.dine_in ?? DEFAULT_CHANNEL_COMMISSIONS.dine_in,
    takeaway: config?.takeaway ?? DEFAULT_CHANNEL_COMMISSIONS.takeaway,
    grabfood: config?.grabfood ?? DEFAULT_CHANNEL_COMMISSIONS.grabfood,
    shopeefood: config?.shopeefood ?? DEFAULT_CHANNEL_COMMISSIONS.shopeefood,
    befood: config?.befood ?? DEFAULT_CHANNEL_COMMISSIONS.befood,
  };
}

export function resolveLoyaltyConfig(config?: Partial<LoyaltyConfig>): LoyaltyConfig {
  const rawRewards = config?.rewards;
  const normalizedRewards: LoyaltyRewardRule[] =
    rawRewards === undefined
      ? DEFAULT_LOYALTY_REWARDS.map((r) => ({ ...r }))
      : rawRewards
          .filter((r) => Boolean(r && r.id && r.name))
          .map((r) => ({
            id: String(r.id),
            name: String(r.name).trim(),
            pointsRequired: Math.max(1, Math.round(Number(r.pointsRequired) || 1)),
            rewardType: r.rewardType || 'discount_amount',
            ...(r.discountValue !== undefined ? { discountValue: Math.max(0, Math.round(Number(r.discountValue) || 0)) } : {}),
            ...(r.maxDiscountVnd !== undefined ? { maxDiscountVnd: Math.max(0, Math.round(Number(r.maxDiscountVnd) || 0)) } : {}),
            ...(r.description ? { description: String(r.description).trim() } : {}),
            active: r.active !== false,
          }));

  return {
    enabled: config?.enabled ?? DEFAULT_LOYALTY_CONFIG.enabled,
    vndPerPoint: Math.max(1000, Math.round(config?.vndPerPoint ?? DEFAULT_LOYALTY_CONFIG.vndPerPoint)),
    pointRedeemValue: Math.max(100, Math.round(config?.pointRedeemValue ?? DEFAULT_LOYALTY_CONFIG.pointRedeemValue)),
    rewards: normalizedRewards,
  };
}

export function resolveStoreToppings(raw?: ToppingOption[] | null): ToppingOption[] {
  if (raw === undefined || raw === null) {
    return DEFAULT_STORE_TOPPINGS.map((t) => ({ ...t, recipe: [...t.recipe] }));
  }
  return raw
    .filter((t) => Boolean(t && t.id && t.name))
    .map((t) => ({
      id: String(t.id),
      name: String(t.name).trim(),
      price: Math.max(0, Math.round(Number(t.price) || 0)),
      available: t.available !== false,
      recipe: Array.isArray(t.recipe)
        ? t.recipe
            .filter((line) => line && line.ingredientId && Number(line.quantity) > 0)
            .map((line) => ({
              ingredientId: String(line.ingredientId),
              quantity: Number(line.quantity),
            }))
        : [],
      ...(t.note ? { note: String(t.note).trim() } : {}),
    }));
}

/**
 * Resolves the base menu price for a given sales channel.
 * Delivery apps (GrabFood / ShopeeFood / BeFood) can override the base shop price
 * to absorb partner commissions; falls back cleanly to item.price if not configured.
 */
export function resolveMenuItemPriceForChannel(
  item: Pick<MenuItem, 'price' | 'channelPrices'>,
  channel?: SalesChannel | null
): number {
  if (channel && item.channelPrices) {
    const custom = item.channelPrices[channel];
    if (typeof custom === 'number' && Number.isFinite(custom) && custom > 0) {
      return Math.round(custom);
    }
  }
  return Math.max(0, Math.round(Number.isFinite(item.price) ? item.price : 0));
}

/**
 * Suggests a break-even partner app price (rounded up to nearest 1,000 VND)
 * so net proceeds after commissionPercent are >= basePrice.
 */
export function suggestPartnerChannelPrice(basePrice: number, commissionPercent: number): number {
  const safeBase = Math.max(0, Number.isFinite(basePrice) ? basePrice : 0);
  if (safeBase === 0) return 0;
  const safePct = Math.max(0, Math.min(60, Number.isFinite(commissionPercent) ? commissionPercent : 0));
  if (safePct === 0) return Math.round(safeBase);
  const raw = safeBase / (1 - safePct / 100);
  return Math.ceil(raw / 1000) * 1000;
}

export interface ChannelMarginPreview {
  channelPrice: number;
  platformFeeAmount: number;
  netProceeds: number;
  grossProfit: number;
  diffVsStorePrice: number;
}

export function computeChannelMarginPreview(
  channelPrice: number,
  commissionPercent: number,
  storeBasePrice: number,
  cogs = 0
): ChannelMarginPreview {
  const safePrice = Math.max(0, Math.round(Number.isFinite(channelPrice) ? channelPrice : 0));
  const fee = computePlatformFee(safePrice, commissionPercent);
  const netProceeds = Math.max(0, safePrice - fee);
  const grossProfit = netProceeds - Math.max(0, Math.round(cogs));
  return {
    channelPrice: safePrice,
    platformFeeAmount: fee,
    netProceeds,
    grossProfit,
    diffVsStorePrice: netProceeds - Math.max(0, Math.round(storeBasePrice)),
  };
}

export function computeItemUnitPrice(
  basePrice: number,
  size: 'S' | 'M' | 'L',
  isDrink: boolean,
  toppings: SelectedTopping[]
): number {
  const sizeExtra = isDrink ? SIZE_SURCHARGES[size] : 0;
  const toppingsTotal = toppings.reduce((sum, t) => sum + t.price, 0);
  return Math.max(0, Math.round(basePrice + sizeExtra + toppingsTotal));
}

export interface OrderTotalsInput {
  items: Pick<OrderItem, 'unitPrice' | 'unitCogs' | 'quantity' | 'status' | 'kdsStatus'>[];
  discountType: 'percent' | 'amount';
  discountValue: number;
  vatPercent: number;
  pointsDiscount?: number;
  platformFeePercent?: number;
}

export interface OrderTotalsResult {
  subtotal: number;
  discountAmount: number;
  pointsDiscount: number;
  vatAmount: number;
  totalAmount: number;
  platformFeeAmount: number;
  netRevenueAfterPlatformFee: number;
  totalCogs: number;
  activeItemCount: number;
}

export function computeOrderTotals(input: OrderTotalsInput): OrderTotalsResult {
  const activeItems = input.items.filter((it) => !isItemCancelled(it));
  const subtotal = activeItems.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0);
  const totalCogs = activeItems.reduce((sum, it) => sum + it.unitCogs * it.quantity, 0);
  const activeItemCount = activeItems.reduce((sum, it) => sum + it.quantity, 0);

  const safeDiscountVal = Math.max(0, Number.isFinite(input.discountValue) ? input.discountValue : 0);
  let discountAmount = 0;
  if (input.discountType === 'percent') {
    const pct = Math.min(100, safeDiscountVal);
    discountAmount = Math.round((subtotal * pct) / 100);
  } else {
    discountAmount = Math.min(subtotal, Math.round(safeDiscountVal));
  }

  const afterPromo = Math.max(0, subtotal - discountAmount);
  const pointsDiscount = Math.min(
    afterPromo,
    Math.max(0, Math.round(Number.isFinite(input.pointsDiscount || 0) ? input.pointsDiscount || 0 : 0))
  );
  const afterAllDiscount = Math.max(0, afterPromo - pointsDiscount);

  const safeVat = Math.max(0, Math.min(30, Number.isFinite(input.vatPercent) ? input.vatPercent : 0));
  const vatAmount = Math.round((afterAllDiscount * safeVat) / 100);
  const totalAmount = afterAllDiscount + vatAmount;

  const safePlatformPct = Math.max(
    0,
    Math.min(60, Number.isFinite(input.platformFeePercent || 0) ? input.platformFeePercent || 0 : 0)
  );
  const platformFeeAmount = Math.round((totalAmount * safePlatformPct) / 100);
  const netRevenueAfterPlatformFee = Math.max(0, totalAmount - platformFeeAmount);

  return {
    subtotal,
    discountAmount,
    pointsDiscount,
    vatAmount,
    totalAmount,
    platformFeeAmount,
    netRevenueAfterPlatformFee,
    totalCogs: Math.round(totalCogs),
    activeItemCount,
  };
}

export function computePlatformFee(totalAmount: number, feePercent: number): number {
  const safeTotal = Math.max(0, Math.round(Number.isFinite(totalAmount) ? totalAmount : 0));
  const safePct = Math.max(0, Math.min(60, Number.isFinite(feePercent) ? feePercent : 0));
  return Math.round((safeTotal * safePct) / 100);
}

export function computeLoyaltyPointsEarned(totalAmount: number, config?: Partial<LoyaltyConfig>): number {
  const cfg = resolveLoyaltyConfig(config);
  if (!cfg.enabled || totalAmount <= 0) return 0;
  return Math.floor(totalAmount / cfg.vndPerPoint);
}

export function computeMaxRedeemablePoints(
  availablePoints: number,
  payableBeforePoints: number,
  config?: Partial<LoyaltyConfig>
): { maxPoints: number; maxDiscountVnd: number } {
  const cfg = resolveLoyaltyConfig(config);
  if (!cfg.enabled || availablePoints <= 0 || payableBeforePoints <= 0) {
    return { maxPoints: 0, maxDiscountVnd: 0 };
  }
  const byBill = Math.floor(payableBeforePoints / cfg.pointRedeemValue);
  const maxPoints = Math.max(0, Math.min(Math.floor(availablePoints), byBill));
  return {
    maxPoints,
    maxDiscountVnd: maxPoints * cfg.pointRedeemValue,
  };
}

export interface LoyaltyRewardEvalResult {
  eligible: boolean;
  discountAmount: number;
  pointsCost: number;
  reason?: string;
}

export function evaluateLoyaltyReward(
  rule: LoyaltyRewardRule,
  availablePoints: number,
  activeOrderItems: Pick<OrderItem, 'size' | 'unitPrice' | 'quantity' | 'toppings' | 'status' | 'kdsStatus'>[],
  payableBeforePoints: number
): LoyaltyRewardEvalResult {
  const cost = Math.max(1, Math.round(rule.pointsRequired || 1));
  if (!rule.active) {
    return { eligible: false, discountAmount: 0, pointsCost: cost, reason: 'Ưu đãi đang tạm tắt' };
  }
  const safePts = Math.floor(Math.max(0, Number.isFinite(availablePoints) ? availablePoints : 0));
  if (safePts < cost) {
    return {
      eligible: false,
      discountAmount: 0,
      pointsCost: cost,
      reason: `Cần thêm ${cost - safePts} điểm`,
    };
  }
  const safePayable = Math.max(0, Math.round(Number.isFinite(payableBeforePoints) ? payableBeforePoints : 0));
  if (safePayable <= 0) {
    return { eligible: false, discountAmount: 0, pointsCost: cost, reason: 'Đơn hàng đã về 0đ' };
  }

  const activeItems = activeOrderItems.filter((it) => !isItemCancelled(it) && it.quantity > 0);
  if (activeItems.length === 0) {
    return { eligible: false, discountAmount: 0, pointsCost: cost, reason: 'Chưa có món trong đơn' };
  }

  let rawDiscount = 0;
  if (rule.rewardType === 'free_upsize') {
    const cap = rule.maxDiscountVnd && rule.maxDiscountVnd > 0 ? Math.round(rule.maxDiscountVnd) : 10000;
    let bestUpsize = 0;
    for (const it of activeItems) {
      const surcharge = SIZE_SURCHARGES[it.size] || 0;
      if (surcharge > bestUpsize) bestUpsize = surcharge;
    }
    if (bestUpsize <= 0) {
      return {
        eligible: false,
        discountAmount: 0,
        pointsCost: cost,
        reason: 'Đơn chưa có ly Size M/L để Free Up Size',
      };
    }
    rawDiscount = Math.min(bestUpsize, cap);
  } else if (rule.rewardType === 'free_topping') {
    const cap = rule.maxDiscountVnd && rule.maxDiscountVnd > 0 ? Math.round(rule.maxDiscountVnd) : 15000;
    let bestTopping = 0;
    for (const it of activeItems) {
      for (const top of it.toppings || []) {
        if ((top.price || 0) > bestTopping) bestTopping = top.price || 0;
      }
    }
    if (bestTopping <= 0) {
      return {
        eligible: false,
        discountAmount: 0,
        pointsCost: cost,
        reason: 'Đơn chưa có Topping để miễn phí',
      };
    }
    rawDiscount = Math.min(bestTopping, cap);
  } else if (rule.rewardType === 'discount_amount') {
    rawDiscount = Math.max(0, Math.round(rule.discountValue || 0));
  } else if (rule.rewardType === 'discount_percent') {
    const pct = Math.min(100, Math.max(0, rule.discountValue || 0));
    rawDiscount = Math.round((safePayable * pct) / 100);
    if (rule.maxDiscountVnd && rule.maxDiscountVnd > 0) {
      rawDiscount = Math.min(rawDiscount, Math.round(rule.maxDiscountVnd));
    }
  } else if (rule.rewardType === 'free_item') {
    const cap =
      rule.maxDiscountVnd && rule.maxDiscountVnd > 0
        ? Math.round(rule.maxDiscountVnd)
        : rule.discountValue && rule.discountValue > 0
        ? Math.round(rule.discountValue)
        : 35000;
    let highestUnit = 0;
    for (const it of activeItems) {
      if (it.unitPrice > highestUnit) highestUnit = it.unitPrice;
    }
    rawDiscount = Math.min(highestUnit, cap);
  }

  const finalDiscount = Math.min(safePayable, Math.max(0, Math.round(rawDiscount)));
  if (finalDiscount <= 0) {
    return { eligible: false, discountAmount: 0, pointsCost: cost, reason: 'Giá trị ưu đãi bằng 0đ' };
  }

  return {
    eligible: true,
    discountAmount: finalDiscount,
    pointsCost: cost,
  };
}

export function isPromotionInHappyHour(promo: Pick<Promotion, 'happyHourStart' | 'happyHourEnd'>, nowTs: number = Date.now()): boolean {
  if (!promo.happyHourStart || !promo.happyHourEnd) return true;
  const parseMinutes = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map((n) => Number(n));
    if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
    return h * 60 + m;
  };
  const startMin = parseMinutes(promo.happyHourStart);
  const endMin = parseMinutes(promo.happyHourEnd);
  if (startMin < 0 || endMin < 0) return true;
  const d = new Date(nowTs);
  const currMin = d.getHours() * 60 + d.getMinutes();
  if (startMin <= endMin) {
    return currMin >= startMin && currMin <= endMin;
  }
  return currMin >= startMin || currMin <= endMin;
}

export function resolveDeliverySettings(cfg?: Partial<DeliverySettings>): DeliverySettings {
  return {
    onlineOpen: cfg?.onlineOpen ?? true,
    pausedMessage:
      typeof cfg?.pausedMessage === 'string' && cfg.pausedMessage.trim()
        ? cfg.pausedMessage.trim()
        : 'Quán đang quá tải, vui lòng quay lại sau 30 phút.',
    estimatedTimeText:
      typeof cfg?.estimatedTimeText === 'string' && cfg.estimatedTimeText.trim()
        ? cfg.estimatedTimeText.trim()
        : '15 - 25 phút',
    defaultShippingFee: Math.max(0, Math.round(Number(cfg?.defaultShippingFee ?? 15000) || 0)),
    freeshipThreshold: Math.max(0, Math.round(Number(cfg?.freeshipThreshold ?? 150000) || 0)),
    minOrderAmount: Math.max(0, Math.round(Number(cfg?.minOrderAmount ?? 30000) || 0)),
  };
}

export function evaluatePromotionDiscount(
  promo: Pick<Promotion, 'active' | 'discountType' | 'discountValue' | 'minOrderAmount' | 'happyHourStart' | 'happyHourEnd' | 'expiresAt'>,
  subtotal: number,
  nowTs: number = Date.now(),
  shippingFee: number = 0
): { eligible: boolean; discountAmount: number; shippingDiscount: number; reason?: string } {
  if (!promo.active) {
    return { eligible: false, discountAmount: 0, shippingDiscount: 0, reason: 'Khuyến mãi đang tắt' };
  }
  if (typeof promo.expiresAt === 'number' && promo.expiresAt > 0 && nowTs > promo.expiresAt) {
    return { eligible: false, discountAmount: 0, shippingDiscount: 0, reason: 'Mã đã hết hạn' };
  }
  if (subtotal < (promo.minOrderAmount || 0)) {
    return {
      eligible: false,
      discountAmount: 0,
      shippingDiscount: 0,
      reason: `Đơn tối thiểu ${formatVnd(promo.minOrderAmount)}`,
    };
  }
  if (!isPromotionInHappyHour(promo, nowTs)) {
    return {
      eligible: false,
      discountAmount: 0,
      shippingDiscount: 0,
      reason: `Chỉ áp dụng ${promo.happyHourStart} - ${promo.happyHourEnd}`,
    };
  }
  if (promo.discountType === 'freeship') {
    const cap = promo.discountValue > 0 ? Math.round(promo.discountValue) : Math.max(0, Math.round(shippingFee));
    const shippingDiscount = Math.min(Math.max(0, Math.round(shippingFee)), cap);
    return { eligible: true, discountAmount: 0, shippingDiscount };
  }
  const discountAmount =
    promo.discountType === 'percent'
      ? Math.round((subtotal * Math.min(100, Math.max(0, promo.discountValue))) / 100)
      : Math.min(subtotal, Math.max(0, Math.round(promo.discountValue)));
  return { eligible: true, discountAmount, shippingDiscount: 0 };
}

export function computeIngredientUnitCost(ingredient: Pick<Ingredient, 'lastImportPrice' | 'conversionRate'>): number {
  if (!ingredient.conversionRate || ingredient.conversionRate <= 0) return 0;
  return ingredient.lastImportPrice / ingredient.conversionRate;
}

export interface RecipeCogsResult {
  cogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  costRatioPercent: number;
  isHighCost: boolean; // cảnh báo nếu tỷ lệ Cost > 40%
}

export function computeRecipeCogs(
  menuItem: Pick<MenuItem, 'price' | 'recipe' | 'isCombo' | 'comboItems'>,
  ingredients: Ingredient[],
  allMenuItems?: Pick<MenuItem, 'id' | 'recipe'>[]
): RecipeCogsResult {
  const map = new Map(ingredients.map((i) => [i.id, i]));
  const sumRecipe = (recipe: MenuItem['recipe']) =>
    recipe.reduce((sum, line) => {
      const ing = map.get(line.ingredientId);
      if (!ing) return sum;
      return sum + computeIngredientUnitCost(ing) * line.quantity;
    }, 0);

  let rawCogs = sumRecipe(menuItem.recipe || []);
  if (menuItem.isCombo && menuItem.comboItems && menuItem.comboItems.length > 0 && allMenuItems) {
    const menuMap = new Map(allMenuItems.map((m) => [m.id, m]));
    let comboCogs = 0;
    for (const comp of menuItem.comboItems) {
      const target = menuMap.get(comp.menuItemId);
      if (target) {
        comboCogs += sumRecipe(target.recipe || []) * comp.quantity;
      }
    }
    if (comboCogs > 0) rawCogs = comboCogs;
  }

  const cogs = Math.round(rawCogs);
  const grossProfit = Math.round(menuItem.price - cogs);
  const costRatioPercent = menuItem.price > 0 ? Math.round((cogs / menuItem.price) * 1000) / 10 : 0;
  const grossMarginPercent = menuItem.price > 0 ? Math.round((grossProfit / menuItem.price) * 1000) / 10 : 0;

  return {
    cogs,
    grossProfit,
    grossMarginPercent,
    costRatioPercent,
    isHighCost: costRatioPercent > 40,
  };
}

export function computeToppingCogs(
  topping: Pick<ToppingOption, 'price' | 'recipe'>,
  ingredients: Ingredient[]
): RecipeCogsResult {
  return computeRecipeCogs({ price: topping.price, recipe: topping.recipe || [] }, ingredients);
}

export function computeStockDeductions(
  orderItems: Array<
    Pick<OrderItem, 'menuItemId' | 'quantity' | 'status' | 'kdsStatus'> & { toppings?: SelectedTopping[] }
  >,
  menuItems: Pick<MenuItem, 'id' | 'recipe' | 'isCombo' | 'comboItems'>[],
  storeToppings?: Pick<ToppingOption, 'id' | 'recipe'>[]
): Record<string, number> {
  const menuMap = new Map(menuItems.map((m) => [m.id, m]));
  const toppingMap = new Map((storeToppings || []).map((t) => [t.id, t]));
  const deductions: Record<string, number> = {};

  for (const item of orderItems) {
    if (isItemCancelled(item)) continue;
    const menu = menuMap.get(item.menuItemId);

    if (menu) {
      if (menu.isCombo && menu.comboItems && menu.comboItems.length > 0) {
        for (const comp of menu.comboItems) {
          const compMenu = menuMap.get(comp.menuItemId);
          if (!compMenu) continue;
          for (const line of compMenu.recipe || []) {
            deductions[line.ingredientId] =
              (deductions[line.ingredientId] || 0) + line.quantity * comp.quantity * item.quantity;
          }
        }
      } else {
        for (const line of menu.recipe || []) {
          deductions[line.ingredientId] = (deductions[line.ingredientId] || 0) + line.quantity * item.quantity;
        }
      }
    }

    // Deduct raw ingredients used by any selected toppings on this item
    if (Array.isArray(item.toppings) && item.toppings.length > 0 && toppingMap.size > 0) {
      for (const selected of item.toppings) {
        const toppingDef = toppingMap.get(selected.id);
        if (!toppingDef) continue;
        for (const line of toppingDef.recipe || []) {
          deductions[line.ingredientId] =
            (deductions[line.ingredientId] || 0) + line.quantity * item.quantity;
        }
      }
    }
  }
  return deductions;
}

export interface InventoryValuationResult {
  totalStockValue: number;
  lowStockCount: number;
  outOfStockCount: number;
}

export function computeInventoryValuation(ingredients: Ingredient[]): InventoryValuationResult {
  let totalStockValue = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  for (const ing of ingredients) {
    const unitCost = computeIngredientUnitCost(ing);
    totalStockValue += Math.max(0, ing.currentStock) * unitCost;
    if (ing.currentStock <= 0) {
      outOfStockCount++;
      lowStockCount++;
    } else if (ing.currentStock <= ing.minThreshold) {
      lowStockCount++;
    }
  }

  return {
    totalStockValue: Math.round(totalStockValue),
    lowStockCount,
    outOfStockCount,
  };
}

export function computePurchaseOrderTotals(
  lines: Pick<PurchaseOrderLine, 'quantityPurchaseUnit' | 'unitPrice'>[],
  discountAmount: number,
  shippingFee: number
): { subtotal: number; totalAmount: number } {
  const subtotal = Math.round(
    lines.reduce((s, l) => s + Math.max(0, l.quantityPurchaseUnit) * Math.max(0, l.unitPrice), 0)
  );
  const safeDiscount = Math.min(subtotal, Math.max(0, Math.round(discountAmount || 0)));
  const safeShip = Math.max(0, Math.round(shippingFee || 0));
  return {
    subtotal,
    totalAmount: Math.max(0, subtotal - safeDiscount + safeShip),
  };
}

export interface RevenueSeriesBucket {
  key: string;
  label: string;
  revenue: number;
  platformFee: number;
  cogs: number;
  grossProfit: number;
  orderCount: number;
}

export function computePeriodRevenueSeries(
  paidOrders: Pick<Order, 'totalAmount' | 'totalCogs' | 'platformFeeAmount' | 'paidAt' | 'createdAt'>[],
  startTs: number,
  endTs: number,
  granularity: 'hour' | 'day'
): RevenueSeriesBucket[] {
  const buckets: RevenueSeriesBucket[] = [];
  const map = new Map<string, RevenueSeriesBucket>();

  if (granularity === 'hour') {
    for (let h = 6; h <= 23; h++) {
      const key = String(h).padStart(2, '0');
      const b: RevenueSeriesBucket = {
        key,
        label: `${h}h`,
        revenue: 0,
        platformFee: 0,
        cogs: 0,
        grossProfit: 0,
        orderCount: 0,
      };
      buckets.push(b);
      map.set(key, b);
    }
    for (const o of paidOrders) {
      const ts = o.paidAt || o.createdAt;
      if (ts < startTs || ts > endTs) continue;
      const h = new Date(ts).getHours();
      const clampedH = Math.max(6, Math.min(23, h));
      const key = String(clampedH).padStart(2, '0');
      const b = map.get(key);
      if (b) {
        const fee = o.platformFeeAmount || 0;
        b.revenue += o.totalAmount;
        b.platformFee += fee;
        b.cogs += o.totalCogs;
        b.grossProfit += o.totalAmount - fee - o.totalCogs;
        b.orderCount += 1;
      }
    }
    return buckets;
  }

  const startDay = new Date(startTs);
  startDay.setHours(0, 0, 0, 0);
  const endDay = new Date(endTs);
  endDay.setHours(0, 0, 0, 0);

  const dayMs = 24 * 60 * 60 * 1000;
  const totalDays = Math.min(45, Math.max(1, Math.round((endDay.getTime() - startDay.getTime()) / dayMs) + 1));

  for (let i = 0; i < totalDays; i++) {
    const d = new Date(startDay.getTime() + i * dayMs);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    const b: RevenueSeriesBucket = {
      key,
      label,
      revenue: 0,
      platformFee: 0,
      cogs: 0,
      grossProfit: 0,
      orderCount: 0,
    };
    buckets.push(b);
    map.set(key, b);
  }

  for (const o of paidOrders) {
    const ts = o.paidAt || o.createdAt;
    if (ts < startTs || ts > endTs) continue;
    const d = new Date(ts);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const b = map.get(key);
    if (b) {
      const fee = o.platformFeeAmount || 0;
      b.revenue += o.totalAmount;
      b.platformFee += fee;
      b.cogs += o.totalCogs;
      b.grossProfit += o.totalAmount - fee - o.totalCogs;
      b.orderCount += 1;
    }
  }

  return buckets;
}

export interface PeakHourBucket {
  id: 'morning' | 'noon' | 'afternoon' | 'evening';
  label: string;
  rangeLabel: string;
  orderCount: number;
  revenue: number;
  sharePercent: number;
}

export function computePeakHourBuckets(
  orders: Pick<Order, 'createdAt' | 'paidAt' | 'totalAmount'>[]
): PeakHourBucket[] {
  const buckets: PeakHourBucket[] = [
    { id: 'morning', label: 'Sáng', rangeLabel: '06:00 - 11:00', orderCount: 0, revenue: 0, sharePercent: 0 },
    { id: 'noon', label: 'Trưa', rangeLabel: '11:00 - 14:00', orderCount: 0, revenue: 0, sharePercent: 0 },
    { id: 'afternoon', label: 'Chiều', rangeLabel: '14:00 - 18:00', orderCount: 0, revenue: 0, sharePercent: 0 },
    { id: 'evening', label: 'Tối', rangeLabel: '18:00 - 24:00', orderCount: 0, revenue: 0, sharePercent: 0 },
  ];

  for (const o of orders) {
    const h = new Date(o.createdAt || o.paidAt || 0).getHours();
    let idx = 3;
    if (h >= 5 && h < 11) idx = 0;
    else if (h >= 11 && h < 14) idx = 1;
    else if (h >= 14 && h < 18) idx = 2;
    else idx = 3;
    buckets[idx].orderCount += 1;
    buckets[idx].revenue += o.totalAmount || 0;
  }

  const totalOrders = orders.length;
  for (const b of buckets) {
    b.sharePercent = totalOrders > 0 ? Math.round((b.orderCount / totalOrders) * 1000) / 10 : 0;
  }
  return buckets;
}

export interface ChannelReportEntry {
  channel: SalesChannel;
  label: string;
  orderCount: number;
  grossRevenue: number;
  platformFee: number;
  cogs: number;
  netProfit: number;
}

export function computeChannelBreakdown(
  paidOrders: Pick<Order, 'channel' | 'totalAmount' | 'platformFeeAmount' | 'totalCogs'>[]
): ChannelReportEntry[] {
  const map = new Map<SalesChannel, ChannelReportEntry>();
  for (const ch of SALES_CHANNELS) {
    map.set(ch.id, {
      channel: ch.id,
      label: ch.label,
      orderCount: 0,
      grossRevenue: 0,
      platformFee: 0,
      cogs: 0,
      netProfit: 0,
    });
  }
  for (const o of paidOrders) {
    const chId: SalesChannel = o.channel || 'dine_in';
    const entry = map.get(chId) || map.get('dine_in')!;
    const fee = o.platformFeeAmount || 0;
    entry.orderCount += 1;
    entry.grossRevenue += o.totalAmount;
    entry.platformFee += fee;
    entry.cogs += o.totalCogs;
    entry.netProfit += o.totalAmount - fee - o.totalCogs;
  }
  return Array.from(map.values()).filter((e) => e.orderCount > 0);
}

export interface CategoryBreakdownItem {
  category: string;
  quantity: number;
  revenue: number;
  sharePercent: number;
}

export function computeCategoryBreakdown(
  paidOrders: Pick<Order, 'id'>[],
  orderItems: Pick<OrderItem, 'orderId' | 'menuItemId' | 'quantity' | 'unitPrice' | 'status' | 'kdsStatus'>[],
  menuItems: Pick<MenuItem, 'id' | 'category'>[]
): CategoryBreakdownItem[] {
  const paidIds = new Set(paidOrders.map((o) => o.id));
  const menuCatMap = new Map(menuItems.map((m) => [m.id, m.category]));
  const agg = new Map<string, { quantity: number; revenue: number }>();

  let totalRev = 0;
  for (const it of orderItems) {
    if (isItemCancelled(it) || !paidIds.has(it.orderId)) continue;
    const cat = menuCatMap.get(it.menuItemId) || 'Khác';
    const lineRev = it.unitPrice * it.quantity;
    const curr = agg.get(cat) || { quantity: 0, revenue: 0 };
    curr.quantity += it.quantity;
    curr.revenue += lineRev;
    agg.set(cat, curr);
    totalRev += lineRev;
  }

  return Array.from(agg.entries())
    .map(([category, v]) => ({
      category,
      quantity: v.quantity,
      revenue: v.revenue,
      sharePercent: totalRev > 0 ? Math.round((v.revenue / totalRev) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);
}

export interface StaffSalesEntry {
  staffName: string;
  orderCount: number;
  totalRevenue: number;
}

export function computeStaffSalesLeaderboard(
  paidOrders: Pick<Order, 'paidByName' | 'createdByName' | 'totalAmount'>[]
): StaffSalesEntry[] {
  const map = new Map<string, StaffSalesEntry>();
  for (const o of paidOrders) {
    const name = o.createdByName || o.paidByName || 'Chưa rõ';
    const curr = map.get(name) || { staffName: name, orderCount: 0, totalRevenue: 0 };
    curr.orderCount += 1;
    curr.totalRevenue += o.totalAmount;
    map.set(name, curr);
  }
  return Array.from(map.values()).sort((a, b) => b.totalRevenue - a.totalRevenue);
}

export function buildCsvContent(headers: string[], rows: (string | number)[][]): string {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const safeContent = csvContent.startsWith('\uFEFF') ? csvContent : `\uFEFF${csvContent}`;
  const blob = new Blob([safeContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ShiftSummaryResult {
  totalCashIn: number;
  totalCashOut: number;
  expectedCash: number;
  variance: number;
  varianceStatus: 'matched' | 'surplus' | 'shortage';
}

export function computeShiftSummary(
  shift: Pick<CashShift, 'openingCash' | 'cashSales' | 'vouchers'>,
  actualCashInput?: number
): ShiftSummaryResult {
  const totalCashIn = shift.vouchers
    .filter((v) => v.type === 'in')
    .reduce((sum, v) => sum + v.amount, 0);
  const totalCashOut = shift.vouchers
    .filter((v) => v.type === 'out')
    .reduce((sum, v) => sum + v.amount, 0);

  const expectedCash = Math.round(shift.openingCash + shift.cashSales + totalCashIn - totalCashOut);
  const actual = actualCashInput === undefined ? expectedCash : Math.round(actualCashInput);
  const variance = actual - expectedCash;

  let varianceStatus: 'matched' | 'surplus' | 'shortage' = 'matched';
  if (variance > 0) varianceStatus = 'surplus';
  else if (variance < 0) varianceStatus = 'shortage';

  return {
    totalCashIn,
    totalCashOut,
    expectedCash,
    variance,
    varianceStatus,
  };
}

export function computeVietQrUrl(bank: BankConfig, amount: number, orderCode: string): string | null {
  if (!bank.bankBin || !bank.accountNo.trim()) return null;
  const safeAmount = Math.max(0, Math.round(amount));
  const cleanAccount = bank.accountNo.replace(/\s+/g, '');
  const info = encodeURIComponent(`DOPI ${orderCode}`);
  const accName = encodeURIComponent(bank.accountName.trim().toUpperCase());
  return `https://img.vietqr.io/image/${bank.bankBin}-${cleanAccount}-compact2.png?amount=${safeAmount}&addInfo=${info}&accountName=${accName}`;
}

export function generateLicenseKeyCode(planId: '1M' | '3M' | '6M' | '1Y'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const segment = (len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  };
  return `DOPI-${planId}-${segment(4)}-${segment(4)}`;
}

export function normalizeStoreCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function generateStoreCode(): string {
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `DOPI-${digits}`;
}

export interface StoreLicenseState {
  isActive: boolean;
  isTrial: boolean;
  expiresAt: number;
  remainingMs: number;
  label: string;
}

export function computeStoreLicenseState(
  store: Pick<StoreProfile, 'trialEndsAt' | 'licenseEndsAt' | 'planLabel'>,
  nowTs: number = Date.now()
): StoreLicenseState {
  const licenseEnd = store.licenseEndsAt ?? 0;
  const effectiveEnd = Math.max(store.trialEndsAt, licenseEnd);
  const isLicensed = licenseEnd > nowTs;
  const isActive = effectiveEnd > nowTs;
  const remainingMs = Math.max(0, effectiveEnd - nowTs);

  if (isLicensed) {
    return {
      isActive: true,
      isTrial: false,
      expiresAt: licenseEnd,
      remainingMs: licenseEnd - nowTs,
      label: store.planLabel || 'Master Business',
    };
  }

  return {
    isActive,
    isTrial: true,
    expiresAt: store.trialEndsAt,
    remainingMs,
    label: isActive ? 'Dùng thử 24h · Master Business' : 'Hết hạn dùng thử',
  };
}

export function extendLicenseExpiry(
  currentLicenseEndsAt: number | null,
  durationDays: number,
  nowTs: number = Date.now()
): number {
  const base = Math.max(nowTs, currentLicenseEndsAt ?? 0);
  return base + durationDays * 24 * 60 * 60 * 1000;
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[\s.\-()]/g, '').trim();
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Deterministic alphanumeric credential hash scoped by storeId + email + phone
 * so staff from different stores never collide even if they reuse credentials.
 */
export function hashStaffCredential(email: string, phone: string, storeId?: string): string {
  const prefix = storeId ? `${storeId.trim()}|` : '';
  const normalized = `${prefix}${normalizeEmail(email)}|${normalizePhone(phone)}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const part1 = (h1 >>> 0).toString(36).padStart(7, '0');
  const part2 = (h2 >>> 0).toString(36).padStart(7, '0');
  return `stf_${part1}_${part2}`;
}

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function generateOrderCode(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const suffix = Math.floor(100 + Math.random() * 900);
  return `DP${hh}${mm}${suffix}`;
}

export function generatePurchaseCode(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const suffix = Math.floor(100 + Math.random() * 900);
  return `PNK${mm}${dd}${suffix}`;
}

export function formatInvoiceAmount(amount: number): string {
  return Math.round(amount || 0).toLocaleString('en-US');
}

export function generateNextCode(
  prefix: string,
  existingCodes: Array<string | undefined | null>,
  padLen: number = 3
): string {
  const upperPrefix = prefix.toUpperCase();
  const escaped = upperPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`^${escaped}(\\d+)$`, 'i');
  let maxNum = 0;
  for (const code of existingCodes) {
    if (!code) continue;
    const m = code.trim().match(regex);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `${upperPrefix}${String(maxNum + 1).padStart(padLen, '0')}`;
}

const VN_DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const VN_SCALES = ['', 'nghìn', 'triệu', 'tỷ'];

function readThreeDigits(num: number, showZeroHundred: boolean): string {
  const hundreds = Math.floor(num / 100);
  const tens = Math.floor((num % 100) / 10);
  const ones = num % 10;
  const parts: string[] = [];

  if (hundreds > 0 || showZeroHundred) {
    parts.push(`${VN_DIGITS[hundreds]} trăm`);
  }

  if (tens > 1) {
    parts.push(`${VN_DIGITS[tens]} mươi`);
    if (ones === 1) parts.push('mốt');
    else if (ones === 5) parts.push('lăm');
    else if (ones > 0) parts.push(VN_DIGITS[ones]);
  } else if (tens === 1) {
    parts.push('mười');
    if (ones === 5) parts.push('lăm');
    else if (ones > 0) parts.push(VN_DIGITS[ones]);
  } else if (ones > 0) {
    if (hundreds > 0 || showZeroHundred) {
      parts.push('lẻ');
    }
    parts.push(VN_DIGITS[ones]);
  }

  return parts.join(' ');
}

/**
 * Converts a VND integer amount into properly spelled Vietnamese words
 * (e.g. 374000 -> "Ba trăm bảy mươi bốn nghìn đồng").
 */
export function numberToVietnameseWords(amount: number): string {
  const rounded = Math.round(Math.abs(amount || 0));
  if (rounded === 0) return 'Không đồng';

  const groups: number[] = [];
  let n = rounded;
  while (n > 0) {
    groups.push(n % 1000);
    n = Math.floor(n / 1000);
  }

  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    const isHighest = i === groups.length - 1;
    const text = readThreeDigits(g, !isHighest);
    const scale = VN_SCALES[i] || '';
    parts.push(scale ? `${text} ${scale}` : text);
  }

  const sentence = `${parts.join(' ').replace(/\s+/g, ' ').trim()} đồng`;
  const prefix = amount < 0 ? 'Âm ' : '';
  return prefix + sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

export interface ParsedCustomerMessage {
  phone: string;
  name: string;
  address: string;
  itemHint: string;
}

/**
 * Pure JS Regex parser for extracting Vietnamese customer contact & order info
 * from pasted Facebook / Zalo chat messages or comments.
 */
export function parseCustomerMessage(rawText: string): ParsedCustomerMessage {
  const text = rawText.replace(/\r/g, '\n').trim();
  if (!text) return { phone: '', name: '', address: '', itemHint: '' };

  // 1. Extract Vietnamese mobile/landline phone number
  const phoneRegex = /(?:\+?84|0)[\s.-]*(?:3|5|7|8|9|2)(?:[\s.-]*\d){8,9}/;
  const phoneMatch = text.match(phoneRegex);
  let phone = '';
  let phoneIndex = -1;
  let phoneRawLen = 0;

  if (phoneMatch && phoneMatch.index !== undefined) {
    phoneIndex = phoneMatch.index;
    phoneRawLen = phoneMatch[0].length;
    const digits = phoneMatch[0].replace(/\D/g, '');
    if (digits.startsWith('84') && digits.length >= 11) {
      phone = `0${digits.slice(2, 11)}`;
    } else {
      phone = digits.slice(0, 11);
    }
  }

  // 2. Extract item hint (usually after "lấy", "đặt", "order", "mua", "cho em/mình/chị/anh")
  let itemHint = '';
  let textWithoutItems = text;
  const itemTriggerRegex = /(?:^|[\s,.;\n-])(?:lấy|lay|đặt|dat|order|mua|ship giúp|gửi|cho em|cho mình|cho minh|cho chị|cho chi|cho anh)\s+(.+)$/i;
  const itemMatch = text.match(itemTriggerRegex);
  if (itemMatch && itemMatch[1]) {
    itemHint = itemMatch[1].trim();
    const triggerIdx = text.toLowerCase().lastIndexOf(itemMatch[1].toLowerCase());
    if (triggerIdx > 0) {
      // Also trim the trigger word before itemMatch[1]
      const cutPos = text.length - itemMatch[0].length;
      if (cutPos >= 0) {
        textWithoutItems = text.slice(0, cutPos).trim();
      }
    }
  }

  // 3. Extract customer name (usually before phone number or after Tên:/KH:)
  let name = '';
  const explicitNameMatch = text.match(/(?:tên|khách|kh|người nhận)\s*[:\-]\s*([^\n,;0-9]{2,40})/i);
  if (explicitNameMatch) {
    name = explicitNameMatch[1].trim();
  } else if (phoneIndex > 0) {
    const beforePhone = text.slice(0, phoneIndex).replace(/[\s,.\-:;]+$/g, '').trim();
    const linesBefore = beforePhone.split('\n').map((l) => l.trim()).filter(Boolean);
    const candidate = linesBefore[linesBefore.length - 1] || '';
    // Keep up to last 5 words if clean
    const cleaned = candidate.replace(/^(?:khách|kh|tên|sđt|sdt|đt)\s*[:\-]?\s*/i, '').trim();
    if (cleaned.length >= 2 && cleaned.length <= 45) {
      name = cleaned;
    }
  }

  // 4. Extract delivery address (usually after phone number or after giao / địa chỉ / đ/c / ship tới)
  let address = '';
  const explicitAddrMatch = textWithoutItems.match(
    /(?:địa chỉ|dia chi|đ\/c|d\/c|dc|giao tới|giao đến|giao|ship tới|ship đến|ship)\s*[:\-]?\s*([^\n]+(?:\n[^\n]+)?)/i
  );
  if (explicitAddrMatch && explicitAddrMatch[1]) {
    address = explicitAddrMatch[1].replace(phoneRegex, '').replace(/^[\s,.\-:;]+|[\s,.\-:;]+$/g, '').trim();
  } else if (phoneIndex >= 0) {
    const afterPhone = textWithoutItems
      .slice(phoneIndex + phoneRawLen)
      .replace(/^[\s,.\-:;]+/g, '')
      .replace(/^(?:giao|địa chỉ|dia chi|đ\/c|dc|ship|tới|ở)\s*[:\-]?\s*/i, '')
      .trim();
    if (afterPhone.length >= 4) {
      address = afterPhone;
    }
  }

  return {
    phone,
    name,
    address,
    itemHint,
  };
}

export interface DraftRecipeLine {
  ingredientId?: string;
  name: string;
  quantity: number;
  baseUnit: string;
  purchaseUnit: string;
  conversionRate: number;
  estimatedImportPrice: number;
}

export interface DraftRecipeCostSummary {
  cogs: number;
  costRatioPercent: number;
  grossProfit: number;
  grossMarginPercent: number;
  tier: 'good' | 'warn' | 'danger';
}

export function computeDraftRecipeCost(
  lines: DraftRecipeLine[],
  storeIngredients: Ingredient[],
  sellPrice: number
): DraftRecipeCostSummary {
  const ingMap = new Map(storeIngredients.map((i) => [i.id, i]));
  let totalCogs = 0;

  for (const line of lines) {
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) continue;
    const realIng = line.ingredientId ? ingMap.get(line.ingredientId) : undefined;
    if (realIng) {
      totalCogs += computeIngredientUnitCost(realIng) * line.quantity;
    } else {
      const unitCost =
        line.conversionRate > 0 ? line.estimatedImportPrice / line.conversionRate : 0;
      totalCogs += unitCost * line.quantity;
    }
  }

  const cogs = Math.round(totalCogs);
  const cleanSell = Math.max(0, Math.round(sellPrice || 0));
  const grossProfit = cleanSell - cogs;
  const costRatioPercent = cleanSell > 0 ? Math.round((cogs / cleanSell) * 1000) / 10 : 0;
  const grossMarginPercent = cleanSell > 0 ? Math.round((grossProfit / cleanSell) * 1000) / 10 : 0;
  const tier: 'good' | 'warn' | 'danger' =
    costRatioPercent > 45 ? 'danger' : costRatioPercent > 35 ? 'warn' : 'good';

  return {
    cogs,
    costRatioPercent,
    grossProfit,
    grossMarginPercent,
    tier,
  };
}

/** Compact single-line license countdown for mobile status strip (e.g. "Còn 365 ngày" or "Còn 23:59:12") */
export function formatCompactLicenseRemaining(remainingMs: number): string {
  const clamped = Math.max(0, Math.floor(remainingMs / 1000));
  if (clamped <= 0) return 'Hết hạn';
  const days = Math.floor(clamped / 86400);
  if (days >= 1) {
    return `Còn ${days} ngày`;
  }
  const hours = Math.floor((clamped % 86400) / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Còn ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

// Standard Code 39 character table (9 elements per char: alternating bar/space, 'w'=wide(3u), 'n'=narrow(1u))
const CODE39_PATTERNS: Record<string, string> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '.': 'wwnnnnwnn',
  ' ': 'nwwnnnwnn',
  '$': 'nwnwnwnnn',
  '/': 'nwnwnnnwn',
  '+': 'nwnnnwnwn',
  '%': 'nnnwnwnwn',
  '*': 'nwnnwnwnn',
};

export interface BarcodeBar {
  x: number;
  width: number;
}

export interface Code39Encoding {
  normalizedText: string;
  bars: BarcodeBar[];
  totalWidth: number;
}

/** Deterministic pure-TS Code 39 1D barcode encoder for SVG rendering (zero external dependencies) */
export function encodeCode39Bars(rawCode: string): Code39Encoding {
  const sanitized = (rawCode || 'DOPI0001')
    .toUpperCase()
    .replace(/[^0-9A-Z\-. $/+%]/g, '')
    .trim()
    .slice(0, 24);
  const normalizedText = sanitized.length > 0 ? sanitized : 'DOPI0001';
  const framed = `*${normalizedText}*`;

  const bars: BarcodeBar[] = [];
  let cursor = 0;

  for (let c = 0; c < framed.length; c++) {
    const pattern = CODE39_PATTERNS[framed[c]] || CODE39_PATTERNS['-'];
    for (let i = 0; i < pattern.length; i++) {
      const unitWidth = pattern[i] === 'w' ? 3 : 1;
      const isBar = i % 2 === 0;
      if (isBar) {
        bars.push({ x: cursor, width: unitWidth });
      }
      cursor += unitWidth;
    }
    // Inter-character narrow gap
    if (c < framed.length - 1) {
      cursor += 1;
    }
  }

  return {
    normalizedText,
    bars,
    totalWidth: Math.max(1, cursor),
  };
}

export interface LiveTablePreviewItem {
  id: string;
  name: string;
  quantity: number;
  lineTotal: number;
  variant?: string;
}

export interface TableLivePreviewSummary {
  visibleItems: LiveTablePreviewItem[];
  remainingLineCount: number;
  totalQty: number;
  subtotal: number;
}

/** Summarizes active (non-cancelled) order items for Visual Live Table Cards */
export function summarizeTableLiveItems(
  items: OrderItem[],
  maxVisible = 3
): TableLivePreviewSummary {
  const active = items.filter((it) => !isItemCancelled(it));
  let totalQty = 0;
  let subtotal = 0;

  const grouped: LiveTablePreviewItem[] = [];
  for (const it of active) {
    const qty = Math.max(0, it.quantity || 0);
    const lineTotal = Math.round(it.unitPrice || 0) * qty;
    totalQty += qty;
    subtotal += lineTotal;

    const variantParts: string[] = [];
    if (it.size && it.size !== 'M') variantParts.push(`Size ${it.size}`);
    if (it.toppings && it.toppings.length > 0) {
      variantParts.push(it.toppings.map((tp) => `+${tp.name}`).join(', '));
    }

    grouped.push({
      id: it.id,
      name: it.menuItemName,
      quantity: qty,
      lineTotal,
      variant: variantParts.length > 0 ? variantParts.join(' · ') : undefined,
    });
  }

  const limit = Math.max(1, maxVisible);
  return {
    visibleItems: grouped.slice(0, limit),
    remainingLineCount: Math.max(0, grouped.length - limit),
    totalQty,
    subtotal,
  };
}


