import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pod } from '../api/k8s';
import {
  ApiObjects,
  CONTROL_PLANE_ENV,
  controlPlaneOnly,
  daemonSet,
  daysAgo,
  kubeVipContainer,
  lease,
  mixedInstall,
  PATHS,
  service,
  SERVICES_ENV,
  servicesOnly,
  withoutKubeVip,
} from '../test/fixtures';
import { ApiFailures, contrastRatio, fakeApi, renderPage, rowValue } from '../test/harness';
import ConfigPage from './ConfigPage';
import NodesPage from './NodesPage';
import OverviewPage from './OverviewPage';
import ServicesPage from './ServicesPage';

/** Renders a page and waits until it has loaded. */
async function open(Page: React.ComponentType, objects: ApiObjects, failures?: ApiFailures) {
  const api = fakeApi(objects, failures);
  renderPage(<Page />);
  await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
  return api;
}

/** The section of the page with the given title. */
function section(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: title });
  let element: HTMLElement | null = heading;
  while (element && !element.querySelector('dl, table')) element = element.parentElement;
  if (!element) throw new Error(`The section "${title}" is empty`);
  return element;
}

/** The visible cell texts of the table row with the given link. */
function cellsOf(link: string, container: HTMLElement = document.body): (string | null)[] {
  const row = within(container).getAllByRole('link', { name: link })[0].closest('tr')!;
  return within(row)
    .getAllByRole('cell')
    .map(cell => cell.textContent);
}

const ALL_PAGES = [
  { name: 'Overview', Page: OverviewPage },
  { name: 'Services', Page: ServicesPage },
  { name: 'Nodes', Page: NodesPage },
  { name: 'Configuration', Page: ConfigPage },
];

describe.each(ALL_PAGES)('$name page', ({ Page }) => {
  it('says so when there is no kube-vip', async () => {
    await open(Page, withoutKubeVip);
    expect(screen.getByRole('heading', { name: 'kube-vip was not found' })).toBeInTheDocument();
  });

  it('does not claim kube-vip is missing when it could not look', async () => {
    await open(Page, controlPlaneOnly, { [PATHS.daemonSets]: 403, [PATHS.pods()]: 403 });
    expect(screen.queryByText('kube-vip was not found')).not.toBeInTheDocument();
    expect(rowValue('daemonsets')).toHaveTextContent(/No permission.*list daemonsets/);
    expect(rowValue('pods')).toHaveTextContent(/No permission.*list pods/);
  });
});

