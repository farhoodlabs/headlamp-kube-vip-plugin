import { describe, expect, it } from 'vitest';
import {
  cloudProvider,
  daemonSet,
  kubeVipContainer,
  lease,
  pod,
  service,
  SERVICES_ENV,
} from '../test/fixtures';
import { findCloudProvider, findInstallations, health, Installation } from './installations';
import { imageVersion, podState } from './k8s';
import { describeLeases, leaseNamespaces } from './leases';
import { parsePools } from './pools';
import { describeService, whyNotHandled } from './services';

function installationsWith(...envs: Record<string, string>[]): Installation[] {
  return findInstallations(
    envs.map((env, index) => daemonSet(`vip-${index}`, kubeVipContainer(env))),
    []
  );
}

describe('findInstallations', () => {
  it.each([
    'ghcr.io/kube-vip/kube-vip:v1.3.1',
    'ghcr.io/kube-vip/kube-vip-iptables:v0.8.0',
    'plndr/kube-vip:0.3.8',
    'registry.example.com:5000/mirror/kube-vip@sha256:0123',
    'kube-vip',
  ])('recognises the image %s', image => {
    expect(findInstallations([daemonSet('any', kubeVipContainer({}, { image }))], [])).toHaveLength(
      1
    );
  });

  it.each(['ghcr.io/kube-vip/kube-vip-cloud-provider:v0.0.12', 'example.com/kube-vip/other', ''])(
    'does not mistake the image %s for kube-vip',
    image => {
      expect(findInstallations([daemonSet('any', kubeVipContainer({}, { image }))], [])).toEqual(
        []
      );
    }
  );

  it('still finds the pods of a DaemonSet that could not be listed', () => {
    const container = kubeVipContainer(SERVICES_ENV);
    const found = findInstallations(
      [],
      [pod('a-1', container, { owner: 'a' }), pod('a-2', container, { owner: 'a', ready: false })]
    );
    expect(found).toMatchObject([{ kind: 'DaemonSet', name: 'a', desired: 2, ready: 1 }]);
  });
});

describe('findCloudProvider', () => {
  it('reads where the address pools are from the environment', () => {
    const provider = cloudProvider({ KUBEVIP_NAMESPACE: 'network', KUBEVIP_CONFIG_MAP: 'pools' });
    expect(findCloudProvider([provider])).toMatchObject({
      version: 'v0.0.12',
      configMap: { namespace: 'network', name: 'pools' },
    });
  });

  it('falls back to the default ConfigMap', () => {
    expect(findCloudProvider([cloudProvider()])?.configMap).toEqual({
      namespace: 'kube-system',
      name: 'kubevip',
    });
    expect(findCloudProvider([])).toBeNull();
  });
});

describe('whyNotHandled', () => {
  const plain = service('web');
  const own = service('web', { spec: { loadBalancerClass: 'kube-vip.io/kube-vip-class' } });
  const other = service('web', { spec: { loadBalancerClass: 'example.com/lb' } });
  const services = { svc_enable: 'true' };

  it.each([
    ['any Service by default', plain, services, null],
    ['its own class', own, services, null],
    ['another class', other, services, /class example\.com\/lb/],
    ['a class it was given', other, { ...services, lb_class_name: 'example.com/lb' }, null],
    ['no class when it needs one', plain, { ...services, lb_class_only: 'true' }, /Does not use/],
    [
      'no class without the legacy handling',
      plain,
      { ...services, lb_class_legacy_handling: 'false' },
      /Does not use/,
    ],
    ['its namespace', plain, { ...services, svc_namespace: 'apps' }, null],
    ['another namespace', plain, { ...services, svc_namespace: 'web' }, /only watches/],
    ['Services when they are off', plain, { cp_enable: 'true' }, /turned off/],
  ])('decides about %s', (_, item, env, reason) => {
    const result = whyNotHandled(item, installationsWith(env));
    if (reason) expect(result).toMatch(reason);
    else expect(result).toBeNull();
  });

  it('needs only one installation to handle the Service', () => {
    expect(whyNotHandled(plain, installationsWith({ cp_enable: 'true' }, services))).toBeNull();
  });

  it('gives the reason of the installation that handles Services at all', () => {
    expect(whyNotHandled(other, installationsWith({ cp_enable: 'true' }, services))).toMatch(
      /class example/
    );
  });

  it('does not guess when kube-vip is missing or could not be loaded', () => {
    expect(whyNotHandled(plain, [])).toMatch(/not found/);
    expect(whyNotHandled(plain, [], false)).toMatch(/Unknown/);
    expect(whyNotHandled(plain, installationsWith({ cp_enable: 'true' }), false)).toMatch(
      /Unknown/
    );
    expect(whyNotHandled(plain, installationsWith(services), false)).toBeNull();
  });
});

