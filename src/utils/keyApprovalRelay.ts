import type { LicenseKey } from '../types/pos';

export type FirestorePlanId = LicenseKey['planId'];

export const KEY_APPROVAL_RELAY_URL = 'https://dopi-key-admin.dopipos.workers.dev';

export const ADMIN_BANK_CONFIG = {
  bankId: 'MB BANK',
  accountNo: '868686806456',
  accountName: 'NGUYEN HO GIA BAO',
  zaloUrl: 'https://zalo.me/0376694616',
} as const;

export type RelayPlanCode = '1T' | '3T' | '6T' | '1N';

export interface KeyWarehousePlan {
  code: RelayPlanCode;
  firestorePlanId: FirestorePlanId;
  name: string;
  durationDays: number;
  priceVnd: number;
  pricePerMonthLabel: string;
  audience: string;
  badge?: string;
  badgeTone?: 'amber' | 'emerald' | 'blue';
  highlight?: boolean;
}

export const KEY_WAREHOUSE_PLANS: KeyWarehousePlan[] = [
  {
    code: '1T',
    firestorePlanId: '1M',
    name: 'Gói 1 Tháng',
    durationDays: 30,
    priceVnd: 59000,
    pricePerMonthLabel: '59.000đ / tháng',
    audience: 'Trải nghiệm vận hành linh hoạt',
    badge: 'Khởi đầu',
    badgeTone: 'blue',
  },
  {
    code: '3T',
    firestorePlanId: '3M',
    name: 'Gói 3 Tháng',
    durationDays: 90,
    priceVnd: 299000,
    pricePerMonthLabel: '99.700đ / tháng',
    audience: 'Quán cà phê & trà sữa ổn định',
    badge: 'Phổ biến',
    badgeTone: 'blue',
  },
  {
    code: '6T',
    firestorePlanId: '6M',
    name: 'Gói 6 Tháng',
    durationDays: 180,
    priceVnd: 419000,
    pricePerMonthLabel: '69.800đ / tháng',
    audience: 'Tối ưu chi phí vận hành nửa năm',
    badge: 'Tiết kiệm',
    badgeTone: 'emerald',
  },
  {
    code: '1N',
    firestorePlanId: '1Y',
    name: 'Gói 1 Năm',
    durationDays: 365,
    priceVnd: 599000,
    pricePerMonthLabel: '49.900đ / tháng',
    audience: 'Hộ kinh doanh & nhà hàng chuyên nghiệp',
    badge: 'Tiết kiệm nhất',
    badgeTone: 'amber',
    highlight: true,
  },
];

export type RelayKeyStock = Record<RelayPlanCode, number>;

export const PENDING_KEY_ORDER_STORAGE_KEY = 'dopi_pending_key_order';
export const ADMIN_KEY_PIN_SESSION_KEY = 'dopi_admin_key_pin';
export const KEY_ORDER_POLL_INTERVAL_MS = 3000;

export interface PendingKeyOrder {
  orderId: string;
  storeId: string;
  planCode: RelayPlanCode;
  planName: string;
  amount: number;
  phase: 'payment' | 'waiting';
  createdAt: number;
}

export interface KeyOrderStatusResult {
  status: 'pending' | 'waiting_approval' | 'approved' | 'rejected' | string;
  licenseKey?: string;
  planCode?: RelayPlanCode;
  notFound?: boolean;
}

export function buildKeyRelayUrl(path: string): string {
  const base = KEY_APPROVAL_RELAY_URL.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

export function firestorePlanToRelayCode(planId: FirestorePlanId): RelayPlanCode {
  switch (planId) {
    case '1M':
      return '1T';
    case '3M':
      return '3T';
    case '6M':
      return '6T';
    case '1Y':
      return '1N';
    default:
      return '1T';
  }
}

export function relayCodeToFirestorePlan(code: RelayPlanCode): FirestorePlanId {
  switch (code) {
    case '1T':
      return '1M';
    case '3T':
      return '3M';
    case '6T':
      return '6M';
    case '1N':
      return '1Y';
    default:
      return '1M';
  }
}

export function buildAdminVietQrImageUrl(amount: number, orderId: string): string {
  const safeAmount = Math.max(0, Math.round(amount));
  const cleanAccount = ADMIN_BANK_CONFIG.accountNo.replace(/\s+/g, '');
  const encodedBank = encodeURIComponent(ADMIN_BANK_CONFIG.bankId.trim());
  return `https://img.vietqr.io/image/${encodedBank}-${cleanAccount}-compact2.png?amount=${safeAmount}&addInfo=${encodeURIComponent(orderId)}&accountName=${encodeURIComponent(ADMIN_BANK_CONFIG.accountName)}`;
}

export function groupUnusedKeysForRelay(keys: Pick<LicenseKey, 'code' | 'planId' | 'status'>[]): Record<RelayPlanCode, string[]> {
  const grouped: Record<RelayPlanCode, string[]> = {
    '1T': [],
    '3T': [],
    '6T': [],
    '1N': [],
  };
  for (const k of keys) {
    if (k.status !== 'unused') continue;
    const code = firestorePlanToRelayCode(k.planId);
    if (code && k.code) {
      grouped[code].push(k.code);
    }
  }
  return grouped;
}

export function normalizeStockPayload(raw: unknown): RelayKeyStock {
  const rec = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const stockSrc = (rec.stock && typeof rec.stock === 'object' ? rec.stock : rec) as Record<string, unknown>;
  const toCount = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  };
  return {
    '1T': toCount(stockSrc['1T']),
    '3T': toCount(stockSrc['3T']),
    '6T': toCount(stockSrc['6T']),
    '1N': toCount(stockSrc['1N']),
  };
}

