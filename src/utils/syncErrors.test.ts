import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeSyncError,
  extractOptionalRuleCollection,
  formatSyncErrorMessage,
  isPermissionError,
  isPermissionErrorText,
  mapFirebaseWritePermissionError,
} from './syncErrors';

test('extractOptionalRuleCollection detects only the 3 new optional feature collections', () => {
  assert.equal(extractOptionalRuleCollection('stores/store_123/qr_orders'), 'qr_orders');
  assert.equal(extractOptionalRuleCollection('stores/store_123/time_logs'), 'time_logs');
  assert.equal(extractOptionalRuleCollection('stores/store_123/fixed_costs'), 'fixed_costs');
  assert.equal(extractOptionalRuleCollection('stores/store_123/orders'), null);
  assert.equal(extractOptionalRuleCollection('stores/store_123/menu'), null);
  assert.equal(extractOptionalRuleCollection(null), null);
});

test('isPermissionErrorText and isPermissionError match Firebase permission error formats', () => {
  assert.equal(isPermissionErrorText('Missing or insufficient permissions.'), true);
  assert.equal(isPermissionErrorText('FirebaseError: [code=permission-denied]'), true);
  assert.equal(isPermissionErrorText('Network timeout'), false);
  assert.equal(isPermissionError({ code: 'permission-denied', message: 'Denied' }), true);
  assert.equal(isPermissionError(new Error('Missing or insufficient permissions.')), true);
  assert.equal(isPermissionError(new Error('Unavailable')), false);
});

test('describeSyncError treats permission-denied on new collections as warning with rules publish instructions', () => {
  const payload = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    path: 'stores/store_abc/qr_orders',
    operationType: 'list',
  });
  const res = describeSyncError(payload);
  assert.equal(res.severity, 'warning');
  assert.equal(res.isOptionalRulesMissing, true);
  assert.equal(res.path, 'stores/store_abc/qr_orders');
  assert.equal(res.dedupeKey, 'optional_rules:qr_orders');
  assert.match(res.message, /firestore\.rules/i);
  assert.match(res.message, /Đơn QR tại bàn/);
  assert.doesNotMatch(res.message, /đăng nhập lại/i);
});

test('describeSyncError distinguishes time_logs and fixed_costs permission denials', () => {
  const timeLogsRes = describeSyncError(
    JSON.stringify({ error: 'permission-denied', path: 'stores/s1/time_logs' })
  );
  assert.equal(timeLogsRes.severity, 'warning');
  assert.equal(timeLogsRes.dedupeKey, 'optional_rules:time_logs');
  assert.match(timeLogsRes.message, /Chấm công/);

  const fixedCostsRes = describeSyncError(
    JSON.stringify({ error: 'Missing or insufficient permissions.', path: 'stores/s1/fixed_costs' })
  );
  assert.equal(fixedCostsRes.severity, 'warning');
  assert.equal(fixedCostsRes.dedupeKey, 'optional_rules:fixed_costs');
  assert.match(fixedCostsRes.message, /Chi phí cố định/);
});

test('describeSyncError treats permission-denied on core store collections as core auth error with path hint', () => {
  const payload = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    path: 'stores/store_abc/orders',
    operationType: 'list',
  });
  const res = describeSyncError(payload);
  assert.equal(res.severity, 'error');
  assert.equal(res.isOptionalRulesMissing, false);
  assert.equal(res.dedupeKey, 'core_permission:stores/store_abc/orders');
  assert.match(res.message, /stores\/store_abc\/orders/);
  assert.match(res.message, /đăng nhập lại/i);
});

test('formatSyncErrorMessage preserves non-permission error fallback', () => {
  const payload = JSON.stringify({ error: 'Failed to connect', path: 'stores/s1/orders' });
  assert.equal(formatSyncErrorMessage(payload), 'Failed to connect');
  assert.equal(formatSyncErrorMessage('Lỗi kết nối mạng'), 'Lỗi kết nối mạng');
});

test('mapFirebaseWritePermissionError translates raw permission-denied into clear Vietnamese instructions', () => {
  const qrErr = mapFirebaseWritePermissionError(
    new Error('Missing or insufficient permissions.'),
    'qr_order',
    'ai-studio-dopipos-db'
  );
  assert.match(qrErr.message, /firestore\.rules/);
  assert.match(qrErr.message, /ai-studio-dopipos-db/);

  const timeErr = mapFirebaseWritePermissionError(
    { code: 'permission-denied', message: 'Missing permissions' },
    'time_log',
    'ai-studio-dopipos-db'
  );
  assert.match(timeErr.message, /time_logs/);

  const opexErr = mapFirebaseWritePermissionError(
    new Error('permission-denied'),
    'fixed_cost',
    'ai-studio-dopipos-db'
  );
  assert.match(opexErr.message, /fixed_costs/);

  const guestErr = mapFirebaseWritePermissionError(
    new Error('Missing or insufficient permissions.'),
    'guest_menu',
    'ai-studio-dopipos-db'
  );
  assert.match(guestErr.message, /thực đơn (bàn|công khai)/);

  const pubOrdErr = mapFirebaseWritePermissionError(
    new Error('permission-denied'),
    'public_order',
    'ai-studio-dopipos-db'
  );
  assert.match(pubOrdErr.message, /firestore\.rules/);

  const nonPerm = mapFirebaseWritePermissionError(new Error('Món đã hết hàng'), 'qr_order');
  assert.equal(nonPerm.message, 'Món đã hết hàng');
});