describe('describeService', () => {
  it('prefers the assigned address and reports requested ones that are missing', () => {
    const item = service('web', {
      addresses: ['192.0.2.1'],
      annotations: { 'kube-vip.io/loadbalancerIPs': '192.0.2.1, 192.0.2.2' },
    });
    expect(describeService(item, [])).toMatchObject({
      assigned: ['192.0.2.1'],
      missing: ['192.0.2.2'],
    });
  });

  it('accepts host names, the legacy field and DHCP', () => {
    const named = service('web', { spec: { loadBalancerIP: '192.0.2.3' } });
    named.status = { loadBalancer: { ingress: [{ hostname: 'lb.example.com' }, {}] } };
    expect(describeService(named, [])).toMatchObject({
      assigned: ['lb.example.com'],
      missing: ['192.0.2.3'],
    });
    const dhcp = service('web', { annotations: { 'kube-vip.io/loadbalancerIPs': '0.0.0.0' } });
    expect(describeService(dhcp, []).missing).toEqual([]);
  });
});

describe('describeLeases', () => {
  const now = Date.now();

  it('names no leader for a lease that is no longer renewed', () => {
    const installations = installationsWith({ cp_enable: 'true' });
    const renewed = (seconds: number) =>
      lease('plndr-cp-lock', 'node-1', { renewed: new Date(now - seconds * 1000).toISOString() });
    const leaderAfter = (seconds: number) =>
      describeLeases([renewed(seconds)], installations, [], now)[0].leader;
    expect(leaderAfter(3)).toBe('node-1');
    // The clocks of the cluster and the browser can differ.
    expect(leaderAfter(-30)).toBe('node-1');
    expect(leaderAfter(30)).toBe('node-1');
    expect(leaderAfter(120)).toBeUndefined();
  });

  it('ignores a lease without a holder', () => {
    const unheld = lease('plndr-cp-lock', '');
    const [info] = describeLeases([unheld], installationsWith({ cp_enable: 'true' }), [], now);
    expect(info).toMatchObject({ role: 'Control plane', leader: undefined });
  });

  it('finds renamed leases, also in another namespace', () => {
    const installations = installationsWith({
      cp_enable: 'true',
      vip_leasename: 'locks/api',
      svc_enable: 'true',
      svc_leasename: 'lb',
    });
    expect(leaseNamespaces(installations, [])).toEqual(['kube-system', 'locks']);
    const leases = [lease('api', 'node-1', { namespace: 'locks' }), lease('lb', 'node-2')];
    expect(describeLeases(leases, installations, [], now).map(({ role }) => role)).toEqual([
      'Control plane',
      'Services',
    ]);
  });

  it('looks for the leases of Services that elect their own leader', () => {
    const installations = installationsWith({ svc_enable: 'true', svc_election: 'true' });
    const services = [
      service('web'),
      service('api', { annotations: { 'kube-vip.io/leaseName': 'shared/lease' } }),
      service('skipped', { namespace: 'skip', annotations: { 'kube-vip.io/ignore': 'true' } }),
    ].map(item => describeService(item, installations));
    expect(leaseNamespaces(installations, services)).toEqual(['apps', 'kube-system', 'shared']);
    const leases = [
      lease('kubevip-web', 'node-1', { namespace: 'apps' }),
      lease('lease', 'node-2', { namespace: 'shared' }),
      lease('unrelated', 'node-2', { namespace: 'apps' }),
    ];
    expect(describeLeases(leases, installations, services, now)).toMatchObject([
      { role: 'Service apps/web', leader: 'node-1' },
      { role: 'Service apps/api', leader: 'node-2' },
    ]);
  });

  it('looks in kube-system without an installation', () => {
    expect(leaseNamespaces([], [])).toEqual(['kube-system']);
  });
});

describe('parsePools', () => {
  it('tells global pools from those of a namespace', () => {
    expect(
      parsePools({
        'range-team-a': '192.0.2.1-192.0.2.9, 192.0.2.20-192.0.2.29',
        'cidr-global': '192.0.2.128/26',
        'cidr-dhcp': '0.0.0.0/32',
        'interface-global': 'eth1',
      })
    ).toEqual({
      pools: [
        { namespace: null, kind: 'CIDR', addresses: '192.0.2.128/26' },
        { namespace: 'dhcp', kind: 'CIDR', addresses: 'From DHCP' },
        {
          namespace: 'team-a',
          kind: 'Range',
          addresses: '192.0.2.1-192.0.2.9, 192.0.2.20-192.0.2.29',
        },
      ],
      options: [{ name: 'interface-global', value: 'eth1' }],
    });
    expect(parsePools(undefined)).toEqual({ pools: [], options: [] });
  });
});

describe('small helpers', () => {
  it.each([
    [3, 3, 'Healthy'],
    [3, 1, 'Degraded'],
    [3, 0, 'Not ready'],
    [0, 0, 'No pods scheduled'],
  ])('with %i desired and %i ready says %s', (desired, ready, text) => {
    expect(health({ desired, ready }).text).toBe(text);
  });

  it('shows the version of an image', () => {
    expect(imageVersion('example.com:5000/kube-vip:v1')).toBe('v1');
    expect(imageVersion('example.com/kube-vip:v1@sha256:01')).toBe('v1');
    expect(imageVersion('example.com/kube-vip@sha256:01')).toBe('sha256:01');
    expect(imageVersion('kube-vip')).toBe('latest');
  });

  it('shows why a pod does not run', () => {
    const container = kubeVipContainer({});
    expect(podState(pod('a', container))).toBe('Running');
    expect(podState(pod('a', container, { ready: false }))).toBe('CrashLoopBackOff');
    expect(podState({ metadata: { name: 'a' } })).toBe('Unknown');
  });
});
