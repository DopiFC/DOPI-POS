import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeliveryOrderUrl,
  buildOrderTrackUrl,
  buildTableOrderUrl,
  computeChecklistProgress,
  computeDeliveryPricing,
  generatePublicOrderId,
  isValidVietnamPhone,
  parsePublicHashRoute,
} from './posFeatureMath';
import { evaluatePromotionDiscount, resolveDeliverySettings } from './posMath';
import type { PublicVoucherSnapshot } from '../types/pos';

test('parsePublicHashRoute parses #order table, #order delivery, #track, and legacy #guest routes', () => {
  const tableUrl = buildTableOrderUrl('DOPI-1234', 'tbl_01', 'https://dopifc.github.io/DOPI-POS/docs/');
  assert.equal(tableUrl, 'https://dopifc.github.io/DOPI-POS/docs/#order?store=DOPI-1234&mode=table&table=tbl_01');
  assert.deepEqual(parsePublicHashRoute(tableUrl), {
    kind: 'order',
    store: 'DOPI-1234',
    mode: 'table',
    table: 'tbl_01',
  });

  const deliveryUrl = buildDeliveryOrderUrl('DOPI-1234', 'https://dopifc.github.io/DOPI-POS/docs/');
  assert.equal(deliveryUrl, 'https://dopifc.github.io/DOPI-POS/docs/#order?store=DOPI-1234&mode=delivery');
  assert.deepEqual(parsePublicHashRoute(deliveryUrl), {
    kind: 'order',
    store: 'DOPI-1234',
    mode: 'delivery',
  });

  const trackUrl = buildOrderTrackUrl('DOPI-1234', 'DP-261209-AB12CD', 'https://dopifc.github.io/DOPI-POS/docs/');
  assert.equal(trackUrl, 'https://dopifc.github.io/DOPI-POS/docs/#track?store=DOPI-1234&order=DP-261209-AB12CD');
  assert.deepEqual(parsePublicHashRoute(trackUrl), {
    kind: 'track',
    store: 'DOPI-1234',
    order: 'DP-261209-AB12CD',
  });

  // Backward compatibility with legacy #guest links
  assert.deepEqual(parsePublicHashRoute('#guest?store=DOPI-9999&table=ban_2'), {
    kind: 'order',
    store: 'DOPI-9999',
    mode: 'table',
    table: 'ban_2',
  });

  assert.equal(parsePublicHashRoute('#pos'), null);
  assert.equal(parsePublicHashRoute('#order?store=DOPI-1234&mode=table'), null);
});

test('isValidVietnamPhone and generatePublicOrderId enforce format & idempotency IDs', () => {
  assert.equal(isValidVietnamPhone('0901 234 567'), true);
  assert.equal(isValidVietnamPhone('0376694616'), true);
  assert.equal(isValidVietnamPhone('0868123456'), true);
  assert.equal(isValidVietnamPhone('0123456789'), false);
  assert.equal(isValidVietnamPhone('09012345'), false);

  const id = generatePublicOrderId(new Date(2026, 11, 9, 10, 0).getTime());
  assert.match(id, /^DP-261209-[A-Z0-9]{6}$/);
});

test('evaluatePromotionDiscount and computeDeliveryPricing handle freeship vouchers, threshold, and expiry', () => {
  const settings = resolveDeliverySettings({
    defaultShippingFee: 15000,
    freeshipThreshold: 150000,
    minOrderAmount: 30000,
  });

  const base = computeDeliveryPricing({
    subtotal: 90000,
    fulfillment: 'delivery',
    settings,
  });
  assert.equal(base.shippingFee, 15000);
  assert.equal(base.amountToFreeship, 60000);
  assert.equal(base.freeshipProgressPercent, 60);
  assert.equal(base.totalAmount, 105000);
  assert.equal(base.meetsMinOrder, true);

  const reachedFreeship = computeDeliveryPricing({
    subtotal: 160000,
    fulfillment: 'delivery',
    settings,
  });
  assert.equal(reachedFreeship.isFreeshipByThreshold, true);
  assert.equal(reachedFreeship.shippingFee, 0);
  assert.equal(reachedFreeship.totalAmount, 160000);

  const freeshipVoucher: PublicVoucherSnapshot = {
    id: 'v1',
    code: 'FREESHIP',
    name: 'Miễn phí giao hàng',
    discountType: 'freeship',
    discountValue: 0,
    minOrderAmount: 50000,
  };
  const withFreeshipVoucher = computeDeliveryPricing({
    subtotal: 80000,
    fulfillment: 'delivery',
    settings,
    voucher: freeshipVoucher,
  });
  assert.equal(withFreeshipVoucher.isFreeshipByVoucher, true);
  assert.equal(withFreeshipVoucher.shippingFee, 0);
  assert.equal(withFreeshipVoucher.totalAmount, 80000);

  const expiredVoucher = evaluatePromotionDiscount(
    {
      active: true,
      discountType: 'amount',
      discountValue: 10000,
      minOrderAmount: 0,
      expiresAt: Date.now() - 10_000,
    },
    100000
  );
  assert.equal(expiredVoucher.eligible, false);
  assert.match(expiredVoucher.reason || '', /hết hạn/i);

  const pickup = computeDeliveryPricing({
    subtotal: 20000,
    fulfillment: 'pickup',
    settings,
  });
  assert.equal(pickup.shippingFee, 0);
  assert.equal(pickup.meetsMinOrder, true);
});

test('computeChecklistProgress counts checked/prepared active items and excludes cancelled', () => {
  const res = computeChecklistProgress([
    { checked: true, status: 'active' },
    { checked: false, status: 'active' },
    { prepared: true, status: 'active' },
    { checked: false, status: 'cancelled' },
  ]);
  assert.equal(res.doneCount, 2);
  assert.equal(res.totalCount, 3);
  assert.equal(res.percent, 67);
});
