import test from 'node:test';
import assert from 'node:assert/strict';
import { normPhone, noonlightPlan, sameKey, newId } from '../src/lib.js';

test('phone numbers', () => {
  assert.equal(normPhone('(404) 555-0123'), '+14045550123');
  assert.equal(normPhone('1 404 555 0123'), '+14045550123');
  assert.equal(normPhone('+44 20 7946 0958'), '+442079460958');
  assert.equal(normPhone('12'), '');
  assert.equal(normPhone(''), '');
});

test('live dispatch never turns on by accident', () => {
  assert.equal(noonlightPlan({}).mode, 'off');
  assert.equal(noonlightPlan({ NOONLIGHT_SANDBOX_TOKEN: 's' }).mode, 'sandbox');
  assert.equal(noonlightPlan({ NOONLIGHT_MODE: 'live', NOONLIGHT_LIVE_TOKEN: 'l', NOONLIGHT_SANDBOX_TOKEN: 's' }).mode, 'sandbox');
  assert.equal(noonlightPlan({ NOONLIGHT_MODE: 'live', LIVE_DISPATCH: 'yes', NOONLIGHT_SANDBOX_TOKEN: 's' }).mode, 'sandbox');
  assert.equal(noonlightPlan({ NOONLIGHT_MODE: 'live', LIVE_DISPATCH: 'yes', NOONLIGHT_LIVE_TOKEN: 'l' }).mode, 'live');
  assert.equal(noonlightPlan({ NOONLIGHT_MODE: 'off', NOONLIGHT_SANDBOX_TOKEN: 's' }).mode, 'off');
});

test('keys and ids', () => {
  assert.ok(sameKey('abc', 'abc'));
  assert.ok(!sameKey('abc', 'abd'));
  assert.ok(!sameKey('', ''));
  assert.match(newId(), /^[A-Za-z0-9]{14}$/);
});
