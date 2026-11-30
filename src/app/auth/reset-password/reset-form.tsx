'use client';

import { useActionState } from 'react';
import { resetOwnerPassword, type ResetState } from './actions';

const initial: ResetState = { error: null };

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetOwnerPassword, initial);
  return (
    <form action={action} className="auth-form">
      <input type="hidden" name="token" value={token} />
      <label>New password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
      <label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
      {state.error && <p role="alert" className="form-error">{state.error}</p>}
      <button type="submit" disabled={pending}>{pending ? 'Updating password…' : 'Set new password'}</button>
    </form>
  );
}
