'use server';

import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth/server';
import { newPasswordError, recoveryToken } from '@/lib/auth/password-recovery';

export type ResetState = { error: string | null };

export async function resetOwnerPassword(_previous: ResetState, form: FormData): Promise<ResetState> {
  const token = recoveryToken(form.get('token'));
  if (!token) return { error: 'This link is invalid or expired. Request a new reset link.' };
  const password = form.get('password');
  const error = newPasswordError(password, form.get('confirmPassword'));
  if (error || typeof password !== 'string') return { error: error ?? 'Choose a valid password.' };

  try {
    const result = await auth.resetPassword({ token, newPassword: password });
    if (result.error) return { error: 'Could not reset the password. The link may be expired or already used. Request a new link.' };
  } catch {
    return { error: 'Password reset could not be completed. Please try again or request a new link.' };
  }
  redirect('/auth/sign-in?reset=success');
}
