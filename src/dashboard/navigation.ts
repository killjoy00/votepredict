export const DASHBOARD_ROUTES = {
  home: '/dashboard',
  legislators: '/dashboard/legislators',
  preseason: '/dashboard/legislators/preseason',
  gambling: '/dashboard/gambling',
  billComparison: '/dashboard/bills/compare',
  forecasts: '/dashboard/forecasts',
  newForecast: '/dashboard/forecasts/new',
  introduction: '/dashboard/introduction',
  operations: '/dashboard/operations',
} as const;

export const PRIMARY_DESTINATIONS = [
  { key: 'home', label: 'Home', href: DASHBOARD_ROUTES.home },
  { key: 'legislators', label: 'Legislators', href: DASHBOARD_ROUTES.legislators },
  { key: 'gambling', label: 'Gambling', href: DASHBOARD_ROUTES.gambling },
  { key: 'billComparison', label: 'Bill comparison', href: DASHBOARD_ROUTES.billComparison },
  { key: 'forecasts', label: 'Forecasts', href: DASHBOARD_ROUTES.forecasts },
  { key: 'operations', label: 'Operations', href: DASHBOARD_ROUTES.operations },
] as const;
export type Destination = (typeof PRIMARY_DESTINATIONS)[number]['key'];

function inRoute(path: string, root: string) {
  return path === root || path.startsWith(root + '/');
}

export function activeDestination(pathname: string): Destination | undefined {
  const path = pathname.replace(/\/$/, '');
  if (inRoute(path, DASHBOARD_ROUTES.introduction)) return 'forecasts';
  return PRIMARY_DESTINATIONS.find(item => item.key === 'home'
    ? path === item.href
    : inRoute(path, item.href))?.key;
}

export function billComparisonHref(billId: string) {
  return DASHBOARD_ROUTES.billComparison + '?bill=' + encodeURIComponent(billId);
}
