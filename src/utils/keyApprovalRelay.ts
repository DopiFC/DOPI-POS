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
    priceVnd: 150000,
    pricePerMonthLabel: '50.000đ / tháng',
    audience: 'Quán cà phê & trà sữa tăng trưởng',
    badge: 'Tiết kiệm 15%',
    badgeTone: 'blue',
  },
  {
    code: '6T',
    firestorePlanId: '6M',
    name: 'Gói 6 Tháng',
    durationDays: 180,
    priceVnd: 300000,
    pricePerMonthLabel: '50.000đ / tháng',
    audience: 'Tối ưu chi phí vận hành nửa năm',
    badge: 'Phổ biến',
    badgeTone: 'emerald',
  },
  {
    code: '1N',
    firestorePlanId: '1Y',
    name: 'Gói 1 Năm',
    durationDays: 365,
    priceVnd: 600000,
    pricePerMonthLabel: '50.000đ / tháng',
    audience: 'Hộ kinh doanh & nhà hàng chuyên nghiệp',
    badge: 'Trọn gói 1 năm',
    badgeTone: 'amber',
    highlight: true,
  },
];

export type RelayKeyStock = Record<RelayPlanCode, number>;

export const PENDING_KEY_ORDER_STORAGE_KEY = 'dopi_pending_key_order';
export const ADMIN_KEY_PIN_SESSION_KEY = 'dopi_admin_key_pin';
export const KEY_ORDER_POLL_INTERVAL_MS = 4000;
export const KEY_ORDER_POLL_TIMEOUT_MS = 15 * 60 * 1000;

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

export type RawLicenseKeyDoc = Record<string, unknown> | Partial<LicenseKey>;

