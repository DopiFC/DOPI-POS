import type {
  DiningTable,
  MenuItem,
  Promotion,
  PublicMenuSnapshot,
  PublicOrder,
  PublicOrderItemLine,
  StoreProfile,
} from '../types/pos';
import {
  normalizeStoreCode,
  resolveDeliverySettings,
  resolveStoreToppings,
} from './posMath';

const PUBLIC_MENU_CACHE_PREFIX = 'dopi_public_menu_cache_v1_';
const PUBLIC_MENU_TTL_MS = 2 * 60 * 1000; // Cache 2 phút theo kiến trúc chống lag

const CUSTOMER_PREFS_KEY = 'dopi_customer_prefs_v1';
const RECENT_ORDERS_PREFIX = 'dopi_customer_recent_orders_v1_';
const ACTIVE_ORDER_PREFIX = 'dopi_customer_active_order_v1_';
const ORDER_COOLDOWN_PREFIX = 'dopi_public_order_cooldown_v1_';

export const REMOTE_ORDER_COOLDOWN_SECONDS = 30;

export function buildPublicMenuSnapshotFromStore(params: {
  store: StoreProfile;
  menuItems: MenuItem[];
  promotions: Promotion[];
  tables: DiningTable[];
  nowTs?: number;
}): PublicMenuSnapshot {
  const { store, menuItems, promotions, tables } = params;
  const nowTs = params.nowTs ?? Date.now();
  const hasBank = Boolean(store.bank?.bankBin && store.bank?.accountNo?.trim());

  const sanitizedMenu = (menuItems || []).map((m) => ({
    id: m.id,
    ...(m.sku ? { sku: m.sku } : {}),
    name: m.name,
    category: m.category || 'Khác',
    ...(m.unit ? { unit: m.unit } : {}),
    price: m.price,
    ...(m.originalPrice !== undefined ? { originalPrice: m.originalPrice } : {}),
    description: m.description || '',
    available: m.available !== false,
    isDrink: Boolean(m.isDrink),
    accentColor: m.accentColor || '#0f172a',
    ...(m.imageUrl ? { imageUrl: m.imageUrl } : {}),
    ...(m.isCombo ? { isCombo: true } : {}),
    isPinned: Boolean(m.isPinned),
  }));

  const activeVouchers = (promotions || [])
    .filter((p) => {
      if (!p.active) return false;
      if (typeof p.expiresAt === 'number' && p.expiresAt > 0 && p.expiresAt < nowTs) {
        return false;
      }
      return true;
    })
    .map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      discountType: p.discountType,
      discountValue: p.discountValue,
      minOrderAmount: p.minOrderAmount || 0,
      ...(p.happyHourStart ? { happyHourStart: p.happyHourStart } : {}),
      ...(p.happyHourEnd ? { happyHourEnd: p.happyHourEnd } : {}),
      ...(p.expiresAt ? { expiresAt: p.expiresAt } : {}),
    }));

  const sanitizedTables = (tables || []).map((t) => ({
    id: t.id,
    name: t.name,
    ...(t.zone ? { zone: t.zone } : {}),
  }));

  return {
    storeId: store.id,
    storeCode: store.storeCode || '',
    ...(store.ownerUid ? { ownerUid: store.ownerUid } : {}),
    storeName: store.name,
    ...(store.address ? { storeAddress: store.address } : {}),
    ...(store.phone ? { storePhone: store.phone } : {}),
    ...(store.logoBase64 ? { logoBase64: store.logoBase64 } : {}),
    ...(hasBank ? { bank: store.bank } : {}),
    deliverySettings: resolveDeliverySettings(store.deliverySettings),
    toppings: resolveStoreToppings(store.toppings)
      .filter((t) => t.available !== false)
      .map((t) => ({ id: t.id, name: t.name, price: t.price, available: true })),
    menuItems: sanitizedMenu,
    vouchers: activeVouchers,
    tables: sanitizedTables,
    updatedAt: nowTs,
  };
}

function cacheKeysForIdentifier(storeIdentifier: string): string[] {
  const raw = storeIdentifier.trim();
  const norm = normalizeStoreCode(raw);
  const keys = new Set<string>();
  if (raw) keys.add(`${PUBLIC_MENU_CACHE_PREFIX}${raw}`);
  if (norm && norm !== raw) keys.add(`${PUBLIC_MENU_CACHE_PREFIX}${norm}`);
  return Array.from(keys);
}

export function getCachedPublicMenuSnapshot(
  storeIdentifier: string,
  nowTs = Date.now()
): PublicMenuSnapshot | null {
  if (typeof localStorage === 'undefined') return null;
  for (const key of cacheKeysForIdentifier(storeIdentifier)) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { cachedAt?: number; snapshot?: PublicMenuSnapshot };
      if (!parsed?.snapshot || !parsed.cachedAt) continue;
      if (nowTs - parsed.cachedAt <= PUBLIC_MENU_TTL_MS) {
        return parsed.snapshot;
      }
    } catch {
      // ignore corrupted cache
    }
  }
  return null;
}

export function setCachedPublicMenuSnapshot(
  snapshot: PublicMenuSnapshot,
  extraIdentifier?: string,
  nowTs = Date.now()
): void {
  if (typeof localStorage === 'undefined') return;
  const payload = JSON.stringify({ cachedAt: nowTs, snapshot });
  const keys = new Set<string>([
    ...cacheKeysForIdentifier(snapshot.storeId),
    ...(snapshot.storeCode ? cacheKeysForIdentifier(snapshot.storeCode) : []),
    ...(extraIdentifier ? cacheKeysForIdentifier(extraIdentifier) : []),
  ]);
  for (const key of keys) {
    try {
      localStorage.setItem(key, payload);
    } catch {
      // ignore quota error
    }
  }
}

