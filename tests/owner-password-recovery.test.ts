import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newPasswordError, recoveryEmail, recoveryToken, RECOVERY_REDIRECT } from '../src/lib/auth/password-recovery';

test('owner recovery validates and normalizes email input', () => {
  assert.equal(recoveryEmail('  Owner@Example.com '), 'owner@example.com');
  for (const bad of [null, '', 'a@b', 'foo @example.com', 'x'.repeat(255)+'@example.com']) assert.equal(recoveryEmail(bad), null);
});

test('recovery token is bounded and never accepts ambiguous URL values', () => {
  assert.equal(recoveryToken('valid-token_123'), 'valid-token_123');
  for (const bad of [null, '', ['a','b'], ' a', 'a\nb', 'a'.repeat(1025)]) assert.equal(recoveryToken(bad), null);
});

test('password bounds and confirmation are enforced server-side', () => {
  assert.equal(newPasswordError('a'.repeat(12), 'a'.repeat(12)), null);
  assert.equal(newPasswordError(' '.repeat(12)+'x', ' '.repeat(12)+'x'), null);
  assert.ok(newPasswordError('short', 'short'));
  assert.ok(newPasswordError('a'.repeat(129), 'a'.repeat(129)));
  assert.ok(newPasswordError('a'.repeat(12), 'b'.repeat(12)));
});

test('recovery destination is fixed to the production application and not request input', () => {
  const url = new URL(RECOVERY_REDIRECT);
  assert.equal(url.origin, 'https://votepredict-killjoy00s-projects.vercel.app');
  assert.equal(url.pathname, '/auth/reset-password');
  assert.equal(url.search, '');
});
