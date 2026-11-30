'use server';

import { auth } from '@/lib/auth/server';
import { getOwnerIdentity } from '@/lib/auth/owner';
import { recoveryEmail, RECOVERY_REDIRECT, RECOVERY_NOTICE } from '@/lib/auth/password-recovery';

export type RecoveryState = { message: string | null; error: string | null };

export async function requestOwnerRecovery(_previous: RecoveryState, form: FormData): Promise<RecoveryState> {
  const email = recoveryEmail(form.get('email'));
  if (!email) return { message: null, error: 'Enter a valid email address.' };

  try {
    const owner = await getOwnerIdentity();
    // Never send recovery emails to non-owner users through this workspace UI.
    if (owner && email === owner.email.trim().toLowerCase()) {
      await auth.requestPasswordReset({ email, redirectTo: RECOVERY_REDIRECT });
    }
  } catch {
    // Do not expose owner identity, provider error payloads, or reset tokens.
  }
  return { message: RECOVERY_NOTICE, error: null };
}
