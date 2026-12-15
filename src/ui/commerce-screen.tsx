'use client';

import { useState } from 'react';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { ScreenTabs, screenPanel, useScreenTab } from './screen-tabs';
import {
  AccreditationPanel,
  AgentsPanel,
  BusinessCommitmentsPanel,
  CustomerBriefsPanel,
  PatentsPanel,
  WorldConsortiumsPanel,
  WorldTendersPanel,
} from './lazy-panels';
import { GlobalMarkets } from './global-markets';

const commercial = [
  { id: 'global', label: 'Global markets', Panel: GlobalMarkets },
  { id: 'customer-briefs', label: 'Briefs', Panel: CustomerBriefsPanel },
  { id: 'business-commitments', label: 'Business services', Panel: BusinessCommitmentsPanel },
  { id: 'agents', label: 'Agent orders', Panel: AgentsPanel },
  { id: 'contracts-tenders', label: 'Tenders', Panel: WorldTendersPanel },
  { id: 'accreditation', label: 'Accreditation', Panel: AccreditationPanel },
];
const partners = [
  { id: 'patents-licensing', label: 'Patents & licensing', Panel: PatentsPanel },
  { id: 'consortiums', label: 'Research consortiums', Panel: WorldConsortiumsPanel },
];
export function CommerceScreen(props: StudioSectionScreenProps) {
  const tabs = props.section.id === 'customers' ? commercial : partners;
  const desired =
    props.region && props.section.id === 'customers'
      ? 'global'
      : (tabs.find((t) => t.id === props.requestedPanel)?.id ?? tabs[0].id);
  const [tab, set] = useScreenTab(desired, props.requestId);
  const [visited, keep] = useState<string[]>([]);
  if (!visited.includes(tab)) keep([...visited, tab]);
  const anchor = (k: string) => 'commerce-' + k;
  return (
    <section className="commerce-screen">
      <ScreenTabs label={props.section.label} tabs={tabs} value={tab} onChange={set} panelId={anchor} />
      {tabs.map(({ id, Panel }) => (
        <div key={id} {...screenPanel(anchor(id), tab === id)}>
          {(tab === id || visited.includes(id)) && <Panel {...props} selection={props.accreditationSelection} />}
        </div>
      ))}
    </section>
  );
}