function getFirstString(rec: Record<string, unknown>, fields: string[]): string {
  for (const field of fields) {
    const val = rec[field];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

export function extractKeyCode(keyObj: unknown): string {
  if (!keyObj || typeof keyObj !== 'object') return '';
  const rec = keyObj as Record<string, unknown>;
  return getFirstString(rec, ['code', 'key', 'licenseKey', 'keyCode', 'license_key', 'id']);
}

export function isUnusedLicenseKey(keyObj: unknown): boolean {
  if (!keyObj || typeof keyObj !== 'object') return false;
  const rec = keyObj as Record<string, unknown>;
  if (!extractKeyCode(rec)) return false;

  if (
    rec.used === true ||
    rec.used === 'true' ||
    rec.used === 1 ||
    rec.isUsed === true ||
    rec.isUsed === 'true' ||
    rec.isUsed === 1
  ) {
    return false;
  }
  if (rec.usedBy || rec.activatedBy || rec.activatedByEmail || rec.activatedByUid || rec.activatedAt || rec.activatedStoreId) {
    return false;
  }

  const rawStatus = typeof rec.status === 'string' ? rec.status.trim().toLowerCase() : '';
  if (rawStatus) {
    if (['used', 'active', 'activated', 'revoked', 'disabled', 'expired', 'sold'].includes(rawStatus)) {
      return false;
    }
  }

  return true;
}

function matchPlanText(rawText: string): RelayPlanCode | null {
  const normalized = rawText.trim().toUpperCase();
  if (!normalized) return null;

  if (['1T', '1M', '1'].includes(normalized)) return '1T';
  if (['3T', '3M', '3'].includes(normalized)) return '3T';
  if (['6T', '6M', '6'].includes(normalized)) return '6T';
  if (['1N', '1Y', '12T', '12M', '12'].includes(normalized)) return '1N';

  const compact = normalized.replace(/\s+/g, ' ');
  if (
    /(?:^|[^0-9])(1\s*(?:NĂM|NAM|YEAR|YR|N|Y)|12\s*(?:THÁNG|THANG|MONTHS?|T|M))(?:$|[^A-Z0-9])/i.test(compact)
  ) {
    return '1N';
  }
  if (/(?:^|[^0-9])6\s*(?:THÁNG|THANG|MONTHS?|T|M)(?:$|[^A-Z0-9])/i.test(compact)) {
    return '6T';
  }
  if (/(?:^|[^0-9])3\s*(?:THÁNG|THANG|MONTHS?|T|M)(?:$|[^A-Z0-9])/i.test(compact)) {
    return '3T';
  }
  if (/(?:^|[^0-9])1\s*(?:THÁNG|THANG|MONTHS?|T|M)(?:$|[^A-Z0-9])/i.test(compact)) {
    return '1T';
  }

  return null;
}

function parseNumericField(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    // Handle Vietnamese thousands separators like "299.000đ" or "299,000đ"
    const normalizedSep = trimmed
      .replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2')
      .replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2');
    const digits = normalizedSep.replace(/[^\d.-]/g, '');
    if (!digits) return null;
    const parsed = Number(digits);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function resolveKeyPlanCode(keyObj: unknown): RelayPlanCode | null {
  if (!keyObj || typeof keyObj !== 'object') return null;
  const rec = keyObj as Record<string, unknown>;

  for (const field of ['planCode', 'plan_code', 'planId', 'plan_id', 'plan', 'package', 'goi', 'planName', 'name', 'title']) {
    const rawVal = rec[field];
    if (typeof rawVal === 'string') {
      const matched = matchPlanText(rawVal);
      if (matched) return matched;
    } else if (
      typeof rawVal === 'number' &&
      ['planCode', 'plan_code', 'planId', 'plan_id', 'plan', 'package', 'goi'].includes(field)
    ) {
      const matched = matchPlanText(String(rawVal));
      if (matched) return matched;
    }
  }

  const months = parseNumericField(rec.months ?? rec.durationMonths ?? rec.month);
  if (months === 1) return '1T';
  if (months === 3) return '3T';
  if (months === 6) return '6T';
  if (months === 12) return '1N';

  const days = parseNumericField(rec.durationDays ?? rec.duration_days ?? rec.days ?? rec.duration);
  if (days !== null && days > 0) {
    if (days >= 28 && days <= 35) return '1T';
    if (days >= 85 && days <= 95) return '3T';
    if (days >= 175 && days <= 186) return '6T';
    if (days >= 360 && days <= 370) return '1N';
  }

  const price = parseNumericField(rec.price ?? rec.priceVnd ?? rec.price_vnd ?? rec.amount);
  if (price !== null && price > 0) {
    if (price === 59000 || price === 79000) return '1T';
    if (price === 150000 || price === 299000 || price === 199000) return '3T';
    if (price === 300000 || price === 419000 || price === 349000) return '6T';
    if (price === 600000 || price === 599000) return '1N';
  }

  const keyCode = extractKeyCode(rec).toUpperCase();
  if (keyCode) {
    const segMatch = keyCode.match(/(?:^|[-_])(1T|1M|3T|3M|6T|6M|1N|1Y|12T|12M)(?:[-_]|$)/);
    if (segMatch) {
      return matchPlanText(segMatch[1]);
    }
  }

  return null;
}

export interface GroupedUnusedKeysAnalysis {
  grouped: Record<RelayPlanCode, string[]>;
  unusedCount: number;
  matchedCount: number;
  unmatchedKeys: RawLicenseKeyDoc[];
  sampleUnusedKey: RawLicenseKeyDoc | null;
}

export function analyzeAndGroupUnusedKeys(keys: RawLicenseKeyDoc[]): GroupedUnusedKeysAnalysis {
  const grouped: Record<RelayPlanCode, string[]> = {
    '1T': [],
    '3T': [],
    '6T': [],
    '1N': [],
  };
  const seenCodes = new Set<string>();
  const unmatchedKeys: RawLicenseKeyDoc[] = [];
  let unusedCount = 0;
  let matchedCount = 0;
  let sampleUnusedKey: RawLicenseKeyDoc | null = null;

  for (const k of keys) {
    if (!isUnusedLicenseKey(k)) continue;
    unusedCount += 1;
    if (!sampleUnusedKey) sampleUnusedKey = k;

    const code = extractKeyCode(k);
    const planCode = resolveKeyPlanCode(k);
    if (code && planCode) {
      if (!seenCodes.has(code)) {
        seenCodes.add(code);
        grouped[planCode].push(code);
        matchedCount += 1;
      }
    } else {
      unmatchedKeys.push(k);
    }
  }

  return {
    grouped,
    unusedCount,
    matchedCount,
    unmatchedKeys,
    sampleUnusedKey,
  };
}

export function groupUnusedKeysForRelay(keys: RawLicenseKeyDoc[]): Record<RelayPlanCode, string[]> {
  return analyzeAndGroupUnusedKeys(keys).grouped;
}

export function normalizeStockPayload(raw: unknown): RelayKeyStock {
  const rec = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const stockSrc = (
    rec.stock && typeof rec.stock === 'object'
      ? rec.stock
      : rec.counts && typeof rec.counts === 'object'
        ? rec.counts
        : rec
  ) as Record<string, unknown>;
  const toCount = (v: unknown) => {
    if (Array.isArray(v)) return v.length;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  };
  return {
    '1T': toCount(stockSrc['1T'] ?? stockSrc['1M']),
    '3T': toCount(stockSrc['3T'] ?? stockSrc['3M']),
    '6T': toCount(stockSrc['6T'] ?? stockSrc['6M']),
    '1N': toCount(stockSrc['1N'] ?? stockSrc['1Y'] ?? stockSrc['12T'] ?? stockSrc['12M']),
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
    const rawText = await res.text();
    if (!rawText) return {};
    try {
      const json = JSON.parse(rawText);
      return json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
    } catch {
      return { raw: rawText.slice(0, 160) };
    }
  } catch {
    return {};
  }
}

export async function fetchKeyWarehouseStock(): Promise<RelayKeyStock> {
  const endpointUrl = buildKeyRelayUrl('/api/stock');
  let res: Response;
  try {
    res = await fetch(endpointUrl, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
  } catch (netErr) {
    const netMsg = netErr instanceof Error ? netErr.message : String(netErr || 'Network Error');
    throw new Error(`Không kết nối được tới ${endpointUrl} (${netMsg}).`);
  }
  const data = await readJsonSafe(res);
  if (!res.ok || data.ok === false) {
    const err =
      (typeof data.error === 'string' && data.error.trim()) ||
      (typeof data.message === 'string' && data.message.trim()) ||
      (typeof data.raw === 'string' && data.raw.trim()) ||
      '';
    throw new Error(err ? `HTTP ${res.status}: ${err}` : `Không tải được tồn kho Key (HTTP ${res.status}).`);
  }
  return normalizeStockPayload(data);
}

export async function syncKeysToWarehouse(params: {
  pin: string;
  mode: 'merge' | 'replace';
  keys: Partial<Record<RelayPlanCode, string[]>>;
}): Promise<{ stock?: RelayKeyStock; syncedCount: number; httpStatus: number; endpointUrl: string }> {
  const cleanPin = params.pin.trim();
  if (!cleanPin) {
    throw new Error('Vui lòng nhập Mã PIN Kho Key trước khi đồng bộ.');
  }
  if (/[^\x20-\x7E]/.test(cleanPin)) {
    throw new Error('Mã PIN Kho Key không hợp lệ (chứa ký tự có dấu hoặc ký tự đặc biệt ngoài ASCII).');
  }
  const endpointUrl = buildKeyRelayUrl('/api/admin/sync-keys');
  let res: Response;
  try {
    res = await fetch(endpointUrl, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Pin': cleanPin,
      },
      body: JSON.stringify({
        mode: params.mode,
        keys: params.keys,
      }),
    });
  } catch (netErr) {
    const netMsg = netErr instanceof Error ? netErr.message : String(netErr || 'Network Error');
    throw new Error(`Lỗi kết nối Worker (${endpointUrl}): ${netMsg}`);
  }

  const data = await readJsonSafe(res);
  if (!res.ok || data.ok === false) {
    const serverMsg =
      (typeof data.error === 'string' && data.error.trim()) ||
      (typeof data.message === 'string' && data.message.trim()) ||
      (typeof data.detail === 'string' && data.detail.trim()) ||
      (typeof data.raw === 'string' && data.raw.trim()) ||
      '';
    throw new Error(
      serverMsg
        ? `HTTP ${res.status}: ${serverMsg}`
        : `Đồng bộ kho Key thất bại (HTTP ${res.status}).`
    );
  }

  const totalInput = Object.values(params.keys).reduce((sum, list) => sum + (list?.length || 0), 0);
  const rawStock =
    data.stock && typeof data.stock === 'object'
      ? data.stock
      : data.counts && typeof data.counts === 'object'
        ? data.counts
        : data['1T'] !== undefined || data['3T'] !== undefined || data['6T'] !== undefined || data['1N'] !== undefined
          ? data
          : undefined;
  const stock = rawStock ? normalizeStockPayload(rawStock) : undefined;
  return {
    stock,
    syncedCount: typeof data.synced === 'number' ? data.synced : totalInput,
    httpStatus: res.status,
    endpointUrl,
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

export function extractIssuedKeyFromOrderPayload(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const rec = data as Record<string, unknown>;
  const nestedOrder =
    rec.order && typeof rec.order === 'object' ? (rec.order as Record<string, unknown>) : null;
  const candidates = [
    rec.licenseKey,
    rec.key,
    rec.code,
    nestedOrder?.licenseKey,
    nestedOrder?.key,
    nestedOrder?.code,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

export async function fetchKeyOrderStatus(orderId: string): Promise<KeyOrderStatusResult> {
  const res = await fetch(
    buildKeyRelayUrl(`/api/orders/status?orderId=${encodeURIComponent(orderId.trim())}&_t=${Date.now()}`),
    {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    }
  );
  const data = await readJsonSafe(res);
  console.log('[KEY_POLL]', data);
  if (res.status === 404) {
    return { status: 'not_found', notFound: true };
  }
  if (!res.ok || data.ok === false) {
    const err = typeof data.error === 'string' ? data.error : '';
    throw new Error(err || `Không kiểm tra được trạng thái đơn (HTTP ${res.status}).`);
  }
  const statusStr = typeof data.status === 'string' ? data.status.trim() : 'pending';
  const issuedKey = extractIssuedKeyFromOrderPayload(data);
  return {
    status: statusStr,
    licenseKey: issuedKey,
    planCode: typeof data.planCode === 'string' ? (data.planCode as RelayPlanCode) : undefined,
  };
}
