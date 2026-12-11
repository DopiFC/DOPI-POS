import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_BANK_CONFIG,
  buildAdminVietQrImageUrl,
  buildKeyRelayUrl,
  firestorePlanToRelayCode,
  groupUnusedKeysForRelay,
  KEY_APPROVAL_RELAY_URL,
  KEY_WAREHOUSE_PLANS,
  normalizeStockPayload,
  relayCodeToFirestorePlan,
} from './keyApprovalRelay';

test('KEY_APPROVAL_RELAY_URL and ADMIN_BANK_CONFIG match specification and generate dynamic VietQR URL', () => {
  assert.equal(KEY_APPROVAL_RELAY_URL, 'https://dopi-key-admin.dopipos.workers.dev');
  assert.equal(ADMIN_BANK_CONFIG.bankId, 'MB BANK');
  assert.equal(ADMIN_BANK_CONFIG.accountNo, '868686806456');
  assert.equal(ADMIN_BANK_CONFIG.accountName, 'NGUYEN HO GIA BAO');
  assert.equal(ADMIN_BANK_CONFIG.zaloUrl, 'https://zalo.me/0376694616');

  assert.equal(
    buildKeyRelayUrl('/api/stock'),
    'https://dopi-key-admin.dopipos.workers.dev/api/stock'
  );

  const qrUrl = buildAdminVietQrImageUrl(299000, 'DPKEY8A92C');
  assert.equal(
    qrUrl,
    'https://img.vietqr.io/image/MB%20BANK-868686806456-compact2.png?amount=299000&addInfo=DPKEY8A92C&accountName=NGUYEN%20HO%20GIA%20BAO'
  );
});

test('KEY_WAREHOUSE_PLANS maps 1T/3T/6T/1N seamlessly to Firestore 1M/3M/6M/1Y plans', () => {
  const byCode = new Map(KEY_WAREHOUSE_PLANS.map((p) => [p.code, p]));
  assert.equal(byCode.get('1T')?.priceVnd, 59000);
  assert.equal(byCode.get('3T')?.priceVnd, 299000);
  assert.equal(byCode.get('6T')?.priceVnd, 419000);
  assert.equal(byCode.get('1N')?.priceVnd, 599000);

  assert.equal(firestorePlanToRelayCode('1M'), '1T');
  assert.equal(firestorePlanToRelayCode('3M'), '3T');
  assert.equal(firestorePlanToRelayCode('6M'), '6T');
  assert.equal(firestorePlanToRelayCode('1Y'), '1N');

  assert.equal(relayCodeToFirestorePlan('1T'), '1M');
  assert.equal(relayCodeToFirestorePlan('3T'), '3M');
  assert.equal(relayCodeToFirestorePlan('6T'), '6M');
  assert.equal(relayCodeToFirestorePlan('1N'), '1Y');
});

test('groupUnusedKeysForRelay groups only unused Firestore keys into 1T/3T/6T/1N buckets', () => {
  const grouped = groupUnusedKeysForRelay([
    { code: 'DOPI-1M-AAAA-1111', planId: '1M', status: 'unused' },
    { code: 'DOPI-1M-USED-2222', planId: '1M', status: 'active' },
    { code: 'DOPI-3M-BBBB-3333', planId: '3M', status: 'unused' },
    { code: 'DOPI-6M-CCCC-4444', planId: '6M', status: 'unused' },
    { code: 'DOPI-1Y-DDDD-5555', planId: '1Y', status: 'unused' },
    { code: 'DOPI-1Y-REVK-6666', planId: '1Y', status: 'revoked' },
  ]);

  assert.deepEqual(grouped, {
    '1T': ['DOPI-1M-AAAA-1111'],
    '3T': ['DOPI-3M-BBBB-3333'],
    '6T': ['DOPI-6M-CCCC-4444'],
    '1N': ['DOPI-1Y-DDDD-5555'],
  });
});

test('normalizeStockPayload safely parses API stock objects and rejects negative values', () => {
  assert.deepEqual(normalizeStockPayload({ ok: true, stock: { '1T': 5, '3T': '2', '6T': -1, '1N': 12 } }), {
    '1T': 5,
    '3T': 2,
    '6T': 0,
    '1N': 12,
  });
  assert.deepEqual(normalizeStockPayload(null), {
    '1T': 0,
    '3T': 0,
    '6T': 0,
    '1N': 0,
  });
});
