import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTelegramOrderNotificationPayload,
  buildTelegramRelayUrl,
  formatTelegramUsername,
  getTelegramBannerDismissKey,
  normalizeTelegramDeepLink,
  TELEGRAM_RELAY_URL,
} from './telegramNotify';

test('buildTelegramRelayUrl strips duplicate slashes cleanly while keeping public relay base', () => {
  assert.equal(TELEGRAM_RELAY_URL, 'https://dopi-pos-notify.dopipos.workers.dev/');
  assert.equal(
    buildTelegramRelayUrl('/api/status?storeId=store_1'),
    'https://dopi-pos-notify.dopipos.workers.dev/api/status?storeId=store_1'
  );
  assert.equal(
    buildTelegramRelayUrl('api/notify-order'),
    'https://dopi-pos-notify.dopipos.workers.dev/api/notify-order'
  );
});

test('normalizeTelegramDeepLink strips accidental @ in t.me bot path and rejects invalid URLs', () => {
  assert.equal(
    normalizeTelegramDeepLink('https://t.me/@dopipos_notify_bot?start=tk_abc'),
    'https://t.me/dopipos_notify_bot?start=tk_abc'
  );
  assert.equal(
    normalizeTelegramDeepLink('https://t.me/dopipos_notify_bot?start=tk_abc'),
    'https://t.me/dopipos_notify_bot?start=tk_abc'
  );
  assert.equal(normalizeTelegramDeepLink('javascript:alert(1)'), '');
});

test('formatTelegramUsername normalizes @ prefix', () => {
  assert.equal(formatTelegramUsername('dopipos_user'), '@dopipos_user');
  assert.equal(formatTelegramUsername('@@dopipos_user'), '@dopipos_user');
  assert.equal(formatTelegramUsername('  '), '');
});

test('getTelegramBannerDismissKey scopes dismissal per storeId', () => {
  assert.equal(getTelegramBannerDismissKey('store_abc'), 'dopi_tg_banner_dismissed_store_abc');
});

test('buildTelegramOrderNotificationPayload handles delivery, pickup, and table QR modes accurately', () => {
  const deliveryPayload = buildTelegramOrderNotificationPayload({
    storeId: 'store_1',
    storeName: 'DOPI Coffee',
    orderId: 'DP-261211-ABC123',
    mode: 'delivery',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0912345678',
    fulfillment: 'delivery',
    address: '28 Nguyễn Huệ, Q1',
    paymentMethod: 'vietqr',
    items: [
      {
        menuItemName: 'Cà phê sữa đá',
        quantity: 2,
        size: 'L',
        sugar: '70%',
        ice: 'Ít đá',
        toppings: [{ id: 't1', name: 'Thạch cà phê', price: 7000 }],
        note: 'Bỏ ống hút',
        isDrink: true,
      },
      {
        menuItemName: 'Bánh croissant',
        quantity: 1,
        size: 'M',
        sugar: 'Không áp dụng',
        ice: 'Không áp dụng',
        toppings: [],
        note: 'Hâm nóng',
        isDrink: false,
      },
    ],
    note: 'Giao giờ trưa',
    total: 125000,
    appUrl: 'https://dopifc.github.io/DOPI-POS/',
  });

  assert.deepEqual(deliveryPayload, {
    storeId: 'store_1',
    storeName: 'DOPI Coffee',
    orderId: 'DP-261211-ABC123',
    mode: 'delivery',
    tableName: '',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0912345678',
    address: '28 Nguyễn Huệ, Q1',
    paymentMethod: 'Chuyển khoản VietQR',
    items: [
      {
        name: 'Cà phê sữa đá',
        qty: 2,
        note: 'Size L, Đường 70%, Đá Ít đá, Topping: Thạch cà phê, Bỏ ống hút',
      },
      {
        name: 'Bánh croissant',
        qty: 1,
        note: 'Hâm nóng',
      },
    ],
    note: 'Giao giờ trưa',
    total: 125000,
    appUrl: 'https://dopifc.github.io/DOPI-POS/',
  });

  const pickupPayload = buildTelegramOrderNotificationPayload({
    storeId: 'store_1',
    storeName: 'DOPI Coffee',
    orderId: 'DP-261211-XYZ999',
    mode: 'delivery',
    customerName: 'Trần B',
    customerPhone: '0987654321',
    fulfillment: 'pickup',
    address: 'Nên bị bỏ qua',
    paymentMethod: 'cod',
    items: [],
    total: 45000,
    appUrl: 'https://dopifc.github.io/DOPI-POS/',
  });
  assert.equal(pickupPayload.address, 'Tự đến lấy tại quán');
  assert.equal(pickupPayload.paymentMethod, 'Tiền mặt (COD)');

  const tablePayload = buildTelegramOrderNotificationPayload({
    storeId: 'store_1',
    storeName: 'DOPI Coffee',
    orderId: 'DP-261211-TBL001',
    mode: 'table',
    tableName: 'Bàn 03',
    fulfillment: 'table',
    paymentMethod: 'cod',
    items: [],
    total: 50000,
    appUrl: 'https://dopifc.github.io/DOPI-POS/',
  });
  assert.equal(tablePayload.mode, 'table');
  assert.equal(tablePayload.tableName, 'Bàn 03');
  assert.equal(tablePayload.customerName, 'Khách lẻ');
  assert.equal(tablePayload.address, '');
});
