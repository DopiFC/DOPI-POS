import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeSyncError,
  extractOptionalRuleCollection,
  formatSyncErrorMessage,
  isPermissionErrorText,
} from './syncErrors';

test('extractOptionalRuleCollection detects only the 3 new optional feature collections', () => {
  assert.equal(extractOptionalRuleCollection('stores/store_123/qr_orders'), 'qr_orders');
  assert.equal(extractOptionalRuleCollection('stores/store_123/time_logs'), 'time_logs');
  assert.equal(extractOptionalRuleCollection('stores/store_123/fixed_costs'), 'fixed_costs');
  assert.equal(extractOptionalRuleCollection('stores/store_123/orders'), null);
  assert.equal(extractOptionalRuleCollection('stores/store_123/menu'), null);
  assert.equal(extractOptionalRuleCollection(null), null);
});

test('isPermissionErrorText matches Firebase permission error formats', () => {
  assert.equal(isPermissionErrorText('Missing or insufficient permissions.'), true);
  assert.equal(isPermissionErrorText('FirebaseError: [code=permission-denied]'), true);
  assert.equal(isPermissionErrorText('Network timeout'), false);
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