describe('Overview', () => {
  it('describes a Helm installation that only balances the control plane', async () => {
    await open(OverviewPage, controlPlaneOnly);
    const kubeVip = section('kube-vip');
    expect(rowValue('Status', kubeVip)).toHaveTextContent('Healthy 3 of 3 ready');
    expect(rowValue('Version', kubeVip)).toHaveTextContent('v1.3.1');
    expect(rowValue('Mode', kubeVip)).toHaveTextContent('ARP');
    expect(rowValue('Control plane address', kubeVip)).toHaveTextContent('192.0.2.10');
    expect(rowValue('Control plane leader', kubeVip)).toHaveTextContent('node-1');
    expect(rowValue('Service load balancing', kubeVip)).toHaveTextContent('Off');
    expect(within(kubeVip).queryByText('Services leader')).not.toBeInTheDocument();
    expect(cellsOf('kube-vip-1', kubeVip).slice(0, 4)).toEqual([
      'kube-vip-1',
      'node-2',
      'Running',
      '0',
    ]);
    expect(screen.queryByText(/Services handled by kube-vip/)).not.toBeInTheDocument();
    expect(screen.queryByText('coredns-abc12')).not.toBeInTheDocument();
  });

  it('describes the manifest installation with its Services and cloud provider', async () => {
    await open(OverviewPage, servicesOnly);
    expect(rowValue('Services leader', section('kube-vip-ds'))).toHaveTextContent('node-2');
    expect(cellsOf('web', section('Services handled by kube-vip (3)'))).toContain('192.0.2.20');
    const provider = section('Cloud provider');
    expect(rowValue('Status', provider)).toHaveTextContent('Healthy 1 of 1 ready');
    expect(rowValue('Address pools', provider)).toHaveTextContent('3');
  });

  it('shows static pods and a DaemonSet elsewhere as two installations', async () => {
    await open(OverviewPage, mixedInstall);
    const statics = section('Static pods in kube-system');
    expect(rowValue('Runs as', statics)).toHaveTextContent('Static pods');
    expect(rowValue('Version', statics)).toHaveTextContent('v0.9.2');
    expect(rowValue('Control plane leader', statics)).toHaveTextContent('node-3');
    const edge = section('edge-vip');
    expect(rowValue('Runs as', edge)).toHaveTextContent('DaemonSet edge-vip in network');
    expect(rowValue('Services leader', edge)).toHaveTextContent('node-1');
  });

  it('shows no leader when the lease has expired', async () => {
    await open(OverviewPage, {
      ...controlPlaneOnly,
      [PATHS.leases()]: [lease('plndr-cp-lock', 'node-1', { renewed: daysAgo(1) })],
    });
    expect(rowValue('Control plane leader')).toHaveTextContent('—');
  });

  it('shows a degraded installation that elects a leader per Service', async () => {
    const container = kubeVipContainer({ svc_enable: 'true', svc_election: 'true' });
    await open(OverviewPage, {
      ...servicesOnly,
      [PATHS.daemonSets]: [daemonSet('kube-vip-ds', container, { ready: 1 })],
      [PATHS.leases('apps')]: [],
    });
    const kubeVip = section('kube-vip-ds');
    expect(rowValue('Status', kubeVip)).toHaveTextContent('Degraded 1 of 3 ready');
    expect(rowValue('Mode', kubeVip)).toHaveTextContent('None set');
    expect(rowValue('Services leader', kubeVip)).toHaveTextContent('Elected per Service');
  });

  it('keeps what loaded when one list fails', async () => {
    await open(OverviewPage, controlPlaneOnly, { [PATHS.leases()]: 500 });
    expect(rowValue('leases')).toHaveTextContent(/Error.*HTTP 500/);
    expect(rowValue('Status', section('kube-vip'))).toHaveTextContent('Healthy');
  });

  it('links to the pages of Headlamp', async () => {
    await open(OverviewPage, controlPlaneOnly);
    const href = (name: string) => screen.getAllByRole('link', { name })[0].getAttribute('href');
    expect(href('kube-vip')).toBe('/c/test-cluster/daemonsets/kube-system/kube-vip');
    expect(href('kube-vip-0')).toBe('/c/test-cluster/pods/kube-system/kube-vip-0');
    expect(href('node-1')).toBe('/c/test-cluster/nodes/node-1');
  });

  it('only asks for the pods and leases it needs', async () => {
    const { requests } = await open(OverviewPage, controlPlaneOnly);
    expect(requests).not.toContain('/api/v1/pods');
    expect(requests).not.toContain('/apis/coordination.k8s.io/v1/leases');
  });
});

