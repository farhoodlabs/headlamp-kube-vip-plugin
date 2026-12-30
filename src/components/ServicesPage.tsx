/** Services of type LoadBalancer: those kube-vip handles, and why it leaves the others. */

import { Loader, NameValueTable, SectionBox } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';
import { useKubeVipContext } from '../api/KubeVipDataContext';
import { UNKNOWN } from '../api/services';
import DataErrors from './common/DataErrors';
import NotInstalled from './common/NotInstalled';
import { HANDLED_COLUMNS, OTHER_COLUMNS } from './common/serviceColumns';
import { FullTable } from './common/tables';

export default function ServicesPage() {
  const { installed, installations, services, loading, errors } = useKubeVipContext();
  if (loading) return <Loader title="Loading Services" />;

  const relevantErrors = errors.filter(({ resource }) =>
    ['daemonsets', 'pods', 'services'].includes(resource)
  );
  const handled = services.filter(({ notHandled }) => notHandled === null);
  const others = services.filter(({ notHandled }) => notHandled !== null);
  const turnedOff = installations.every(
    ({ settings }) => settings.switchValue('svc_enable') === false
  );

  return (
    <>
      <DataErrors errors={relevantErrors} />
      {installed === false && <NotInstalled />}
      {installed && (handled.length > 0 || relevantErrors.length === 0) && (
        <SectionBox title={`Services handled by kube-vip (${handled.length})`}>
          {handled.length > 0 ? (
            <FullTable columns={HANDLED_COLUMNS} data={handled} />
          ) : (
            <NameValueTable
              rows={[
                {
                  name: 'Status',
                  value: others.some(info => info.notHandled === UNKNOWN)
                    ? UNKNOWN
                    : turnedOff
                    ? 'Service load balancing is turned off in kube-vip (svc_enable).'
                    : 'No Service of type LoadBalancer is handled by kube-vip.',
                },
              ]}
            />
          )}
        </SectionBox>
      )}
      {others.length > 0 && (
        <SectionBox title={`Other LoadBalancer Services (${others.length})`}>
          <FullTable columns={OTHER_COLUMNS} data={others} />
        </SectionBox>
      )}
    </>
  );
}
