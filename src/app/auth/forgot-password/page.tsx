import Link from 'next/link';
import { RecoveryForm } from './recovery-form';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Reset your password | VotePredict', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };

export default function ForgotPasswordPage() {
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="brand-mark">VP</div>
        <p className="eyebrow">Private workspace</p>
        <h1>Forgot your password?</h1>
        <p>Enter your owner email. We will send a secure password reset link to that address.</p>
        <RecoveryForm />
        <p><Link href="/auth/sign-in">Back to sign in</Link></p>
      </section>
    </main>
  );
}
