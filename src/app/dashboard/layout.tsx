import type { ReactNode } from 'react';
import { requireOwner } from '@/lib/auth/guard';
import { DashboardNavigation } from './dashboard-navigation';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  await requireOwner();
  return (
    <>
      <DashboardNavigation />
      <div id="dashboard-content" tabIndex={-1}>{children}</div>
    </>
  );
}
