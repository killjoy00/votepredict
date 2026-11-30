'use client';

import { useActionState } from 'react';
import { requestOwnerRecovery, type RecoveryState } from './actions';

const initial: RecoveryState = { message: null, error: null };

export function RecoveryForm() {
  const [state, action, pending] = useActionState(requestOwnerRecovery, initial);
  return (
    <form action={action} className="auth-form">
      <label>Owner email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      {state.error && <p role="alert" className="form-error">{state.error}</p>}
      {state.message && <p role="status">{state.message}</p>}
      <button type="submit" disabled={pending || !!state.message}>{pending ? 'Requesting link…' : 'Send reset link'}</button>
    </form>
  );
}
