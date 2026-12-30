import { describe, expect, it } from 'vitest';
import { kubeVipContainer } from '../test/fixtures';
import { Container } from './k8s';
import { KubeVipSettings, redact } from './settings';

function settingsOf(extra: Partial<Container>): KubeVipSettings {
  return new KubeVipSettings(kubeVipContainer({}, extra));
}

describe('redact', () => {
  it.each([
    ['198.51.100.1:65000:s3cret:false', '198.51.100.1:65000:********:false'],
    ['198.51.100.1:65000::false', '198.51.100.1:65000::false'],
    ['198.51.100.1:65000', '198.51.100.1:65000'],
    ['[2001:db8::1]:65000:s3cret:true:179', '[2001:db8::1]:65000:********:true:179'],
    ['unnumbered:eth0:65000:s3cret:false', 'unnumbered:eth0:65000:********:false'],
    [
      '198.51.100.1:65000:one:false,198.51.100.2:65000:two:false',
      '198.51.100.1:65000:********:false, 198.51.100.2:65000:********:false',
    ],
  ])('hides the passwords in the BGP peers %s', (peers, shown) => {
    expect(redact('bgp_peers', peers)).toBe(shown);
  });

  it.each(['198.51.100.1:s3cret', 'a]b:s3cret', '[2001:db8::1:65000:s3cret'])(
    'shows no password of the malformed BGP peer %s',
    peer => {
      expect(redact('bgp_peers', peer)).not.toContain('s3cret');
    }
  );

  it('hides passwords and tokens but not the paths of keys', () => {
    expect(redact('bgp_peerpass', 's3cret')).toBe('Hidden');
    expect(redact('MY_TOKEN', 's3cret')).toBe('Hidden');
    expect(redact('MY_KEY', 's3cret')).toBe('Hidden');
    expect(redact('control_plane_health_check_client_key_path', '/etc/key')).toBe('/etc/key');
    expect(redact('bgp_peerpass', '')).toBe('');
  });
});

describe('KubeVipSettings', () => {
  it('reads arguments, which the environment overrides', () => {
    const settings = settingsOf({
      command: ['/kube-vip'],
      args: [
        '--arp',
        'manager',
        '--controlplane=true',
        '--services=false',
        '--address',
        '192.0.2.10',
        '--leaseName=custom',
        '--unknown=1',
      ],
      env: [
        { name: 'svc_enable', value: 'true' },
        { name: 'vip_leasename', value: '' },
      ],
    });
    expect(settings.modes).toEqual(['ARP']);
    expect(settings.isOn('cp_enable')).toBe(true);
    expect(settings.isOn('svc_enable')).toBe(true);
    expect(settings.controlPlaneAddress).toBe('192.0.2.10');
    expect(settings.get('vip_leasename')).toBe('custom');
  });

  it('knows the legacy address and every mode', () => {
    const settings = new KubeVipSettings(
      kubeVipContainer({
        vip_address: '192.0.2.11',
        vip_arp: 'false',
        bgp_enable: '1',
        vip_routingtable: 'True',
        vip_wireguard: 't',
      })
    );
    expect(settings.controlPlaneAddress).toBe('192.0.2.11');
    expect(settings.modes).toEqual(['BGP', 'Routing table', 'WireGuard']);
  });

  it('says where values from elsewhere come from', () => {
    const settings = settingsOf({
      env: [
        { name: 'zzz_custom', value: 'x' },
        { name: 'bgp_peers', valueFrom: { secretKeyRef: { name: 'bgp', key: 'peers' } } },
        { name: 'bgp_as', valueFrom: { configMapKeyRef: { name: 'net', key: 'as' } } },
        { name: 'vip_nodename', valueFrom: { fieldRef: { fieldPath: 'spec.nodeName' } } },
        { name: 'other', valueFrom: {} },
      ],
      envFrom: [{ secretRef: { name: 'extra' } }, { configMapRef: { name: 'more' } }, {}],
    });
    expect(settings.list().map(({ label, value, source }) => [label, value ?? source])).toEqual([
      ['BGP local AS', 'ConfigMap net, key as'],
      ['BGP peers', 'Secret bgp, key peers'],
      ['Node name', 'Pod field spec.nodeName'],
      ['other', 'Not set'],
      ['zzz_custom', 'x'],
    ]);
    expect(settings.externalSources).toEqual(['Secret extra', 'ConfigMap more']);
  });

  it('has nothing to show without a container', () => {
    expect(new KubeVipSettings(undefined).list()).toEqual([]);
  });
});

it('maps CLI settings like their environment counterparts and redacts sensitive flags', () => {
  const config = settingsOf({
    args: [
      'manager',
      '--interface=eth0',
      '--port',
      '7443',
      '--vipSubnet=24',
      '--leaseDuration=20',
      '--leaseRenewDuration',
      '12',
      '--leaseRetry=3',
      '--peerPass=fixture',
      '--unused=omit',
    ],
    env: [{ name: 'port', value: '8443' }],
  });
  expect(Object.fromEntries(config.list().map(s => [s.name, s.value]))).toEqual({
    vip_interface: 'eth0',
    port: '8443',
    vip_subnet: '24',
    vip_leaseduration: '20',
    vip_renewdeadline: '12',
    vip_retryperiod: '3',
    bgp_peerpass: 'Hidden',
  });
});

it.each([
  ['interface', 'vip_interface', 'eth0'],
  ['port', 'port', '7443'],
  ['vipSubnet', 'vip_subnet', '24'],
  ['leaseDuration', 'vip_leaseduration', '20'],
  ['leaseRenewDuration', 'vip_renewdeadline', '12'],
  ['leaseRetry', 'vip_retryperiod', '3'],
  ['peerPass', 'bgp_peerpass', 'fixture'],
])('shows the same redacted settings for --%s and %s', (flag, name, value) => {
  const env = settingsOf({ env: [{ name, value }] }).list();
  expect(settingsOf({ args: [`--${flag}`, value] }).list()).toEqual(env);
  expect(settingsOf({ args: [`--${flag}=${value}`] }).list()).toEqual(env);
});
