// Only this verified production origin is allowed as the recovery callback.
export const RECOVERY_REDIRECT = 'https://votepredict-killjoy00s-projects.vercel.app/auth/reset-password';
export const RECOVERY_NOTICE = 'If that address belongs to the owner account, check its inbox for a password reset link. If no email arrives, check spam and try again later.';

export function recoveryEmail(input: FormDataEntryValue | null): string | null {
  if (typeof input !== 'string') return null;
  const email = input.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function recoveryToken(input: unknown): string | null {
  // Let Neon validate the actual token; reject malformed and unbounded inputs here.
  return typeof input === 'string' && input.length > 0 && input.length <= 1024 && !/\s/.test(input) ? input : null;
}

export function newPasswordError(password: unknown, confirm: unknown): string | null {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    return 'Choose a password between 12 and 128 characters.';
  }
  if (password !== confirm) return 'The passwords do not match.';
  return null;
}
