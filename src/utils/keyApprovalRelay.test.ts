import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_BANK_CONFIG,
  analyzeAndGroupUnusedKeys,
  buildAdminVietQrImageUrl,
  buildKeyRelayUrl,
  extractIssuedKeyFromOrderPayload,
  extractKeyCode,
  fetchKeyOrderStatus,
  firestorePlanToRelayCode,
  groupUnusedKeysForRelay,
  isUnusedLicenseKey,
  KEY_APPROVAL_RELAY_URL,
  KEY_ORDER_POLL_INTERVAL_MS,
  KEY_ORDER_POLL_TIMEOUT_MS,
  KEY_WAREHOUSE_PLANS,
  normalizeStockPayload,
  relayCodeToFirestorePlan,
  resolveKeyPlanCode,
  syncKeysToWarehouse,
} from './keyApprovalRelay';

test('KEY_APPROVAL_RELAY_URL and ADMIN_BANK_CONFIG match specification and generate dynamic VietQR URL', () => {
  assert.equal(KEY_APPROVAL_RELAY_URL, 'https://dopi-key-admin.dopipos.workers.dev');
  assert.equal(KEY_APPROVAL_RELAY_URL.endsWith('/'), false);
  assert.equal(ADMIN_BANK_CONFIG.bankId, 'MB BANK');
  assert.equal(ADMIN_BANK_CONFIG.accountNo, '868686806456');
  assert.equal(ADMIN_BANK_CONFIG.accountName, 'NGUYEN HO GIA BAO');
  assert.equal(ADMIN_BANK_CONFIG.zaloUrl, 'https://zalo.me/0376694616');

  assert.equal(
    buildKeyRelayUrl('/api/stock'),
    'https://dopi-key-admin.dopipos.workers.dev/api/stock'
  );

  const qrUrl = buildAdminVietQrImageUrl(150000, 'DPKEY8A92C');
  assert.equal(
    qrUrl,
    'https://img.vietqr.io/image/MB%20BANK-868686806456-compact2.png?amount=150000&addInfo=DPKEY8A92C&accountName=NGUYEN%20HO%20GIA%20BAO'
  );
});

test('KEY_WAREHOUSE_PLANS maps 1T/3T/6T/1N seamlessly to Firestore 1M/3M/6M/1Y plans', () => {
  const byCode = new Map(KEY_WAREHOUSE_PLANS.map((p) => [p.code, p]));
  assert.equal(byCode.get('1T')?.priceVnd, 59000);
  assert.equal(byCode.get('3T')?.priceVnd, 150000);
  assert.equal(byCode.get('6T')?.priceVnd, 300000);
  assert.equal(byCode.get('1N')?.priceVnd, 600000);

  assert.equal(firestorePlanToRelayCode('1M'), '1T');
  assert.equal(firestorePlanToRelayCode('3M'), '3T');
  assert.equal(firestorePlanToRelayCode('6M'), '6T');
  assert.equal(firestorePlanToRelayCode('1Y'), '1N');

  assert.equal(relayCodeToFirestorePlan('1T'), '1M');
  assert.equal(relayCodeToFirestorePlan('3T'), '3M');
  assert.equal(relayCodeToFirestorePlan('6T'), '6M');
  assert.equal(relayCodeToFirestorePlan('1N'), '1Y');
});

test('extractKeyCode and isUnusedLicenseKey handle code/key/licenseKey/id and legacy used markers', () => {
  assert.equal(extractKeyCode({ code: '  KEY-1  ' }), 'KEY-1');
  assert.equal(extractKeyCode({ key: 'KEY-2' }), 'KEY-2');
  assert.equal(extractKeyCode({ licenseKey: 'KEY-3' }), 'KEY-3');
  assert.equal(extractKeyCode({ id: 'DOC-ID-4' }), 'DOC-ID-4');
  assert.equal(extractKeyCode({}), '');
  assert.equal(extractKeyCode(null), '');

  assert.equal(isUnusedLicenseKey({ code: 'K1', status: 'unused' }), true);
  assert.equal(isUnusedLicenseKey({ id: 'K2', used: false }), true);
  assert.equal(isUnusedLicenseKey({ code: 'K3', used: true }), false);
  assert.equal(isUnusedLicenseKey({ code: 'K4', status: 'used' }), false);
  assert.equal(isUnusedLicenseKey({ code: 'K5', status: 'active' }), false);
  assert.equal(isUnusedLicenseKey({ code: 'K6', usedBy: 'user@dopi.vn' }), false);
  assert.equal(isUnusedLicenseKey({ code: 'K7', activatedBy: 'uid-1' }), false);
});