describe('Services', () => {
  it('leaves out Services that another load balancer handles', async () => {
    await open(ServicesPage, controlPlaneOnly);
    expect(rowValue('Status', section('Services handled by kube-vip (0)'))).toHaveTextContent(
      /turned off/
    );
    const others = section('Other LoadBalancer Services (1)');
    expect(cellsOf('gateway', others)).toContain(
      'Service load balancing is turned off in kube-vip'
    );
    expect(screen.queryByText('internal')).not.toBeInTheDocument();
  });

  it('shows the address in use and warns about one that was only requested', async () => {
    await open(ServicesPage, servicesOnly);
    const handled = section('Services handled by kube-vip (3)');
    expect(cellsOf('web', handled).slice(0, 5)).toEqual([
      'web',
      'apps',
      '192.0.2.20',
      '443/TCP',
      'node-2',
    ]);
    expect(cellsOf('moved', handled)[2]).toBe('192.0.2.21 Requested 192.0.2.99');
    expect(cellsOf('waiting', handled)[2]).toBe('Pending');
  });

  it('gives the reason for each Service it does not handle', async () => {
    await open(ServicesPage, servicesOnly);
    const others = section('Other LoadBalancer Services (2)');
    expect(cellsOf('skipped', others)).toContain('Has the annotation kube-vip.io/ignore');
    expect(cellsOf('other-class', others)).toContain('Uses the load balancer class example.com/lb');
  });

  it('does not say Services are off when only some of kube-vip could be loaded', async () => {
    await open(
      ServicesPage,
      { ...mixedInstall, [PATHS.services]: controlPlaneOnly[PATHS.services] },
      { [PATHS.daemonSets]: 403 }
    );
    expect(rowValue('daemonsets')).toHaveTextContent(/No permission/);
    expect(cellsOf('gateway')[3]).toMatch(/^Unknown/);
    expect(screen.queryByText(/turned off/)).not.toBeInTheDocument();
  });

  it('says when there are no Services', async () => {
    await open(ServicesPage, { ...servicesOnly, [PATHS.services]: [] });
    expect(screen.getByText(/No Service of type LoadBalancer/)).toBeInTheDocument();
  });

  it('reports a failed list instead of an empty one', async () => {
    await open(ServicesPage, servicesOnly, { [PATHS.services]: 403 });
    expect(rowValue('services')).toHaveTextContent(/do not have permission to list services/);
    expect(screen.queryByText(/Services handled by kube-vip/)).not.toBeInTheDocument();
  });
});

describe('Nodes', () => {
  it('shows where kube-vip runs, who leads and what is announced', async () => {
    const labelled = structuredClone(servicesOnly);
    const [, , third] = labelled[PATHS.nodes];
    third.metadata.labels!['kube-vip.io/has-ip'] = '192.0.2.77';
    await open(NodesPage, labelled);
    expect(cellsOf('node-2').slice(0, 7)).toEqual([
      'node-2',
      'Control plane',
      '198.51.100.2',
      'Ready, cordoned',
      'kube-vip-ds-1 Running',
      'Services',
      '192.0.2.20',
    ]);
    expect(cellsOf('node-3')).toContain('192.0.2.77');
    expect(cellsOf('node-4').slice(1, 7)).toEqual([
      'Worker',
      '198.51.100.4',
      'Ready',
      '—',
      '—',
      '—',
    ]);
  });

  it('does not call the holder of an unused lease a leader', async () => {
    await open(NodesPage, controlPlaneOnly);
    expect(cellsOf('node-1').slice(5, 7)).toEqual(['Control plane', '192.0.2.10']);
    expect(cellsOf('node-3')[5]).toBe('—');
  });
});

