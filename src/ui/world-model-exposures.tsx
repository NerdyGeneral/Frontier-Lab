'use client';

import { useState } from 'react';
import { TENDER_KINDS } from '../content/governance/tenders-consortiums';
import { SLOT_DEFINITIONS } from '../content/slots';
import { ASSURANCE_BY_ID } from '../content/wave13-assurance';
import { BUSINESS_BY_ID } from '../content/wave3-commerce';
import type { GameState } from '../contracts/types';
import { getIntegrityExposureView, type ContainmentExposureSource } from '../modules/world-exposure';
import { WorkspacePager } from './workspace-views';

const PAGE_SIZE = 6;

export function modelExposureSourceLink(game: GameState, source: ContainmentExposureSource): { label: string; href: string } {
  const { agents, fleet, products, world } = game.slices;
  const offer = source.productId ? products.offers[source.productId] : undefined;
  const productLink = offer?.kind === 'developer-api' ? '#developer-api' : offer?.kind === 'business-docs' ? '#business-commitments' : '#product';
  switch (source.kind) {
    case 'product': return { label: offer?.name ?? 'Product deployment', href: productLink };
    case 'routing': return { label: offer ? `${offer.name} · secondary routing` : 'Secondary routing', href: productLink };
    case 'canary': return { label: offer ? `${offer.name} · canary` : 'Canary release', href: '#release-desk' };
    case 'commercial-contract': {
      const contract = products.commercialContracts[source.id];
      return { label: contract ? BUSINESS_BY_ID[contract.customerId]?.name ?? 'Commercial contract' : 'Commercial contract', href: '#business-commitments' };
    }
    case 'assurance-contract': {
      const contract = products.assuranceContracts?.[source.id];
      return { label: contract ? `${ASSURANCE_BY_ID[contract.buyerId].name} · Assured API` : 'Assured API contract', href: '#developer-api' };
    }
    case 'agent': return { label: agents.jobs[source.id]?.terms.name ?? 'Agent workflow', href: '#agents' };
    case 'slot': {
      const assignment = fleet.assignments[source.id];
      return { label: assignment ? SLOT_DEFINITIONS[assignment.slotId].name : 'Fleet slot',
        href: assignment?.siteId ? '#fabs/' + encodeURIComponent(assignment.siteId) : assignment ? '#fleet/' + encodeURIComponent(assignment.slotId) : '#fleet' };
    }
    case 'tender': {
      const tender = world.governance.tenders[source.id];
      return { label: tender ? TENDER_KINDS[tender.kind].name : 'Government contract', href: '#contracts-tenders/' + encodeURIComponent(source.id) };
    }
  }
}

export function ModelExposureAssignments({ game, modelId }: { game: GameState; modelId: string }) {
  const [page, setPage] = useState(0);
  const { live, pending, suspended } = getIntegrityExposureView(game, modelId);
  const entries = [...live.map(row => ({ ...row, status: 'Live' })), ...pending.map(row => ({ ...row, status: 'Pending' })),
    ...suspended.map(row => ({ ...row, status: 'Suspended while offline' }))].map(row => ({ ...row, id: `${row.modelId}:${row.source.kind}:${row.source.id}` }));
  const unique = new Map<string, typeof entries[number]>();
  for (const row of entries) if (!unique.has(row.id)) unique.set(row.id, row);
  const rows = [...unique.values()];
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1));
  return rows.length ? <>
    <p>Live and pending assignments can keep a model exposed. Versions trained from the same snapshot share integrity, and each version has its own online setting.</p>
    <ul className="world-record-list world-exposure-assignments" aria-label="Model exposure assignments">
      {rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map(row => {
        const source = modelExposureSourceLink(game, row.source);
        const sibling = row.modelId === modelId ? null : game.slices.models.versions[row.modelId];
        const paired = row.pairedModelId && row.pairedModelId !== modelId ? game.slices.models.versions[row.pairedModelId] : null;
        return <li key={row.id}>
          <div><a href={source.href}>{source.label}</a> <small>{row.source.id}</small></div>
          <div><span>{row.status}</span>{row.source.customerOperated && <> · Customer-operated copy</>}{sibling && <> · Related version <a href={'#world-containment/model/' + encodeURIComponent(sibling.id)}>{sibling.name}</a></>}
            {paired && <> · Paired with <a href={'#world-containment/model/' + encodeURIComponent(paired.id)}>{paired.name}</a></>}</div>
        </li>;
      })}
    </ul>
    <WorkspacePager label="Exposure assignments" page={current} count={rows.length} size={PAGE_SIZE} onChange={setPage} />
  </> : <p>No live, pending, or suspended assignments expose this model’s trained snapshot.</p>;
}
