'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { activeDestination, DASHBOARD_ROUTES, PRIMARY_DESTINATIONS } from '@/dashboard/navigation';
import styles from './command-center.module.css';

export function DashboardNavigation() {
  const pathname = usePathname();
  const active = activeDestination(pathname ?? '');
  return (
    <header className={styles.appHeader}>
      <a href="#dashboard-content" className={styles.skipLink}>Skip to content</a>
      <div className={styles.navInner}>
        <Link prefetch={false} href={DASHBOARD_ROUTES.home} className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">VP</span>
          <span>VotePredict<small>Legislative intelligence</small></span>
        </Link>
        <nav className={styles.primaryNav} aria-label="Primary navigation">
          {PRIMARY_DESTINATIONS.map(item => (
            <Link prefetch={false} key={item.key} href={item.href}
              aria-current={active === item.key ? (pathname === item.href ? 'page' : 'location') : undefined}
              className={active === item.key ? styles.navActive : undefined}>{item.label}</Link>
          ))}
        </nav>
        <Link prefetch={false} href={DASHBOARD_ROUTES.newForecast} className={styles.navAction}>New forecast</Link>
      </div>
      {active === 'forecasts' && (
        <nav aria-label="Forecast navigation" className={styles.subnav}>
          <Link prefetch={false} href={DASHBOARD_ROUTES.newForecast} aria-current={pathname === DASHBOARD_ROUTES.newForecast ? 'page' : undefined}>Current / floor</Link>
          <Link prefetch={false} href={DASHBOARD_ROUTES.introduction} aria-current={pathname === DASHBOARD_ROUTES.introduction ? 'page' : undefined}>Introduction</Link>
          <Link prefetch={false} href={DASHBOARD_ROUTES.forecasts} aria-current={pathname === DASHBOARD_ROUTES.forecasts ? 'page' : undefined}>Saved forecasts</Link>
        </nav>
      )}
    </header>
  );
}
