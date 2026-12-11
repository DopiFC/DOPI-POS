import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  },
  configurable: true,
});

test('deleteLicenseKey & deleteRevokedLicenseKeys delete only revoked keys while preserving active/unused keys', async () => {
  const { localRealtimeBackend } = await import('./localRealtimeBackend');

  const keys = await localRealtimeBackend.generateLicenseKeys({
    planId: '3M',
    quantity: 4,
    note: 'Unit test batch',
  });
  assert.equal(keys.length, 4);

  const [unusedKey, activeLikeKey, revokedOne, revokedTwo] = keys;
  await localRealtimeBackend.revokeLicenseKey(revokedOne.code);
  await localRealtimeBackend.revokeLicenseKey(revokedTwo.code);

  // Guard: non-revoked key must not be deleted by single-key delete
  await assert.rejects(
    () => localRealtimeBackend.deleteLicenseKey(unusedKey.code),
    /Đã thu hồi/
  );

  // Single revoked key delete removes only that key
  await localRealtimeBackend.deleteLicenseKey(revokedOne.code);

  let latestKeys: typeof keys = [];
  const unsub = localRealtimeBackend.subscribeAdminData((overview) => {
    latestKeys = overview.keys;
  });
  unsub();

  assert.equal(latestKeys.some((k) => k.code === revokedOne.code), false);
  assert.equal(latestKeys.some((k) => k.code === revokedTwo.code), true);
  assert.equal(latestKeys.some((k) => k.code === unusedKey.code), true);
  assert.equal(latestKeys.some((k) => k.code === activeLikeKey.code), true);

  // Bulk delete removes remaining revoked keys cleanly
  const deletedCount = await localRealtimeBackend.deleteRevokedLicenseKeys();
  assert.equal(deletedCount, 1);

  const unsub2 = localRealtimeBackend.subscribeAdminData((overview) => {
    latestKeys = overview.keys;
  });
  unsub2();

  assert.equal(latestKeys.some((k) => k.code === revokedTwo.code), false);
  assert.equal(latestKeys.length, 2);
});