export function loadAdminSessionPin(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(ADMIN_KEY_PIN_SESSION_KEY) || '';
  } catch {
    return '';
  }
}

export function saveAdminSessionPin(pin: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = pin.trim();
    if (!trimmed) {
      window.sessionStorage.removeItem(ADMIN_KEY_PIN_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(ADMIN_KEY_PIN_SESSION_KEY, trimmed);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadPendingKeyOrder(storeId?: string): PendingKeyOrder | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PENDING_KEY_ORDER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingKeyOrder>;
    if (!parsed || typeof parsed.orderId !== 'string' || !parsed.orderId.trim()) return null;
    if (storeId && parsed.storeId && parsed.storeId !== storeId) return null;
    const maxAgeMs = 48 * 60 * 60 * 1000;
    if (typeof parsed.createdAt === 'number' && Date.now() - parsed.createdAt > maxAgeMs) {
      window.localStorage.removeItem(PENDING_KEY_ORDER_STORAGE_KEY);
      return null;
    }
    return {
      orderId: parsed.orderId,
      storeId: parsed.storeId || storeId || '',
      planCode: (parsed.planCode as RelayPlanCode) || '1T',
      planName: parsed.planName || 'Master Business',
      amount: Number(parsed.amount) || 0,
      phase: parsed.phase === 'waiting' ? 'waiting' : 'payment',
      createdAt: Number(parsed.createdAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

export function savePendingKeyOrder(order: PendingKeyOrder): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PENDING_KEY_ORDER_STORAGE_KEY, JSON.stringify(order));
  } catch {
    // Ignore storage errors
  }
}

export function clearPendingKeyOrder(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PENDING_KEY_ORDER_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function readJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    const json = await res.json();
    return json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function fetchKeyWarehouseStock(): Promise<RelayKeyStock> {
  const res = await fetch(buildKeyRelayUrl('/api/stock'), {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const data = await readJsonSafe(res);
  if (!res.ok || data.ok === false) {
    const err = typeof data.error === 'string' ? data.error : '';
    throw new Error(err || `Không tải được tồn kho Key (HTTP ${res.status}).`);
  }
  return normalizeStockPayload(data);
}

export async function syncKeysToWarehouse(params: {
  pin: string;
  mode: 'merge' | 'replace';
  keys: Partial<Record<RelayPlanCode, string[]>>;
}): Promise<{ stock?: RelayKeyStock; syncedCount: number }> {
  const cleanPin = params.pin.trim();
  if (!cleanPin) {
    throw new Error('Vui lòng nhập Mã PIN Kho Key trước khi đồng bộ.');
  }
  const res = await fetch(buildKeyRelayUrl('/api/admin/sync-keys'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Pin': cleanPin,
    },
    body: JSON.stringify({
      mode: params.mode,
      keys: params.keys,
    }),
  });
  const data = await readJsonSafe(res);
  if (!res.ok || data.ok === false) {
    const err = typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : '';
    throw new Error(err || `Đồng bộ kho Key thất bại (HTTP ${res.status}).`);
  }
  const totalInput = Object.values(params.keys).reduce((sum, list) => sum + (list?.length || 0), 0);
  const stock = data.stock ? normalizeStockPayload(data.stock) : undefined;
  return {
    stock,
    syncedCount: typeof data.synced === 'number' ? data.synced : totalInput,
  };
}

export async function createKeyPurchaseOrder(params: {
  storeId: string;
  storeName: string;
  ownerEmail: string;
  planCode: RelayPlanCode;
  planName: string;
  amount: number;
}): Promise<{ orderId: string }> {
  const res = await fetch(buildKeyRelayUrl('/api/orders/create'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await readJsonSafe(res);
  if (!res.ok || data.ok === false) {
    const err = typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : '';
    throw new Error(err || `Không thể tạo đơn mua Key (HTTP ${res.status}).`);
  }
  const orderId =
    typeof data.orderId === 'string'
      ? data.orderId.trim()
      : typeof data.id === 'string'
        ? data.id.trim()
        : '';
  if (!orderId) {
    throw new Error('Máy chủ không trả về mã đơn thanh toán hợp lệ.');
  }
  return { orderId };
}

export async function confirmKeyTransfer(orderId: string): Promise<void> {
  const res = await fetch(buildKeyRelayUrl('/api/orders/confirm-transfer'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: orderId.trim() }),
  });
  const data = await readJsonSafe(res);
  if (!res.ok || data.ok === false) {
    const err = typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : '';
    throw new Error(err || `Chưa gửi được yêu cầu xác nhận chuyển khoản (HTTP ${res.status}).`);
  }
}

export async function fetchKeyOrderStatus(orderId: string): Promise<KeyOrderStatusResult> {
  const res = await fetch(
    buildKeyRelayUrl(`/api/orders/status?orderId=${encodeURIComponent(orderId.trim())}`),
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    }
  );
  const data = await readJsonSafe(res);
  if (res.status === 404) {
    return { status: 'not_found', notFound: true };
  }
  if (!res.ok || data.ok === false) {
    const err = typeof data.error === 'string' ? data.error : '';
    throw new Error(err || `Không kiểm tra được trạng thái đơn (HTTP ${res.status}).`);
  }
  const statusStr = typeof data.status === 'string' ? data.status : 'pending';
  const licenseKey =
    typeof data.licenseKey === 'string'
      ? data.licenseKey.trim()
      : typeof data.key === 'string'
        ? data.key.trim()
        : undefined;
  return {
    status: statusStr,
    licenseKey: licenseKey || undefined,
    planCode: typeof data.planCode === 'string' ? (data.planCode as RelayPlanCode) : undefined,
  };
}
