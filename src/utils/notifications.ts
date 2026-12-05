import type { Order, OrderItem, SystemAnnouncement } from '../types/pos';
import { isItemCancelled } from './posMath';

export const ZALO_BUY_KEY_PHONE = '0376694616';
export const ZALO_BUY_KEY_DISPLAY = '0376.694.616';
export const ZALO_BUY_KEY_URL = `https://zalo.me/${ZALO_BUY_KEY_PHONE}`;

export interface SoftwareUpdateNotice {
  id: string;
  version: string;
  dateLabel: string;
  title: string;
  highlights: string[];
  pinned?: boolean;
  createdAt?: number;
}

export interface OrderAlertNotification {
  id: string;
  orderId: string;
  tableId: string;
  tableName: string;
  orderedByName: string;
  menuItemName: string;
  quantity: number;
  note: string;
  orderedAt: number;
  read: boolean;
}

/** Legacy empty fallback — announcements are now authored live by Super Admin in Firestore */
export const APP_UPDATE_NOTICES: SoftwareUpdateNotice[] = [];

export function formatAnnouncementDateLabel(ts: number): string {
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} · ${hh}:${min}`;
}

export function announcementToUpdateNotice(a: SystemAnnouncement): SoftwareUpdateNotice {
  const lines = (a.content || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  return {
    id: a.id,
    version: a.version.trim() || 'Thông báo',
    dateLabel: formatAnnouncementDateLabel(a.updatedAt || a.createdAt),
    title: a.title.trim(),
    highlights: lines.length > 0 ? lines : [a.content.trim()].filter(Boolean),
    pinned: Boolean(a.pinned),
    createdAt: a.createdAt,
  };
}

export function mapAnnouncementsToNotices(announcements: SystemAnnouncement[]): SoftwareUpdateNotice[] {
  return [...announcements]
    .filter((a) => a.published)
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.createdAt - a.createdAt;
    })
    .map(announcementToUpdateNotice);
}

const MAX_STORED_SEEN_IDS = 1500;
const MAX_STORED_ALERTS = 50;
const MISSED_ORDER_LOOKBACK_MS = 12 * 60 * 60 * 1000; // 12h for active unpaid tables

export interface ReconcileNotificationsInput {
  orders: Order[];
  orderItems: OrderItem[];
  currentUserName: string;
  seenItemIds: Set<string>;
  existingAlerts: OrderAlertNotification[];
  isInitialHydration: boolean;
  nowTs?: number;
}

export interface ReconcileNotificationsResult {
  nextAlerts: OrderAlertNotification[];
  toastItems: OrderAlertNotification[];
  nextSeenIds: Set<string>;
  clearedOrderIds: string[];
}

/**
 * Pure, deterministic reconciliation of staff order notifications.
 * - Guarantees completed ('paid') or 'cancelled' orders NEVER fire new alerts
 *   and immediately clears any lingering alerts belonging to completed orders.
 * - Preserves missed active staff orders in the Bell Center even if the toast
 *   was missed or the screen was closed while the order is still open.
 */
export function reconcileOrderNotifications(
  input: ReconcileNotificationsInput
): ReconcileNotificationsResult {
  const now = input.nowTs ?? Date.now();
  const selfName = input.currentUserName.trim().toLowerCase();

  // Only orders currently active (unpaid, uncancelled) may hold active order alerts
  const activeOrderIds = new Set<string>();
  for (const ord of input.orders) {
    if (ord.status === 'open' || ord.status === 'waiting_payment') {
      activeOrderIds.add(ord.id);
    }
  }

  const activeItemsById = new Map<string, OrderItem>();
  for (const it of input.orderItems) {
    if (!isItemCancelled(it) && activeOrderIds.has(it.orderId)) {
      activeItemsById.set(it.id, it);
    }
  }

  // 1. Prune existing alerts whose order is now paid/cancelled or item was cancelled
  const clearedOrderIdSet = new Set<string>();
  const retainedAlerts: OrderAlertNotification[] = [];
  const retainedAlertIds = new Set<string>();

  for (const alert of input.existingAlerts) {
    if (activeOrderIds.has(alert.orderId) && activeItemsById.has(alert.id)) {
      const liveItem = activeItemsById.get(alert.id)!;
      retainedAlerts.push({
        ...alert,
        tableId: liveItem.tableId,
        tableName: liveItem.tableName,
        quantity: liveItem.quantity,
      });
      retainedAlertIds.add(alert.id);
    } else {
      clearedOrderIdSet.add(alert.orderId);
    }
  }

  // 2. Detect newly observed active staff items
  const toastItems: OrderAlertNotification[] = [];
  const addedAlerts: OrderAlertNotification[] = [];

  for (const it of input.orderItems) {
    if (input.seenItemIds.has(it.id)) continue;
    if (isItemCancelled(it)) continue;
    if (!activeOrderIds.has(it.orderId)) continue;
    if (it.orderedByName.trim().toLowerCase() === selfName) continue;

    // On initial load, only surface genuinely recent active orders (avoid ancient stale open tables)
    if (input.isInitialHydration && now - it.orderedAt > MISSED_ORDER_LOOKBACK_MS) {
      continue;
    }

    if (!retainedAlertIds.has(it.id)) {
      const alertObj: OrderAlertNotification = {
        id: it.id,
        orderId: it.orderId,
        tableId: it.tableId,
        tableName: it.tableName,
        orderedByName: it.orderedByName,
        menuItemName: it.menuItemName,
        quantity: it.quantity,
        note: it.note || '',
        orderedAt: it.orderedAt,
        read: false,
      };
      addedAlerts.push(alertObj);
      retainedAlertIds.add(it.id);

      // Only fire live pop-up toast + chime on realtime deltas (never spam on initial load)
      if (!input.isInitialHydration) {
        toastItems.push(alertObj);
      }
    }
  }

  // 3. Persist all observed item IDs (including paid/cancelled ones) so they can never re-trigger
  const mergedSeenList = Array.from(input.seenItemIds);
  const nextSeenSet = new Set<string>(mergedSeenList);
  for (const it of input.orderItems) {
    nextSeenSet.add(it.id);
  }
  const cappedSeenIds =
    nextSeenSet.size > MAX_STORED_SEEN_IDS
      ? new Set(Array.from(nextSeenSet).slice(-MAX_STORED_SEEN_IDS))
      : nextSeenSet;

  const nextAlerts = [...addedAlerts, ...retainedAlerts]
    .sort((a, b) => b.orderedAt - a.orderedAt)
    .slice(0, MAX_STORED_ALERTS);

  return {
    nextAlerts,
    toastItems: toastItems.sort((a, b) => b.orderedAt - a.orderedAt),
    nextSeenIds: cappedSeenIds,
    clearedOrderIds: Array.from(clearedOrderIdSet),
  };
}

export function countUnreadNotifications(
  orderAlerts: OrderAlertNotification[],
  readUpdateIds: Set<string>,
  updates: SoftwareUpdateNotice[] = APP_UPDATE_NOTICES
): { totalUnread: number; unreadOrders: number; unreadUpdates: number } {
  const unreadOrders = orderAlerts.filter((a) => !a.read).length;
  const unreadUpdates = updates.filter((u) => !readUpdateIds.has(u.id)).length;
  return {
    totalUnread: unreadOrders + unreadUpdates,
    unreadOrders,
    unreadUpdates,
  };
}

export function formatRelativeNotificationTime(ts: number, nowTs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowTs - ts) / 1000));
  if (diffSec < 45) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}