describe('Configuration', () => {
  it('shows the settings, address pools and leases', async () => {
    await open(ConfigPage, servicesOnly);
    const settings = section('Settings of kube-vip-ds');
    expect(rowValue('ARP mode', settings)).toHaveTextContent('On');
    expect(rowValue('Control plane load balancing', settings)).toHaveTextContent('Off');

    const pools = section('Address pools');
    expect(rowValue('ConfigMap', pools)).toHaveTextContent('kubevip in kube-system');
    expect(rowValue('search-order', pools)).toHaveTextContent('desc');
    const rows = within(pools)
      .getAllByRole('row')
      .slice(1)
      .map(row => within(row).getAllByRole('cell')[0].textContent);
    expect(rows).toEqual(['All namespaces', 'apps', 'dhcp']);
  });

  it('marks a lease nobody uses', async () => {
    await open(ConfigPage, controlPlaneOnly);
    const leases = section('Leader election');
    expect(cellsOf('plndr-cp-lock', leases).slice(2, 4)).toEqual(['Control plane', 'node-1']);
    expect(cellsOf('plndr-svcs-lock', leases).slice(2, 4)).toEqual(['Not in use', '—']);
    expect(within(leases).queryByText('kube-scheduler')).not.toBeInTheDocument();
  });

  it('never shows BGP passwords', async () => {
    const container = kubeVipContainer(
      { bgp_peers: '198.51.100.1:65000:s3cret:false', bgp_peerpass: 's3cret' },
      { envFrom: [{ secretRef: { name: 'bgp' } }] }
    );
    await open(ConfigPage, {
      ...withoutKubeVip,
      [PATHS.daemonSets]: [daemonSet('kube-vip', container)],
    });
    expect(rowValue('BGP peers')).toHaveTextContent('198.51.100.1:65000:********:false');
    expect(rowValue('BGP peer password')).toHaveTextContent('Hidden');
    expect(rowValue('Also set by')).toHaveTextContent('Secret bgp');
    expect(document.body).not.toHaveTextContent('s3cret');
  });

  it('says when the cloud provider has no pools', async () => {
    await open(ConfigPage, { ...servicesOnly, [PATHS.configMaps()]: [] });
    expect(screen.getByText('No address pools are set.')).toBeInTheDocument();
  });

  it('flags a lease in use that has expired', async () => {
    await open(ConfigPage, {
      ...controlPlaneOnly,
      [PATHS.leases()]: [lease('plndr-cp-lock', 'node-1', { renewed: daysAgo(1) })],
    });
    expect(cellsOf('plndr-cp-lock')[3]).toBe('Expired');
  });
});

describe('ages', () => {
  beforeEach(() => {
    // Under test, Headlamp shows the same age for every date.
    vi.stubEnv('UNDER_TEST', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  const secondsAgo = (seconds: number) => daysAgo(seconds / (24 * 3600));

  it('follows a change of leader without reloading the page', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = await open(ConfigPage, {
      ...controlPlaneOnly,
      [PATHS.leases()]: [lease('plndr-cp-lock', 'node-1', { renewed: secondsAgo(40) })],
    });
    expect(cellsOf('plndr-cp-lock')[3]).toMatch(/Renewal overdue.*node-1/);
    expect(cellsOf('plndr-cp-lock')[5]).toMatch(/^4\ds/);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      api.objects = {
        ...controlPlaneOnly,
        [PATHS.leases()]: [lease('plndr-cp-lock', 'node-2', { renewed: secondsAgo(-5) })],
      };
      await vi.advanceTimersByTimeAsync(6_000);
    });
    expect(cellsOf('plndr-cp-lock')[3]).toBe('node-2');
    expect(cellsOf('plndr-cp-lock')[5]).toMatch(/^\ds/);
  });

  it('rechecks an unchanged lease on successful polls and stops crediting its old holder', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = await open(ConfigPage, {
      ...controlPlaneOnly,
      [PATHS.leases()]: [lease('plndr-cp-lock', 'node-1', { duration: 5, renewed: secondsAgo(0) })],
    });
    expect(cellsOf('plndr-cp-lock')[3]).toBe('node-1');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    expect(cellsOf('plndr-cp-lock')[3]).toMatch(/Renewal overdue.*node-1/);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(70_000);
    });
    expect(api.requests.filter(path => path === PATHS.leases()).length).toBeGreaterThan(2);
    expect(cellsOf('plndr-cp-lock')[3]).toBe('Expired');
  });

  it('does not expire cached evidence while polling is paused, then rechecks on focus', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = await open(ConfigPage, {
      ...controlPlaneOnly,
      [PATHS.leases()]: [lease('plndr-cp-lock', 'node-1', { duration: 5 })],
    });
    const polls = () => api.requests.filter(path => path === PATHS.leases()).length;
    const start = polls();
    try {
      focusManager.setFocused(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(90_000);
      });
      expect(polls()).toBe(start);
      expect(cellsOf('plndr-cp-lock')[3]).toBe('node-1');
      await act(async () => {
        focusManager.setFocused(true);
        await vi.advanceTimersByTimeAsync(11_000);
      });
      expect(polls()).toBeGreaterThan(start);
      expect(cellsOf('plndr-cp-lock')[3]).toBe('Expired');
    } finally {
      focusManager.setFocused(undefined);
    }
  });

  it('keeps the age of each pod when the table is sorted', async () => {
    const pods = (controlPlaneOnly[PATHS.pods()] as Pod[]).filter(({ metadata }) =>
      metadata.name.startsWith('kube-vip')
    );
    await open(OverviewPage, {
      ...controlPlaneOnly,
      [PATHS.pods()]: pods.map((pod, index) => ({
        ...pod,
        metadata: { ...pod.metadata, creationTimestamp: daysAgo(index + 1) },
      })),
    });
    const ages = () => pods.map(({ metadata }) => cellsOf(metadata.name).at(-1));
    const names = () =>
      screen.getAllByRole('link', { name: /^kube-vip-\d$/ }).map(a => a.textContent);
    const [before, order] = [ages(), names()];
    expect(new Set(before).size).toBe(pods.length);

    for (let clicks = 0; clicks < 2; clicks++) {
      const header = screen.getByRole('columnheader', { name: /^Pod/ });
      fireEvent.click(within(header).getByRole('button'));
    }
    expect(names()).not.toEqual(order);
    expect(ages()).toEqual(before);
  });
});

