import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateCacheUsageMb,
  resolveCameraMicSupport,
  summarizeSystemChecks,
  validatePasswordChange,
} from './systemCheckHelpers';

test('validatePasswordChange enforces length and matching confirmation', () => {
  assert.equal(validatePasswordChange('').valid, false);
  assert.equal(validatePasswordChange('12345').valid, false);
  assert.equal(validatePasswordChange('secret99', 'different').valid, false);
  assert.equal(validatePasswordChange('secret99', 'secret99').valid, true);
  assert.equal(validatePasswordChange('secret99').valid, true);
});

test('estimateCacheUsageMb calculates MB cleanly with non-zero floor for populated caches', () => {
  assert.equal(estimateCacheUsageMb([]), 0);
  const mb = estimateCacheUsageMb([{ key: 'sl_cache', value: 'x'.repeat(1200) }], 256 * 1024);
  assert.ok(mb >= 0.2);
});

test('resolveCameraMicSupport accurately classifies browser hardware/permission states', () => {
  assert.equal(
    resolveCameraMicSupport({ hasMediaDevices: true, cameraPermission: 'granted', micPermission: 'granted' }).status,
    'pass'
  );
  assert.equal(
    resolveCameraMicSupport({ hasMediaDevices: true, cameraPermission: 'prompt', micPermission: 'prompt' }).status,
    'pass'
  );
  assert.equal(
    resolveCameraMicSupport({ hasMediaDevices: true, cameraPermission: 'denied' }).status,
    'warn'
  );
  assert.equal(resolveCameraMicSupport({ hasMediaDevices: false }).status, 'warn');
});

test('summarizeSystemChecks aggregates passed counts accurately', () => {
  const healthy = summarizeSystemChecks([
    { id: 'storage', label: 'Storage', status: 'pass', detail: 'OK' },
    { id: 'media', label: 'Camera/Mic', status: 'pass', detail: 'OK' },
    { id: 'feed', label: 'Feed', status: 'pass', detail: 'OK' },
    { id: 'auth', label: 'Auth', status: 'pass', detail: 'OK' },
  ]);
  assert.equal(healthy.allHealthy, true);
  assert.equal(healthy.passedCount, 4);

  const partial = summarizeSystemChecks([
    { id: 'storage', label: 'Storage', status: 'pass', detail: 'OK' },
    { id: 'media', label: 'Camera/Mic', status: 'warn', detail: 'Prompt' },
  ]);
  assert.equal(partial.allHealthy, false);
  assert.equal(partial.label, '1/2 checks ready');
});
