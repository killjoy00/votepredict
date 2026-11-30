import Link from 'next/link';
import { recoveryToken } from '@/lib/auth/password-recovery';
import { ResetForm } from './reset-form';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Choose a new password | VotePredict', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string | string[]; error?: string | string[] }> }) {
  const query = await searchParams;
  const token = query.error ? null : recoveryToken(query.token);
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="brand-mark">VP</div>
        <p className="eyebrow">Private workspace</p>
        <h1>Choose a new password</h1>
        {token ? <><p>Use at least 12 characters. This link can only be used once.</p><ResetForm token={token} /></> : <p role="alert">This link is invalid or expired. Request a new password reset link.</p>}
        <p><Link href="/auth/forgot-password">Request a new link</Link> · <Link href="/auth/sign-in">Back to sign in</Link></p>
      </section>
    </main>
  );
}