describe.each(['light', 'dark'] as const)('in the %s theme', mode => {
  it('has readable text', async () => {
    fakeApi(servicesOnly);
    renderPage(<OverviewPage />, { mode });
    const link = (await screen.findAllByRole('link', { name: 'web' }))[0];
    const background = mode === 'dark' ? 'rgb(31, 31, 31)' : 'rgb(255, 255, 255)';
    expect(contrastRatio(getComputedStyle(link).color, background)).toBeGreaterThan(4.5);
  });
});

describe('leadership and partial reads', () => {
  function twoControllers() {
    return {
      ...withoutKubeVip,
      [PATHS.daemonSets]: [
        daemonSet('one', kubeVipContainer(CONTROL_PLANE_ENV)),
        daemonSet(
          'two',
          kubeVipContainer({ ...CONTROL_PLANE_ENV, address: '192.0.2.11', vip_leasename: 'second' })
        ),
      ],
      [PATHS.leases()]: [lease('second', 'node-2'), lease('plndr-cp-lock', 'node-1')],
    };
  }
  it('matches each Overview section by installation', async () => {
    await open(OverviewPage, twoControllers());
    expect(rowValue('Control plane leader', section('one'))).toHaveTextContent('node-1');
    expect(rowValue('Control plane leader', section('two'))).toHaveTextContent('node-2');
  });
  it('never substitutes another installation when the first lock is missing', async () => {
    await open(OverviewPage, {
      ...twoControllers(),
      [PATHS.leases()]: [lease('second', 'node-2')],
    });
    expect(rowValue('Control plane leader', section('one'))).toHaveTextContent('—');
    expect(rowValue('Control plane leader', section('two'))).toHaveTextContent('node-2');
  });
  it('does not confirm an old Service annotation or label after a leader change', async () => {
    const cluster = structuredClone(servicesOnly);
    cluster[PATHS.nodes][1].metadata.labels!['kube-vip.io/has-ip'] = '192.0.2.20';
    cluster[PATHS.leases()] = [lease('plndr-svcs-lock', 'node-1')];
    await open(NodesPage, cluster);
    expect(cellsOf('node-2')[6]).toBe('—');
    expect(cellsOf('node-1')[6]).toBe('—');
  });
  it('uses the on-demand lock rather than the global holder to confirm a Service VIP', async () => {
    const cluster = structuredClone(servicesOnly);
    cluster[PATHS.daemonSets] = [
      daemonSet(
        'kube-vip-ds',
        kubeVipContainer({ ...SERVICES_ENV, per_service_election_on_demand: 'true' })
      ),
    ];
    cluster[PATHS.services] = [
      service('web', {
        addresses: ['192.0.2.20'],
        annotations: {
          'kube-vip.io/forcePerServiceElection': 'true',
          'kube-vip.io/vipHost': 'node-1',
        },
      }),
    ];
    cluster[PATHS.leases('apps')] = [lease('kubevip-web', 'node-1', { namespace: 'apps' })];
    await open(NodesPage, cluster);
    expect(cellsOf('node-1').slice(5, 7)).toEqual(['Service apps/web', '192.0.2.20']);
    expect(cellsOf('node-2').slice(5, 7)).toEqual(['Services', '—']);
  });
  it('ignores a stale label after a renewal stops', async () => {
    const stale = structuredClone(controlPlaneOnly);
    stale[PATHS.nodes][0].metadata.labels!['kube-vip.io/has-ip'] = '192.0.2.10';
    stale[PATHS.leases()] = [
      lease('plndr-cp-lock', 'node-1', { duration: 5, renewed: daysAgo(30 / 86400) }),
    ];
    await open(NodesPage, stale);
    expect(cellsOf('node-1').slice(5, 7)).toEqual(['—', '—']);
  });
  it('shows a control-plane IPv6 address only once with a matching encoded label', async () => {
    const cluster = structuredClone(controlPlaneOnly);
    cluster[PATHS.daemonSets] = [
      daemonSet('kube-vip', kubeVipContainer({ ...CONTROL_PLANE_ENV, address: '2001:db8::10' })),
    ];
    cluster[PATHS.nodes][0].metadata.labels!['kube-vip.io/has-ip'] =
      '20010db8000000000000000000000010';
    await open(NodesPage, cluster);
    expect(cellsOf('node-1')[6]).toBe('2001:db8::10');
  });
  it('attributes only the address of each held lock', async () => {
    await open(NodesPage, twoControllers());
    expect(cellsOf('node-1')[6]).toBe('192.0.2.10');
    expect(cellsOf('node-2')[6]).toBe('192.0.2.11');
  });
  it('loads only the lists needed for Services', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = await open(ServicesPage, servicesOnly);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(21_000);
      });
      expect(new Set(api.requests)).toEqual(
        new Set([PATHS.daemonSets, PATHS.pods(), PATHS.services])
      );
    } finally {
      vi.useRealTimers();
    }
  });
  it('does not treat a missing pool permission as a zero count', async () => {
    await open(OverviewPage, servicesOnly, { [PATHS.configMaps()]: 403 });
    expect(rowValue('Address pools')).toHaveTextContent('Unavailable');
  });
  it('keeps configuration when the Service and pool lists fail', async () => {
    await open(ConfigPage, servicesOnly, { [PATHS.services]: 403, [PATHS.configMaps()]: 403 });
    expect(rowValue('services')).toHaveTextContent('No permission');
    expect(rowValue('Status')).toHaveTextContent('Unavailable');
    expect(rowValue('ARP mode')).toHaveTextContent('On');
  });
  it('names each forbidden namespace and preserves readable leases', async () => {
    const objects = {
      ...servicesOnly,
      [PATHS.daemonSets]: [
        daemonSet('kube-vip-ds', kubeVipContainer({ ...SERVICES_ENV, svc_election: 'true' })),
      ],
      [PATHS.services]: ['left', 'right'].map(namespace => service('api', { namespace })),
    };
    await open(ConfigPage, objects, { [PATHS.leases('left')]: 403, [PATHS.leases('right')]: 403 });
    const errors = section('Some data could not be loaded');
    expect(errors).toHaveTextContent('namespace left');
    expect(errors).toHaveTextContent('namespace right');
    expect(cellsOf('plndr-svcs-lock')[2]).toBe('Not in use');
  });
  it('does not call an external switch off', async () => {
    const external = kubeVipContainer(
      {},
      {
        env: [
          { name: 'svc_enable', valueFrom: { configMapKeyRef: { name: 'flags', key: 'svc' } } },
        ],
      }
    );
    await open(ServicesPage, {
      ...withoutKubeVip,
      [PATHS.daemonSets]: [daemonSet('external', external)],
      [PATHS.services]: [service('web')],
    });
    expect(document.body).not.toHaveTextContent('turned off');
    expect(cellsOf('web')[3]).toMatch(/Unknown/);
  });
});
