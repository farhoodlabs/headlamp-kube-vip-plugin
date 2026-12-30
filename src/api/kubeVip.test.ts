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
import { imageVersion, labelAddress, normalizeAddress, podState } from './k8s';
import { describeLeases, leaseNamespaces, rolesOf } from './leases';
import { parsePools } from './pools';
import { describeService, UNKNOWN, whyNotHandled } from './services';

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
    expect(leaderAfter(30)).toBeUndefined();
    expect(leaderAfter(120)).toBeUndefined();
  });

  it('ignores a lease without a holder', () => {
    const unheld = lease('plndr-cp-lock', '');
    const [info] = describeLeases([unheld], installationsWith({ cp_enable: 'true' }), [], now);
    expect(info).toMatchObject({ state: 'expired', leader: undefined });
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
    expect(describeLeases(leases, installations, [], now).flatMap(rolesOf)).toEqual([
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
      { consumers: [{ role: 'Service apps/web' }], leader: 'node-1' },
      { consumers: [{ role: 'Service apps/api' }], leader: 'node-2' },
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

describe('installation and election boundaries', () => {
  it('keeps all consumers on a shared lock, regardless of Service order', () => {
    const combined = installationsWith({
      ...SERVICES_ENV,
      cp_enable: 'true',
      svc_leasename: 'plndr-cp-lock',
    });
    const l = lease('plndr-cp-lock', 'node-1');
    const [info] = describeLeases([l], combined, [], Date.now());
    expect(rolesOf(info)).toEqual(['Control plane', 'Services']);
    const perService = installationsWith({ ...SERVICES_ENV, svc_election: 'true' });
    const services = ['a', 'b'].map(name =>
      describeService(
        service(name, { annotations: { 'kube-vip.io/leaseName': 'kube-system/plndr-cp-lock' } }),
        perService
      )
    );
    for (const list of [services, [...services].reverse()]) {
      const [shared] = describeLeases([l], perService, list, Date.now());
      expect(rolesOf(shared)).toEqual(['Service apps/a', 'Service apps/b']);
    }
    const [late] = describeLeases([l], combined, [], Date.now() + 30000);
    expect(late.state).toBe('overdue');
    expect(late.leader).toBeUndefined();
    expect(describeLeases([l], combined, [], Date.now() + 90000)[0].state).toBe('expired');
  });
  it('only looks for Service elections within the matching installation', () => {
    const installs = installationsWith(
      { ...SERVICES_ENV, svc_election: 'true', svc_namespace: 'a' },
      { ...SERVICES_ENV, svc_namespace: 'b' }
    );
    const services = ['a', 'b'].map(namespace =>
      describeService(service('web', { namespace }), installs)
    );
    expect(leaseNamespaces(installs, services)).toEqual(['a', 'kube-system']);
  });
  it.each(['bgp_enable', 'vip_routingtable'])(
    'ignores stale locks in %s unless elections are enabled',
    mode => {
      const locks = [lease('plndr-cp-lock', 'node-1'), lease('plndr-svcs-lock', 'node-2')];
      const states = (enabled: boolean) =>
        describeLeases(
          locks,
          installationsWith({
            [mode]: 'true',
            cp_enable: 'true',
            svc_enable: 'true',
            vip_leaderelection: String(enabled),
          }),
          [],
          Date.now()
        ).map(l => l.state);
      expect(states(false)).toEqual(['unused', 'unused']);
      expect(states(true)).toEqual(['held', 'held']);
    }
  );
  it('does not use Kubernetes locks for etcd elections', () => {
    const c = kubeVipContainer(SERVICES_ENV, { args: ['manager', '--leaderElectionType=etcd'] });
    expect(
      describeLeases(
        [lease('plndr-svcs-lock', 'node-1')],
        findInstallations([daemonSet('ds', c)], []),
        [],
        Date.now()
      )[0].state
    ).toBe('unused');
  });
  it('uses the fallback namespace only for unqualified static pod locks', () => {
    const env = { cp_enable: 'true', cp_namespace: 'locks' };
    const staticPods = (e: Record<string, string>) =>
      findInstallations([], [pod('static', kubeVipContainer(e))]);
    expect(leaseNamespaces(staticPods(env), [])).toContain('locks');
    expect(leaseNamespaces(staticPods({ ...env, vip_leasename: 'custom/api' }), [])).toEqual([
      'custom',
      'kube-system',
    ]);
    expect(leaseNamespaces(installationsWith(env), [])).toEqual(['kube-system']);
  });
  it('adds on-demand leases for selected Services only', () => {
    const selected = service('web', {
      annotations: {
        'kube-vip.io/forcePerServiceElection': 'true',
        'kube-vip.io/leaseName': 'locks/web',
      },
    });
    const installs = installationsWith({ ...SERVICES_ENV, per_service_election_on_demand: 'true' });
    const all = [
      selected,
      service('other'),
      service('ignored', {
        annotations: {
          'kube-vip.io/forcePerServiceElection': 'true',
          'kube-vip.io/ignore': 'true',
        },
      }),
    ].map(s => describeService(s, installs));
    expect(leaseNamespaces(installs, all)).toEqual(['kube-system', 'locks']);
    const locks = [
      lease('plndr-svcs-lock', 'node-1'),
      lease('web', 'node-2', { namespace: 'locks' }),
    ];
    expect(describeLeases(locks, installs, all, Date.now()).flatMap(rolesOf)).toEqual([
      'Services',
      'Service apps/web',
    ]);
    expect(whyNotHandled(selected, installationsWith(SERVICES_ENV))).toMatch(/disabled/);
  });
  it('distinguishes external switches from explicit false without loading secrets', () => {
    const c = kubeVipContainer(
      {},
      {
        args: ['manager', '--services'],
        env: [
          { name: 'svc_enable', valueFrom: { configMapKeyRef: { name: 'flags', key: 'enabled' } } },
        ],
      }
    );
    const installs = findInstallations([daemonSet('ds', c)], []);
    expect(whyNotHandled(service('web'), installs)).toBe(UNKNOWN);
    expect(
      whyNotHandled(service('skip', { annotations: { 'kube-vip.io/ignore': 'true' } }), installs)
    ).toMatch(/ignore/);
    expect(installs[0].settings.list()[0].source).toContain('ConfigMap flags');
    const external = kubeVipContainer(
      { svc_enable: 'true' },
      { envFrom: [{ secretRef: { name: 'flags' } }] }
    );
    expect(whyNotHandled(service('web'), findInstallations([daemonSet('ds', external)], []))).toBe(
      UNKNOWN
    );
  });
  it.each(['svc_namespace', 'lb_class_name'])('does not assume an external %s', name => {
    const container = kubeVipContainer(
      {},
      {
        env: [
          { name: 'svc_enable', value: 'true' },
          { name, valueFrom: { configMapKeyRef: { name: 'settings', key: 'selector' } } },
        ],
      }
    );
    const selected = service('web', { spec: { loadBalancerClass: 'example.com/lb' } });
    if (name === 'svc_namespace') delete selected.spec!.loadBalancerClass;
    expect(whyNotHandled(selected, findInstallations([daemonSet('ds', container)], []))).toBe(
      UNKNOWN
    );
  });
  it('does not fall back to a different lock when the static namespace is unresolved', () => {
    const c = kubeVipContainer(
      {},
      {
        env: [
          { name: 'cp_enable', value: 'true' },
          {
            name: 'cp_namespace',
            valueFrom: { configMapKeyRef: { name: 'flags', key: 'namespace' } },
          },
        ],
      }
    );
    const installs = findInstallations([], [pod('static', c)]);
    const [info] = describeLeases([lease('plndr-cp-lock', 'node-1')], installs, [], Date.now());
    expect(info.state).toBe('unused');
  });
  it('accepts mirror pods and excludes unrelated Jobs and ReplicaSets', () => {
    const c = kubeVipContainer(SERVICES_ENV);
    const job = pod('job', c);
    job.metadata.ownerReferences = [{ kind: 'Job', name: 'generator' }];
    job.status = { phase: 'Succeeded' };
    const other = pod('other', c);
    other.metadata.ownerReferences = [{ kind: 'ReplicaSet', name: 'other' }];
    const mirror = pod('mirror', c);
    mirror.metadata.ownerReferences = [];
    mirror.metadata.annotations = { 'kubernetes.io/config.mirror': 'sample' };
    expect(findInstallations([], [job, other])).toEqual([]);
    expect(findInstallations([], [job, mirror, other])[0].pods).toEqual([mirror]);
  });
  it('compares equivalent IPv6 forms, keeps IPv4, and leaves hostnames untouched', () => {
    const web = service('web', {
      addresses: ['2001:db8::10', '192.0.2.1'],
      annotations: {
        'kube-vip.io/loadbalancerIPs':
          '2001:0db8:0000:0000:0000:0000:0000:0010,192.0.2.1,2001:db8::11',
      },
    });
    expect(describeService(web, []).missing).toEqual(['2001:db8::11']);
    expect(labelAddress('20010db8000000000000000000000010')).toBe('2001:db8::10');
    expect(normalizeAddress('lb.example.com')).toBe('lb.example.com');
    expect(normalizeAddress('::::')).toBe('::::');
  });
});
