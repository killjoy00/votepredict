'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  dashboardWorkspace, workspaceActiveDestination, workspaceRoutes, switchWorkspaceHref, PRIMARY_DESTINATIONS,
} from '@/dashboard/navigation';
import styles from './command-center.module.css';

export function DashboardNavigation() {
  const pathname = usePathname() ?? '';
  const workspace = dashboardWorkspace(pathname);
  const routes = workspaceRoutes(workspace);
  const active = workspaceActiveDestination(pathname);
  return (
    <header className={styles.appHeader}>
      <a href="#dashboard-content" className={styles.skipLink}>Skip to content</a>
      <div className={styles.navInner}>
        <Link prefetch={false} href={routes.home} className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">VP</span>
          <span>VotePredict<small>Legislative research</small></span>
        </Link>
        <nav className={styles.workspaceSwitch} aria-label="State workspace">
          <Link prefetch={false} href={switchWorkspaceHref(pathname, 'minnesota')}
            aria-current={workspace === 'minnesota' ? 'true' : undefined}>Minnesota</Link>
          <Link prefetch={false} href={switchWorkspaceHref(pathname, 'texas')}
            aria-current={workspace === 'texas' ? 'true' : undefined}>Texas</Link>
        </nav>
        <nav className={styles.primaryNav} aria-label="Primary navigation">
          {PRIMARY_DESTINATIONS.map(item => (
            <Link prefetch={false} key={item.key} href={routes[item.key]}
              aria-current={active === item.key ? (pathname === routes[item.key] ? 'page' : 'location') : undefined}
              className={active === item.key ? styles.navActive : undefined}>{item.label}</Link>
          ))}
        </nav>
        {workspace === 'minnesota' ? (
          <Link prefetch={false} href={routes.newForecast} className={styles.navAction}>New forecast</Link>
        ) : (
          <span className={styles.workspaceStatus}>Setup mode</span>
        )}
      </div>
      {active === 'forecasts' && (
        <nav aria-label="Forecast navigation" className={styles.subnav}>
          <Link prefetch={false} href={routes.newForecast} aria-current={pathname === routes.newForecast ? 'page' : undefined}>Floor forecast</Link>
          <Link prefetch={false} href={routes.introduction} aria-current={pathname === routes.introduction ? 'page' : undefined}>Introduction</Link>
          <Link prefetch={false} href={routes.forecasts} aria-current={pathname === routes.forecasts ? 'page' : undefined}>Saved forecasts</Link>
        </nav>
      )}
    </header>
  );
}
