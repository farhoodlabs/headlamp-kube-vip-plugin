/** headlamp-kube-vip-plugin entry point: registers everything the plugin adds to Headlamp. */

import {
  registerDetailsViewSection,
  registerRoute,
  registerSidebarEntry,
} from '@kinvolk/headlamp-plugin/lib';
import React from 'react';
import { Service, unwrapKubeObject } from './api/k8s';
import { KubeVipDataProvider } from './api/KubeVipDataContext';
import { isLoadBalancer } from './api/services';
import ConfigPage from './components/ConfigPage';
import NodesPage from './components/NodesPage';
import OverviewPage from './components/OverviewPage';
import ServiceDetailSection from './components/ServiceDetailSection';
import ServicesPage from './components/ServicesPage';

interface PluginPage {
  /** Identifies the sidebar entry. */
  id: string;
  label: string;
  /** Shown in the browser tab. */
  title: string;
  path: string;
  icon: string;
  Page: React.ComponentType;
}

const SIDEBAR_ROOT = 'kube-vip';

const PAGES: PluginPage[] = [
  {
    id: 'kube-vip-overview',
    label: 'Overview',
    title: 'kube-vip Overview',
    path: '/kube-vip',
    icon: 'mdi:view-dashboard',
    Page: OverviewPage,
  },
  {
    id: 'kube-vip-services',
    label: 'Services',
    title: 'kube-vip Services',
    path: '/kube-vip/services',
    icon: 'mdi:lan',
    Page: ServicesPage,
  },
  {
    id: 'kube-vip-nodes',
    label: 'Nodes',
    title: 'kube-vip Nodes',
    path: '/kube-vip/nodes',
    icon: 'mdi:server',
    Page: NodesPage,
  },
  {
    id: 'kube-vip-config',
    label: 'Configuration',
    title: 'kube-vip Configuration',
    path: '/kube-vip/config',
    icon: 'mdi:cog',
    Page: ConfigPage,
  },
];

registerSidebarEntry({
  parent: null,
  name: SIDEBAR_ROOT,
  label: 'kube-vip',
  url: '/kube-vip',
  icon: 'mdi:ip-network',
});

for (const { id, label, title, path, icon, Page } of PAGES) {
  registerSidebarEntry({ parent: SIDEBAR_ROOT, name: id, label, url: path, icon });
  registerRoute({
    path,
    sidebar: id,
    name: title,
    exact: true,
    component: () => (
      <KubeVipDataProvider>
        <Page />
      </KubeVipDataProvider>
    ),
  });
}

registerDetailsViewSection(({ resource }) => {
  if (resource?.kind !== 'Service') return null;
  const service = unwrapKubeObject(resource) as Service;
  return isLoadBalancer(service) ? <ServiceDetailSection service={service} /> : null;
});
