import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  dashboardWorkspace, workspaceActiveDestination, workspaceRoutes, switchWorkspaceHref, texasRouteKey,
  DASHBOARD_ROUTES, TEXAS_DASHBOARD_ROUTES, PRIMARY_DESTINATIONS,
} from '../src/dashboard/navigation.js';

test('all existing Minnesota sections keep their routes and Texas has distinct equivalents', () => {
  assert.deepEqual(workspaceRoutes('minnesota'), DASHBOARD_ROUTES);
  assert.deepEqual(workspaceRoutes('texas'), TEXAS_DASHBOARD_ROUTES);
  for (const item of PRIMARY_DESTINATIONS) {
    const texas = TEXAS_DASHBOARD_ROUTES[item.key];
    assert.notEqual(texas, item.href);
    assert.equal(dashboardWorkspace(texas), 'texas');
    assert.equal(workspaceActiveDestination(texas), item.key);
    assert.equal(switchWorkspaceHref(item.href, 'texas'), texas);
    assert.equal(switchWorkspaceHref(texas, 'minnesota'), item.href);
  }
  assert.equal(dashboardWorkspace('/dashboard/texas-other'), 'minnesota');
  assert.equal(dashboardWorkspace('/dashboard/texas/'), 'texas');
});

test('switching states keeps the section but never transfers record identifiers or queries', () => {
  assert.equal(switchWorkspaceHref('/dashboard/legislators/123', 'texas'), TEXAS_DASHBOARD_ROUTES.legislators);
  assert.equal(switchWorkspaceHref('/dashboard/forecasts/abc', 'texas'), TEXAS_DASHBOARD_ROUTES.forecasts);
  assert.equal(switchWorkspaceHref('/dashboard/legislators/preseason', 'texas'), TEXAS_DASHBOARD_ROUTES.preseason);
  assert.equal(switchWorkspaceHref('/dashboard/introduction', 'texas'), TEXAS_DASHBOARD_ROUTES.introduction);
  assert.equal(switchWorkspaceHref('/dashboard/texas/forecasts/new', 'minnesota'), DASHBOARD_ROUTES.newForecast);
  assert.equal(texasRouteKey('/dashboard/texas/forecasts/abc'), undefined);
  assert.equal(texasRouteKey('/dashboard/texas/unknown'), undefined);
  assert.equal(texasRouteKey('/dashboard/texas/bills/compare'), 'billComparison');
});

test('Texas workspace is owner-protected and contains no live Minnesota or forecasting data hooks', () => {
  const page = readFileSync('src/app/dashboard/texas/[[...section]]/page.tsx', 'utf8');
  assert.match(page, /await requireOwner\(\)/);
  assert.match(page, /if \(!key\) notFound\(\)/);
  assert.match(page, /Texas forecasting is not enabled/);
  assert.doesNotMatch(page, /(?:@\/lib\/db|@\/forecasting\/|@\/legislators\/|@\/evidence\/|@\/dashboard\/command-center|\/api\/forecasts)/);
  const nav = readFileSync('src/app/dashboard/dashboard-navigation.tsx', 'utf8');
  assert.match(nav, /aria-label="State workspace"/);
  assert.match(nav, /workspace === 'minnesota' \? \(/);
});
