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

export function texasBillHref(session: string, billIdentifier: string) {
  return '/dashboard/texas/bills/' + encodeURIComponent(session.toUpperCase()) + '/' +
    encodeURIComponent(billIdentifier.toUpperCase().replace(/[^A-Z0-9]/g, ''));
}

export function billComparisonHref(billId: string) {
  return DASHBOARD_ROUTES.billComparison + '?bill=' + encodeURIComponent(billId);
}

/** URL scope is the workspace selection. Never infer a jurisdiction from a
 * query string or carry bill/member/forecast IDs into another workspace. */
export type DashboardWorkspace = 'minnesota' | 'texas';
export type DashboardRoute = keyof typeof DASHBOARD_ROUTES;

export const TEXAS_DASHBOARD_ROUTES: Record<DashboardRoute, string> = {
  home: '/dashboard/texas',
  legislators: '/dashboard/texas/legislators',
  preseason: '/dashboard/texas/legislators/preseason',
  gambling: '/dashboard/texas/gambling',
  billComparison: '/dashboard/texas/bills/compare',
  forecasts: '/dashboard/texas/forecasts',
  newForecast: '/dashboard/texas/forecasts/new',
  introduction: '/dashboard/texas/introduction',
  operations: '/dashboard/texas/operations',
};

export function dashboardWorkspace(pathname: string): DashboardWorkspace {
  return inRoute(pathname, TEXAS_DASHBOARD_ROUTES.home) ? 'texas' : 'minnesota';
}

export function workspaceRoutes(workspace: DashboardWorkspace): Record<DashboardRoute, string> {
  return workspace === 'texas' ? TEXAS_DASHBOARD_ROUTES : DASHBOARD_ROUTES;
}

export function texasRouteKey(pathname: string): DashboardRoute | undefined {
  const path = pathname.replace(/\/$/, '');
  return (Object.keys(TEXAS_DASHBOARD_ROUTES) as DashboardRoute[])
    .find(key => TEXAS_DASHBOARD_ROUTES[key] === path);
}

export function workspaceActiveDestination(pathname: string): Destination | undefined {
  if (dashboardWorkspace(pathname) === 'minnesota') return activeDestination(pathname);
  const path = pathname.replace(/\/$/, '');
  const exact = texasRouteKey(path);
  if (exact) return activeDestination(DASHBOARD_ROUTES[exact]);
  if (inRoute(path, TEXAS_DASHBOARD_ROUTES.introduction)) return 'forecasts';
  const matched = PRIMARY_DESTINATIONS.find((item) => {
    const txHref = TEXAS_DASHBOARD_ROUTES[item.key];
    return item.key === 'home' ? path === txHref : inRoute(path, txHref);
  });
  return matched?.key;
}

export function switchWorkspaceHref(pathname: string, target: DashboardWorkspace): string {
  const current = dashboardWorkspace(pathname);
  const path = pathname.replace(/\/$/, '');
  const currentRoutes = workspaceRoutes(current);
  const targetRoutes = workspaceRoutes(target);
  const exact = (Object.keys(currentRoutes) as DashboardRoute[]).find(key => currentRoutes[key] === path);
  if (exact) return targetRoutes[exact];
  // Never carry a Minnesota or Texas detail identifier into the other state.
  return targetRoutes[workspaceActiveDestination(path) ?? 'home'];
}