export function invalidateCachedPublicMenuSnapshot(storeId: string, storeCode?: string): void {
  if (typeof localStorage === 'undefined') return;
  const keys = new Set<string>([
    ...cacheKeysForIdentifier(storeId),
    ...(storeCode ? cacheKeysForIdentifier(storeCode) : []),
  ]);
  for (const key of keys) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

export interface CustomerLocalPrefs {
  name: string;
  phone: string;
  address: string;
}

export function loadCustomerLocalPrefs(): CustomerLocalPrefs {
  try {
    const raw = localStorage.getItem(CUSTOMER_PREFS_KEY);
    if (!raw) return { name: '', phone: '', address: '' };
    const parsed = JSON.parse(raw) as Partial<CustomerLocalPrefs>;
    return {
      name: typeof parsed?.name === 'string' ? parsed.name : '',
      phone: typeof parsed?.phone === 'string' ? parsed.phone : '',
      address: typeof parsed?.address === 'string' ? parsed.address : '',
    };
  } catch {
    return { name: '', phone: '', address: '' };
  }
}

export function saveCustomerLocalPrefs(prefs: CustomerLocalPrefs): void {
  try {
    localStorage.setItem(CUSTOMER_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export interface RecentCustomerOrderRecord {
  orderId: string;
  storeId: string;
  storeCode?: string;
  fulfillment: PublicOrder['fulfillment'];
  totalAmount: number;
  createdAt: number;
  items: PublicOrderItemLine[];
}

export function loadRecentCustomerOrders(storeId: string): RecentCustomerOrderRecord[] {
  try {
    const raw = localStorage.getItem(`${RECENT_ORDERS_PREFIX}${storeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RecentCustomerOrderRecord[]).slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function saveRecentCustomerOrder(order: PublicOrder): void {
  if (order.fulfillment === 'table') return;
  try {
    const existing = loadRecentCustomerOrders(order.storeId).filter(
      (r) => r.orderId !== order.id
    );
    const next: RecentCustomerOrderRecord[] = [
      {
        orderId: order.id,
        storeId: order.storeId,
        storeCode: order.storeCode,
        fulfillment: order.fulfillment,
        totalAmount: order.totalAmount,
        createdAt: order.createdAt,
        items: order.items,
      },
      ...existing,
    ].slice(0, 5);
    localStorage.setItem(`${RECENT_ORDERS_PREFIX}${order.storeId}`, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export interface ActiveTrackedOrderRef {
  orderId: string;
  storeId: string;
  storeCode?: string;
  createdAt: number;
}

export function loadActiveTrackedOrder(storeIdentifier: string): ActiveTrackedOrderRef | null {
  const keys = cacheKeysForIdentifier(storeIdentifier).map((k) =>
    k.replace(PUBLIC_MENU_CACHE_PREFIX, ACTIVE_ORDER_PREFIX)
  );
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as ActiveTrackedOrderRef;
      if (parsed?.orderId && Date.now() - parsed.createdAt < 24 * 60 * 60 * 1000) {
        return parsed;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function saveActiveTrackedOrder(order: PublicOrder, storeIdentifier?: string): void {
  const ref: ActiveTrackedOrderRef = {
    orderId: order.id,
    storeId: order.storeId,
    storeCode: order.storeCode,
    createdAt: order.createdAt,
  };
  const keys = new Set<string>([
    `${ACTIVE_ORDER_PREFIX}${order.storeId}`,
    ...(order.storeCode ? [`${ACTIVE_ORDER_PREFIX}${normalizeStoreCode(order.storeCode)}`] : []),
    ...(storeIdentifier ? [`${ACTIVE_ORDER_PREFIX}${storeIdentifier.trim()}`, `${ACTIVE_ORDER_PREFIX}${normalizeStoreCode(storeIdentifier)}`] : []),
  ]);
  for (const key of keys) {
    try {
      localStorage.setItem(key, JSON.stringify(ref));
    } catch {
      // ignore
    }
  }
}

export function clearActiveTrackedOrder(storeId: string, storeCode?: string): void {
  const keys = new Set<string>([
    `${ACTIVE_ORDER_PREFIX}${storeId}`,
    ...(storeCode ? [`${ACTIVE_ORDER_PREFIX}${normalizeStoreCode(storeCode)}`] : []),
  ]);
  for (const key of keys) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

export function getPublicOrderCooldownRemaining(scopeKey: string): number {
  try {
    const unlockAt = Number(localStorage.getItem(`${ORDER_COOLDOWN_PREFIX}${scopeKey}`) || '0');
    if (!unlockAt) return 0;
    const rem = Math.ceil((unlockAt - Date.now()) / 1000);
    return rem > 0 ? rem : 0;
  } catch {
    return 0;
  }
}

export function setPublicOrderCooldown(
  scopeKey: string,
  seconds = REMOTE_ORDER_COOLDOWN_SECONDS
): number {
  const unlockAt = Date.now() + seconds * 1000;
  try {
    localStorage.setItem(`${ORDER_COOLDOWN_PREFIX}${scopeKey}`, String(unlockAt));
  } catch {
    // ignore
  }
  return seconds;
}
