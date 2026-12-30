import {
  NameValueTable,
  SectionBox,
  StatusLabel,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';

/** Shown when the cluster was searched and has no kube-vip. */
export default function NotInstalled() {
  return (
    <SectionBox title="kube-vip was not found">
      <NameValueTable
        rows={[
          {
            name: 'Status',
            value: <StatusLabel status="warning">Not installed</StatusLabel>,
          },
          {
            name: 'Looked for',
            value:
              'DaemonSets in every namespace and pods in kube-system that run a kube-vip image',
          },
          {
            name: 'Documentation',
            value: (
              <a href="https://kube-vip.io/docs/installation/" target="_blank" rel="noreferrer">
                Installing kube-vip
              </a>
            ),
          },
        ]}
      />
    </SectionBox>
  );
}
