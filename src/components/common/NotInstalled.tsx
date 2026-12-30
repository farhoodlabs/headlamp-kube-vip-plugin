import {
  NameValueTable,
  SectionBox,
  StatusLabel,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';
import { useText } from '../../i18n';

/** Shown when the cluster was searched and has no kube-vip. */
export default function NotInstalled() {
  const t = useText();
  return (
    <SectionBox title={t('kube-vip was not found')}>
      <NameValueTable
        rows={[
          {
            name: t('Status'),
            value: <StatusLabel status="warning">{t('Not installed')}</StatusLabel>,
          },
          {
            name: t('Looked for'),
            value: t(
              'DaemonSets in every namespace and pods in kube-system that run a kube-vip image'
            ),
          },
          {
            name: t('Documentation'),
            value: (
              <a href="https://kube-vip.io/docs/installation/" target="_blank" rel="noreferrer">
                {t('Installing kube-vip')}
              </a>
            ),
          },
        ]}
      />
    </SectionBox>
  );
}