test('resolveKeyPlanCode accurately normalizes plan names, days, months, prices, and key prefixes', () => {
  assert.equal(resolveKeyPlanCode({ planCode: '1T' }), '1T');
  assert.equal(resolveKeyPlanCode({ planId: '3M' }), '3T');
  assert.equal(resolveKeyPlanCode({ plan: '6 tháng' }), '6T');
  assert.equal(resolveKeyPlanCode({ package: '1 năm' }), '1N');
  assert.equal(resolveKeyPlanCode({ planName: 'Master 12 tháng' }), '1N');
  assert.equal(resolveKeyPlanCode({ days: 30 }), '1T');
  assert.equal(resolveKeyPlanCode({ durationDays: 90 }), '3T');
  assert.equal(resolveKeyPlanCode({ duration: 180 }), '6T');
  assert.equal(resolveKeyPlanCode({ days: 365 }), '1N');
  assert.equal(resolveKeyPlanCode({ months: 1 }), '1T');
  assert.equal(resolveKeyPlanCode({ months: 3 }), '3T');
  assert.equal(resolveKeyPlanCode({ months: 6 }), '6T');
  assert.equal(resolveKeyPlanCode({ months: 12 }), '1N');
  assert.equal(resolveKeyPlanCode({ price: 59000 }), '1T');
  assert.equal(resolveKeyPlanCode({ priceVnd: 150000 }), '3T');
  assert.equal(resolveKeyPlanCode({ price: '150.000đ' }), '3T');
  assert.equal(resolveKeyPlanCode({ price: 300000 }), '6T');
  assert.equal(resolveKeyPlanCode({ priceVnd: 600000 }), '1N');
  // Legacy prices continue resolving cleanly for backward compatibility
  assert.equal(resolveKeyPlanCode({ priceVnd: 299000 }), '3T');
  assert.equal(resolveKeyPlanCode({ price: '59.000 đ' }), '1T');
  assert.equal(resolveKeyPlanCode({ price_vnd: '419,000' }), '6T');
  assert.equal(resolveKeyPlanCode({ priceVnd: 599000 }), '1N');
  assert.equal(resolveKeyPlanCode({ keyCode: 'DOPI-3M-ABCD-9999' }), '3T');
  assert.equal(resolveKeyPlanCode({ plan_code: '6T' }), '6T');
  assert.equal(resolveKeyPlanCode({ code: 'CUSTOM-UNKNOWN' }), null);
  assert.equal(isUnusedLicenseKey({ keyCode: 'K8', isUsed: true }), false);
});

test('groupUnusedKeysForRelay & analyzeAndGroupUnusedKeys support legacy schemas and flag unmatched keys', () => {
  const grouped = groupUnusedKeysForRelay([
    { code: 'DOPI-1M-AAAA-1111', planId: '1M', status: 'unused' },
    { code: 'DOPI-1M-USED-2222', planId: '1M', status: 'active' },
    { id: 'LEGACY-3M-3333', days: 90, used: false },
    { key: 'LEGACY-6M-4444', months: 6 },
    { licenseKey: 'LEGACY-1Y-5555', price: 599000 },
    { code: 'DOPI-1Y-REVK-6666', planId: '1Y', status: 'revoked' },
  ]);

  assert.deepEqual(grouped, {
    '1T': ['DOPI-1M-AAAA-1111'],
    '3T': ['LEGACY-3M-3333'],
    '6T': ['LEGACY-6M-4444'],
    '1N': ['LEGACY-1Y-5555'],
  });

  const unmatchedAnalysis = analyzeAndGroupUnusedKeys([
    { id: 'WEIRD-KEY-1', used: false },
    { id: 'WEIRD-KEY-2', used: false },
  ]);
  assert.equal(unmatchedAnalysis.unusedCount, 2);
  assert.equal(unmatchedAnalysis.matchedCount, 0);
  assert.equal(unmatchedAnalysis.unmatchedKeys.length, 2);
  assert.deepEqual(unmatchedAnalysis.sampleUnusedKey, { id: 'WEIRD-KEY-1', used: false });
});

