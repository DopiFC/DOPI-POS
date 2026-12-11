import type { PublicOrderFulfillment, PublicOrderItemLine, PublicOrderPaymentMethod } from '../types/pos';

export const TELEGRAM_RELAY_URL = 'https://dopi-pos-notify.dopipos.workers.dev/';

export const TELEGRAM_POLL_INTERVAL_MS = 3000;
export const TELEGRAM_POLL_MAX_DURATION_MS = 120000;

export interface TelegramConnectionStatus {
  connected: boolean;
  tgName?: string;
  tgUsername?: string;
}

export interface TelegramOrderNotifyItem {
  name: string;
  qty: number;
  note: string;
}

export interface TelegramOrderNotifyPayload {
  storeId: string;
  storeName: string;
  orderId: string;
  mode: 'delivery' | 'table';
  tableName: string;
  customerName: string;
  customerPhone: string;
  address: string;
  paymentMethod: string;
  items: TelegramOrderNotifyItem[];
  note: string;
  total: number;
  appUrl: string;
}

export function buildTelegramRelayUrl(path: string): string {
  const base = TELEGRAM_RELAY_URL.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

export function getTelegramBannerDismissKey(storeId: string): string {
  return `dopi_tg_banner_dismissed_${storeId}`;
}

export function isTelegramBannerDismissed(storeId: string): boolean {
  if (!storeId || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(getTelegramBannerDismissKey(storeId)) === '1';
  } catch {
    return false;
  }
}

export function dismissTelegramBanner(storeId: string): void {
  if (!storeId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getTelegramBannerDismissKey(storeId), '1');
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function formatTelegramUsername(username?: string): string {
  const clean = (username || '').trim().replace(/^@+/, '');
  return clean ? `@${clean}` : '';
}

export async function fetchTelegramStatus(storeId: string): Promise<TelegramConnectionStatus> {
  const cleanStoreId = storeId.trim();
  if (!cleanStoreId) {
    return { connected: false };
  }
  const url = buildTelegramRelayUrl(`/api/status?storeId=${encodeURIComponent(cleanStoreId)}`);
  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Không thể kiểm tra trạng thái Telegram (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  const tgNameRaw =
    typeof data?.tgName === 'string'
      ? data.tgName
      : typeof data?.name === 'string'
        ? data.name
        : typeof data?.firstName === 'string'
          ? data.firstName
          : '';
  const tgUsernameRaw =
    typeof data?.tgUsername === 'string'
      ? data.tgUsername
      : typeof data?.username === 'string'
        ? data.username
        : '';

  return {
    connected: Boolean(data?.connected),
    tgName: tgNameRaw.trim() || undefined,
    tgUsername: formatTelegramUsername(tgUsernameRaw) || undefined,
  };
}

export function normalizeTelegramDeepLink(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!/^https:\/\/(t\.me|telegram\.me)\//i.test(trimmed)) {
    return '';
  }
  return trimmed.replace(/^(https:\/\/(?:t\.me|telegram\.me)\/)@+/i, '$1');
}

export async function createTelegramConnectLink(
  storeId: string,
  storeName: string
): Promise<{ deepLink: string }> {
  const url = buildTelegramRelayUrl('/api/create-link');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storeId: storeId.trim(),
      storeName: storeName.trim(),
    }),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok) {
    const errMsg = typeof data?.error === 'string' ? data.error : typeof data?.message === 'string' ? data.message : '';
    throw new Error(errMsg || `Không thể tạo liên kết Telegram (HTTP ${res.status}).`);
  }
  const deepLinkRaw =
    typeof data?.deepLink === 'string'
      ? data.deepLink
      : typeof data?.url === 'string'
        ? data.url
        : typeof data?.link === 'string'
          ? data.link
          : '';
  const deepLink = normalizeTelegramDeepLink(deepLinkRaw);
  if (!deepLink) {
    throw new Error('Máy chủ thông báo không trả về liên kết Telegram hợp lệ.');
  }
  return { deepLink };
}

export async function sendTelegramTestMessage(storeId: string): Promise<void> {
  const url = buildTelegramRelayUrl('/api/test');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storeId: storeId.trim() }),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok || data?.ok === false) {
    const errMsg = typeof data?.error === 'string' ? data.error : typeof data?.message === 'string' ? data.message : '';
    throw new Error(errMsg || `Không thể gửi tin nhắn thử (HTTP ${res.status}).`);
  }
}

export async function disconnectTelegram(storeId: string): Promise<void> {
  const url = buildTelegramRelayUrl('/api/disconnect');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storeId: storeId.trim() }),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok || data?.ok === false) {
    const errMsg = typeof data?.error === 'string' ? data.error : typeof data?.message === 'string' ? data.message : '';
    throw new Error(errMsg || `Không thể ngắt kết nối Telegram (HTTP ${res.status}).`);
  }
}

export interface BuildTelegramOrderPayloadInput {
  storeId: string;
  storeName: string;
  orderId: string;
  mode: 'delivery' | 'table';
  tableName?: string;
  customerName?: string;
  customerPhone?: string;
  fulfillment: PublicOrderFulfillment;
  address?: string;
  paymentMethod: PublicOrderPaymentMethod;
  items: Pick<
    PublicOrderItemLine,
    'menuItemName' | 'quantity' | 'size' | 'sugar' | 'ice' | 'toppings' | 'note' | 'isDrink'
  >[];
  note?: string;
  total: number;
  appUrl: string;
}

export function buildTelegramOrderNotificationPayload(
  input: BuildTelegramOrderPayloadInput
): TelegramOrderNotifyPayload {
  const paymentMethodLabel =
    input.paymentMethod === 'vietqr' ? 'Chuyển khoản VietQR' : 'Tiền mặt (COD)';

  const resolvedAddress =
    input.fulfillment === 'pickup'
      ? 'Tự đến lấy tại quán'
      : input.fulfillment === 'delivery'
        ? (input.address || '').trim()
        : '';

  const mappedItems: TelegramOrderNotifyItem[] = (input.items || []).map((item) => {
    const toppingsText = (item.toppings || [])
      .map((t) => t.name)
      .filter(Boolean)
      .join(', ');
    const drinkParts = item.isDrink
      ? [
          item.size ? `Size ${item.size}` : '',
          item.sugar && item.sugar !== 'Không áp dụng' ? `Đường ${item.sugar}` : '',
          item.ice && item.ice !== 'Không áp dụng' ? `Đá ${item.ice}` : '',
          toppingsText ? `Topping: ${toppingsText}` : '',
        ]
      : [];
    const noteText = [...drinkParts, (item.note || '').trim()].filter(Boolean).join(', ');
    return {
      name: item.menuItemName,
      qty: item.quantity,
      note: noteText,
    };
  });

  return {
    storeId: input.storeId,
    storeName: input.storeName,
    orderId: input.orderId,
    mode: input.mode,
    tableName: (input.tableName || '').trim(),
    customerName: (input.customerName || '').trim() || 'Khách lẻ',
    customerPhone: (input.customerPhone || '').trim(),
    address: resolvedAddress,
    paymentMethod: paymentMethodLabel,
    items: mappedItems,
    note: (input.note || '').trim(),
    total: Math.round(Number(input.total) || 0),
    appUrl: input.appUrl,
  };
}

export function notifyTelegramNewOrder(payload: TelegramOrderNotifyPayload): void {
  try {
    void fetch(buildTelegramRelayUrl('/api/notify-order'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  } catch {
    // Non-blocking: never interrupt guest order flow if relay/network is unavailable
  }
}
