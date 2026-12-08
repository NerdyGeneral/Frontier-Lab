'use client';

import { COMPANY_ORIGIN_LEGACIES } from '../content/company-progression';
import { getCompanyWorld } from '../modules/company-progression';
import type { PanelProps } from './panels';

export function CompanyWorldPanel({ game }: Pick<PanelProps, 'game'>) {
  const world = getCompanyWorld(game);
  if (!world) return <p className="small-note">This campaign has no recorded world conditions. Its existing campaign rules and progress remain in effect.</p>;
  const origin = COMPANY_ORIGIN_LEGACIES[game.slices.campaign.origin ?? 'garage'];
  return <article className="project-row company-world-view" aria-label="World conditions and founding advantage">
    <div className="project-heading"><h3>{world.name}</h3><span>Campaign conditions</span></div>
    <p className="small-note">{world.description}</p>
    <h4>Founding advantage · {origin.name}</h4><p className="small-note">{origin.description}</p>
    <p className="small-note">These conditions stay fixed for this campaign. A different campaign seed can favor another business path. Existing customers and market populations are unchanged.</p>
  </article>;
}
