import test from 'node:test';
import assert from 'node:assert/strict';
import type { Order, OrderItem, SystemAnnouncement } from '../types/pos';
import {
  APP_UPDATE_NOTICES,
  ZALO_BUY_KEY_PHONE,
  ZALO_BUY_KEY_URL,
  announcementToUpdateNotice,
  countUnreadNotifications,
  formatRelativeNotificationTime,
  mapAnnouncementsToNotices,
  reconcileOrderNotifications,
  type OrderAlertNotification,
} from './notifications';

const BASE_TS = 1_750_000_000_000;

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord_1',
    orderCode: 'HD-001',
    tableId: 'tbl_1',
    tableName: 'Bàn 1',
    channel: 'dine_in',
    platformFeePercent: 0,
    platformFeeAmount: 0,
    status: 'open',
    subtotal: 29000,
    discountType: 'amount',
    discountValue: 0,
    discountAmount: 0,
    vatPercent: 0,
    vatAmount: 0,
    totalAmount: 29000,
    totalCogs: 8000,
    paymentMethod: null,
    cashPaid: 0,
    transferPaid: 0,
    changeGiven: 0,
    createdByName: 'Nhân viên A',
    createdAt: BASE_TS - 60_000,
    paidAt: null,
    ...overrides,
  };
}

function makeItem(overrides: Partial<OrderItem> = {}): OrderItem {
  return {
    id: 'itm_1',
    orderId: 'ord_1',
    tableId: 'tbl_1',
    tableName: 'Bàn 1',
    menuItemId: 'menu_1',
    menuItemName: 'Cà phê sữa đá',
    quantity: 1,
    basePrice: 29000,
    unitPrice: 29000,
    unitCogs: 8000,
    size: 'M',
    sugar: '100%',
    ice: '100%',
    toppings: [],
    note: 'Ít đá',
    status: 'active',
    orderedByName: 'Nhân viên A',
    orderedByRole: 'order',
    orderedAt: BASE_TS - 10_000,
    updatedAt: BASE_TS - 10_000,
    ...overrides,
  };
}

test('Zalo Buy Key constants point directly to 0376694616', () => {
  assert.equal(ZALO_BUY_KEY_PHONE, '0376694616');
  assert.equal(ZALO_BUY_KEY_URL, 'https://zalo.me/0376694616');
});

test('Completed (paid) or cancelled orders NEVER fire alerts or toasts on initial load or delta', () => {
  const paidOrder = makeOrder({ id: 'ord_paid', status: 'paid' });
  const cancelledOrder = makeOrder({ id: 'ord_cancel', status: 'cancelled' });
  const paidItem = makeItem({ id: 'itm_paid', orderId: 'ord_paid' });
  const cancelledItem = makeItem({ id: 'itm_cancel', orderId: 'ord_cancel' });

  const initialRes = reconcileOrderNotifications({
    orders: [paidOrder, cancelledOrder],
    orderItems: [paidItem, cancelledItem],
    currentUserName: 'Chủ quán',
    seenItemIds: new Set(),
    existingAlerts: [],
    isInitialHydration: true,
    nowTs: BASE_TS,
  });

  assert.equal(initialRes.nextAlerts.length, 0);
  assert.equal(initialRes.toastItems.length, 0);
  assert.ok(initialRes.nextSeenIds.has('itm_paid'));
  assert.ok(initialRes.nextSeenIds.has('itm_cancel'));

  const deltaRes = reconcileOrderNotifications({
    orders: [paidOrder, cancelledOrder],
    orderItems: [paidItem, cancelledItem],
    currentUserName: 'Chủ quán',
    seenItemIds: new Set(), // even if unseen
    existingAlerts: [],
    isInitialHydration: false,
    nowTs: BASE_TS + 5000,
  });

  assert.equal(deltaRes.nextAlerts.length, 0);
  assert.equal(deltaRes.toastItems.length, 0);
});

