import { screen, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiObjects, controlPlaneOnly, PATHS, service, servicesOnly } from './test/fixtures';
import { ApiFailures, fakeApi, renderInHeadlamp, rowValue } from './test/harness';

interface Route {
  path: string;
  name: string;
  sidebar: string;
  component: React.ComponentType;
}

type Section = (props: { resource: unknown }) => React.ReactElement | null;

const registered = vi.hoisted(() => ({
  routes: [] as unknown[],
  entries: [] as { name: string; parent: string | null; url: string }[],
  sections: [] as unknown[],
}));

vi.mock('@kinvolk/headlamp-plugin/lib', async importOriginal => ({
  ...(await importOriginal<object>()),
  registerRoute: (route: unknown) => registered.routes.push(route),
  registerSidebarEntry: (entry: (typeof registered.entries)[number]) =>
    registered.entries.push(entry),
  registerDetailsViewSection: (section: unknown) => registered.sections.push(section),
}));

beforeAll(async () => {
  await import('./index');
});

describe('registration', () => {
  it('has a sidebar entry for every route, with a readable tab title', () => {
    const routes = registered.routes as Route[];
    expect(routes.map(({ name }) => name)).toEqual([
      'kube-vip Overview',
      'kube-vip Services',
      'kube-vip Nodes',
      'kube-vip Configuration',
    ]);
    for (const { path, sidebar } of routes) {
      expect(registered.entries).toContainEqual(
        expect.objectContaining({ name: sidebar, parent: 'kube-vip', url: path })
      );
    }
  });

  it('gives each page its data', async () => {
    fakeApi(controlPlaneOnly);
    const { component: Overview } = (registered.routes as Route[])[0];
    renderInHeadlamp(<Overview />);
    expect(await screen.findByText('Healthy')).toBeInTheDocument();
  });
});

describe('section on the Service page', () => {
  function renderSection(resource: unknown, objects: ApiObjects, failures?: ApiFailures) {
    const api = fakeApi(objects, failures);
    const section = (registered.sections[0] as Section)({ resource });
    if (section) renderInHeadlamp(section);
    return { ...api, section };
  }

  const web = servicesOnly[PATHS.services][0];

  it('shows how kube-vip handles the Service', async () => {
    // Headlamp passes an instance of its own class.
    const { requests } = renderSection({ kind: 'Service', jsonData: web }, servicesOnly);
    expect(await screen.findByRole('heading', { name: 'kube-vip' })).toBeInTheDocument();
    expect(rowValue('Address')).toHaveTextContent('192.0.2.20');
    expect(screen.getByRole('link', { name: 'node-2' })).toBeInTheDocument();
    expect(new Set(requests)).toEqual(new Set([PATHS.daemonSets, PATHS.pods()]));
  });

  it('explains why kube-vip ignores a Service made for it', async () => {
    renderSection(
      service('skipped', { annotations: { 'kube-vip.io/ignore': 'true' } }),
      servicesOnly
    );
    expect(await screen.findByText(/^No\. Has the annotation/)).toBeInTheDocument();
  });

  it('does not guess when kube-vip could not be loaded', async () => {
    renderSection(web, servicesOnly, { [PATHS.daemonSets]: 403, [PATHS.pods()]: 403 });
    expect(await screen.findByText(/^Unknown, because/)).toBeInTheDocument();
  });

  it('stays away from Services of another load balancer', async () => {
    const { requests } = renderSection(service('gateway'), controlPlaneOnly);
    await waitFor(() => expect(requests).toContain(PATHS.pods()));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('is not added to other resources', () => {
    const clusterIP = service('internal', { spec: { type: 'ClusterIP' } });
    expect(renderSection(clusterIP, servicesOnly).section).toBeNull();
    expect(renderSection({ kind: 'Pod' }, servicesOnly).section).toBeNull();
    expect(renderSection(null, servicesOnly).section).toBeNull();
  });
});
