/** kube-vip's part of a Service, added to Headlamp's own Service page. */

import { NameValueTable, SectionBox } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';
import { Service } from '../api/k8s';
import { useKubeVipInstallations } from '../api/KubeVipDataContext';
import { describeService, kubeVipAnnotations, UNKNOWN } from '../api/services';
import { NodeLink } from './common/links';
import { Addresses } from './common/serviceColumns';

export default function ServiceDetailSection({ service }: { service: Service }) {
  const { installations, loading, errors } = useKubeVipInstallations();
  if (loading) return null;

  const info = describeService(service, installations, errors.length === 0);
  const annotations = kubeVipAnnotations(service);
  // A Service that has nothing to do with kube-vip is not worth a section.
  if (info.notHandled !== null && annotations.length === 0) return null;

  const handled =
    info.notHandled === null
      ? 'Yes'
      : info.notHandled === UNKNOWN
      ? UNKNOWN
      : `No. ${info.notHandled}.`;
  return (
    <SectionBox title="kube-vip">
      <NameValueTable
        rows={[
          {
            name: 'Handled by kube-vip',
            value: handled,
          },
          {
            name: 'Address',
            value: <Addresses info={info} />,
            hide: info.notHandled !== null,
          },
          {
            name: 'Announced by',
            value: <NodeLink name={info.host} />,
            hide: info.notHandled !== null,
          },
          ...annotations
            .filter(([name]) => name !== 'vipHost')
            .map(([name, value]) => ({ name, value })),
        ]}
      />
    </SectionBox>
  );
}