test('Completing/paying an active order immediately prunes its lingering Bell alerts and returns clearedOrderIds', () => {
  const existingAlert: OrderAlertNotification = {
    id: 'itm_1',
    orderId: 'ord_1',
    tableId: 'tbl_1',
    tableName: 'Bàn 1',
    orderedByName: 'Nhân viên A',
    menuItemName: 'Cà phê sữa đá',
    quantity: 1,
    note: '',
    orderedAt: BASE_TS - 20_000,
    read: false,
  };

  const paidOrder = makeOrder({ id: 'ord_1', status: 'paid', paidAt: BASE_TS });
  const item = makeItem({ id: 'itm_1', orderId: 'ord_1' });

  const res = reconcileOrderNotifications({
    orders: [paidOrder],
    orderItems: [item],
    currentUserName: 'Chủ quán',
    seenItemIds: new Set(['itm_1']),
    existingAlerts: [existingAlert],
    isInitialHydration: false,
    nowTs: BASE_TS + 1000,
  });

  assert.equal(res.nextAlerts.length, 0);
  assert.equal(res.toastItems.length, 0);
  assert.deepEqual(res.clearedOrderIds, ['ord_1']);
});

test('Live staff order on an open table produces BOTH Bell alert and toast, while self-orders produce neither', () => {
  const openOrder = makeOrder({ id: 'ord_open', status: 'open' });
  const staffItem = makeItem({
    id: 'itm_staff',
    orderId: 'ord_open',
    orderedByName: 'Nhân viên B',
    menuItemName: 'Trà đào cam sả',
    quantity: 2,
  });
  const selfItem = makeItem({
    id: 'itm_self',
    orderId: 'ord_open',
    orderedByName: 'Chủ quán',
    menuItemName: 'Bạc xỉu',
    quantity: 1,
  });

  const res = reconcileOrderNotifications({
    orders: [openOrder],
    orderItems: [staffItem, selfItem],
    currentUserName: 'Chủ quán',
    seenItemIds: new Set(),
    existingAlerts: [],
    isInitialHydration: false,
    nowTs: BASE_TS,
  });

  assert.equal(res.nextAlerts.length, 1);
  assert.equal(res.nextAlerts[0].id, 'itm_staff');
  assert.equal(res.nextAlerts[0].read, false);
  assert.equal(res.toastItems.length, 1);
  assert.equal(res.toastItems[0].id, 'itm_staff');
  assert.ok(res.nextSeenIds.has('itm_staff'));
  assert.ok(res.nextSeenIds.has('itm_self'));
});

test('Missed active staff orders appear in Bell Center on initial hydration WITHOUT spamming pop-up toasts', () => {
  const openOrder = makeOrder({ id: 'ord_open', status: 'open' });
  const recentMissedItem = makeItem({
    id: 'itm_recent',
    orderId: 'ord_open',
    orderedByName: 'Nhân viên A',
    orderedAt: BASE_TS - 5 * 60_000, // 5 min ago
  });
  const ancientOpenItem = makeItem({
    id: 'itm_ancient',
    orderId: 'ord_open',
    orderedByName: 'Nhân viên A',
    orderedAt: BASE_TS - 24 * 60 * 60_000, // 24h ago (beyond 12h lookback)
  });

  const res = reconcileOrderNotifications({
    orders: [openOrder],
    orderItems: [recentMissedItem, ancientOpenItem],
    currentUserName: 'Chủ quán',
    seenItemIds: new Set(),
    existingAlerts: [],
    isInitialHydration: true,
    nowTs: BASE_TS,
  });

  assert.equal(res.nextAlerts.length, 1);
  assert.equal(res.nextAlerts[0].id, 'itm_recent');
  assert.equal(res.toastItems.length, 0);
});

test('Cancelling an individual item prunes its Bell alert immediately', () => {
  const openOrder = makeOrder({ id: 'ord_open', status: 'open' });
  const cancelledItem = makeItem({
    id: 'itm_1',
    orderId: 'ord_open',
    status: 'cancelled',
  });
  const existingAlert: OrderAlertNotification = {
    id: 'itm_1',
    orderId: 'ord_open',
    tableId: 'tbl_1',
    tableName: 'Bàn 1',
    orderedByName: 'Nhân viên A',
    menuItemName: 'Cà phê sữa đá',
    quantity: 1,
    note: '',
    orderedAt: BASE_TS - 10_000,
    read: false,
  };

  const res = reconcileOrderNotifications({
    orders: [openOrder],
    orderItems: [cancelledItem],
    currentUserName: 'Chủ quán',
    seenItemIds: new Set(['itm_1']),
    existingAlerts: [existingAlert],
    isInitialHydration: false,
    nowTs: BASE_TS,
  });

  assert.equal(res.nextAlerts.length, 0);
  assert.deepEqual(res.clearedOrderIds, ['ord_open']);
});