test('normalizeStockPayload safely parses stock, counts, and array buckets while rejecting negative values', () => {
  assert.deepEqual(normalizeStockPayload({ ok: true, stock: { '1T': 5, '3T': '2', '6T': -1, '1N': 12 } }), {
    '1T': 5,
    '3T': 2,
    '6T': 0,
    '1N': 12,
  });
  assert.deepEqual(normalizeStockPayload({ counts: { '1M': 1, '3M': 4, '6M': 0, '1Y': 7 } }), {
    '1T': 1,
    '3T': 4,
    '6T': 0,
    '1N': 7,
  });
  assert.deepEqual(normalizeStockPayload(null), {
    '1T': 0,
    '3T': 0,
    '6T': 0,
    '1N': 0,
  });
});

test('syncKeysToWarehouse returns stock directly from response and throws HTTP status + data.error on failure', async () => {
  const originalFetch = globalThis.fetch;
  try {
    await assert.rejects(
      () => syncKeysToWarehouse({ pin: 'mật khẩu', mode: 'replace', keys: { '1T': ['A'] } }),
      /ASCII/
    );

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ ok: true, synced: 22, stock: { '1T': 5, '3T': 10, '6T': 4, '1N': 3 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const okRes = await syncKeysToWarehouse({
      pin: '1234',
      mode: 'replace',
      keys: { '1T': ['A'], '3T': ['B'] },
    });
    assert.deepEqual(okRes.stock, { '1T': 5, '3T': 10, '6T': 4, '1N': 3 });
    assert.equal(okRes.syncedCount, 22);
    assert.equal(okRes.httpStatus, 200);

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ ok: false, error: 'Sai mã PIN Kho Key (ADMIN_PIN)' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    await assert.rejects(
      () => syncKeysToWarehouse({ pin: 'wrong', mode: 'replace', keys: { '1T': ['A'] } }),
      /HTTP 401: Sai mã PIN Kho Key \(ADMIN_PIN\)/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchKeyOrderStatus enforces anti-cache _t + no-store, logs [KEY_POLL], and extracts licenseKey/key/code', async () => {
  assert.equal(KEY_ORDER_POLL_INTERVAL_MS, 4000);
  assert.equal(KEY_ORDER_POLL_TIMEOUT_MS, 15 * 60 * 1000);

  assert.equal(extractIssuedKeyFromOrderPayload({ status: 'approved', licenseKey: 'DOPI-1M-AAAA-1111' }), 'DOPI-1M-AAAA-1111');
  assert.equal(extractIssuedKeyFromOrderPayload({ status: 'approved', key: 'DOPI-3M-BBBB-2222' }), 'DOPI-3M-BBBB-2222');
  assert.equal(extractIssuedKeyFromOrderPayload({ status: 'approved', code: 'DOPI-6M-CCCC-3333' }), 'DOPI-6M-CCCC-3333');
  assert.equal(
    extractIssuedKeyFromOrderPayload({ status: 'approved', order: { code: 'DOPI-1Y-DDDD-4444' } }),
    'DOPI-1Y-DDDD-4444'
  );

  const originalFetch = globalThis.fetch;
  const originalConsoleLog = console.log;
  const loggedPayloads: unknown[][] = [];
  let requestedUrl = '';
  let requestedInit: RequestInit | undefined;

  try {
    console.log = (...args: unknown[]) => {
      loggedPayloads.push(args);
    };
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrl = String(input);
      requestedInit = init;
      return new Response(
        JSON.stringify({ ok: true, status: 'approved', code: 'DOPI-3M-FAST-9999', planCode: '3T' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await fetchKeyOrderStatus('DPKEY8A92C');
    assert.match(requestedUrl, /^https:\/\/dopi-key-admin\.dopipos\.workers\.dev\/api\/orders\/status\?orderId=DPKEY8A92C&_t=\d+$/);
    assert.equal(requestedInit?.cache, 'no-store');
    assert.equal(result.status, 'approved');
    assert.equal(result.licenseKey, 'DOPI-3M-FAST-9999');
    assert.equal(result.planCode, '3T');
    assert.equal(loggedPayloads.some((args) => args[0] === '[KEY_POLL]'), true);
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalConsoleLog;
  }
});