test('mapAnnouncementsToNotices filters unpublished drafts, puts pinned first, and parses bullet lines', () => {
  const announcements: SystemAnnouncement[] = [
    {
      id: 'ann_old',
      version: 'v3.2',
      title: 'Cập nhật giá sàn GrabFood',
      content: '- Hỗ trợ tự động cân giá theo % phí sàn\n• Đồng bộ hóa đơn K80 & K58',
      pinned: false,
      published: true,
      createdAt: BASE_TS - 3600_000,
      updatedAt: BASE_TS - 3600_000,
      createdByEmail: 'nhgb2605@gmail.com',
    },
    {
      id: 'ann_draft',
      version: 'v3.3',
      title: 'Bản nháp nội bộ',
      content: 'Không hiển thị cho user',
      pinned: true,
      published: false,
      createdAt: BASE_TS,
      updatedAt: BASE_TS,
      createdByEmail: 'nhgb2605@gmail.com',
    },
    {
      id: 'ann_pinned',
      version: 'Thông báo',
      title: 'Khuyến mãi gia hạn 3 tháng 199k',
      content: 'Ưu đãi đặc biệt cho chủ quán nâng cấp Master Business.',
      pinned: true,
      published: true,
      createdAt: BASE_TS - 7200_000,
      updatedAt: BASE_TS - 7200_000,
      createdByEmail: 'nhgb2605@gmail.com',
    },
  ];

  const mapped = mapAnnouncementsToNotices(announcements);
  assert.equal(mapped.length, 2);
  assert.equal(mapped[0].id, 'ann_pinned');
  assert.equal(mapped[0].pinned, true);
  assert.equal(mapped[1].id, 'ann_old');
  assert.deepEqual(mapped[1].highlights, [
    'Hỗ trợ tự động cân giá theo % phí sàn',
    'Đồng bộ hóa đơn K80 & K58',
  ]);

  const single = announcementToUpdateNotice(announcements[2]);
  assert.equal(single.version, 'Thông báo');
  assert.equal(single.highlights.length, 1);
  assert.equal(APP_UPDATE_NOTICES.length, 0);
});

test('countUnreadNotifications accurately sums unread order alerts and unread Admin announcements', () => {
  const alerts: OrderAlertNotification[] = [
    {
      id: 'a1',
      orderId: 'o1',
      tableId: 't1',
      tableName: 'Bàn 1',
      orderedByName: 'NV 1',
      menuItemName: 'Trà đào',
      quantity: 1,
      note: '',
      orderedAt: BASE_TS,
      read: false,
    },
    {
      id: 'a2',
      orderId: 'o2',
      tableId: 't2',
      tableName: 'Bàn 2',
      orderedByName: 'NV 2',
      menuItemName: 'Bạc xỉu',
      quantity: 1,
      note: '',
      orderedAt: BASE_TS,
      read: true,
    },
  ];

  const notices = mapAnnouncementsToNotices([
    {
      id: 'u1',
      version: 'v3.2',
      title: 'Bản cập nhật 1',
      content: 'Chi tiết 1',
      pinned: false,
      published: true,
      createdAt: BASE_TS,
      updatedAt: BASE_TS,
      createdByEmail: 'nhgb2605@gmail.com',
    },
    {
      id: 'u2',
      version: 'v3.3',
      title: 'Bản cập nhật 2',
      content: 'Chi tiết 2',
      pinned: true,
      published: true,
      createdAt: BASE_TS - 1000,
      updatedAt: BASE_TS - 1000,
      createdByEmail: 'nhgb2605@gmail.com',
    },
  ]);

  const countAll = countUnreadNotifications(alerts, new Set(), notices);
  assert.equal(countAll.unreadOrders, 1);
  assert.equal(countAll.unreadUpdates, 2);
  assert.equal(countAll.totalUnread, 3);

  const countReadOneUpdate = countUnreadNotifications(alerts, new Set(['u1']), notices);
  assert.equal(countReadOneUpdate.unreadUpdates, 1);
  assert.equal(countReadOneUpdate.totalUnread, 2);
});

test('formatRelativeNotificationTime formats Vietnamese relative timestamps cleanly', () => {
  assert.equal(formatRelativeNotificationTime(BASE_TS - 10_000, BASE_TS), 'Vừa xong');
  assert.equal(formatRelativeNotificationTime(BASE_TS - 5 * 60_000, BASE_TS), '5 phút trước');
  assert.equal(formatRelativeNotificationTime(BASE_TS - 2 * 3600_000, BASE_TS), '2 giờ trước');
});
