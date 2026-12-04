import { JURISDICTIONS } from '../content/governance/jurisdictions';
import { CONSORTIUMS } from '../content/governance/tenders-consortiums';
import { governmentProductAccessBps, usableCertificate } from '../modules/world-certificates';
import type { GameState } from '../contracts/types';
import type { DecisionStop, DecisionStopRule } from './decision-clock';

type Observer = (state: GameState, before: GameState) => DecisionStop | null;
const watch = (id: string, order: number, observe: Observer): DecisionStopRule => ({ id, order, policy: 'world',
  check: (state, _content, _policy, { before }) => state.slices.world?.unlockedWeek == null ? null : observe(state, before) });
const stop = (reason: string, target: string): DecisionStop => ({ reason, target });
const exact = (path: string, id: string) => path + '/' + encodeURIComponent(id);

export function worldLawStartGuard(state: GameState): DecisionStop | null {
  if (state.slices.world?.unlockedWeek == null) return null;
  const { offers, lastUsage } = state.slices.products;
  const paidProducts = Object.values(offers).filter(offer => offer.companyId === state.playerCompanyId && offer.status === 'active'
    && lastUsage[offer.id]?.week === state.week && lastUsage[offer.id].paidAccounts > 0);
  for (const jurisdiction of Object.values(state.slices.world.governance.jurisdictions)) {
    const proposal = jurisdiction.proposal;
    if (!proposal || proposal.level <= jurisdiction.level || proposal.effectiveWeek !== state.week + 1) continue;
    const product = paidProducts.find(offer => governmentProductAccessBps(state, offer, { [jurisdiction.id]: proposal.level })
      < governmentProductAccessBps(state, offer));
    if (product) return stop(`${JURISDICTIONS[jurisdiction.id].name} moves to tier ${proposal.level} next week and reduces access for ${product.name}. Review the new tier before advancing.`, exact('#world-governments', jurisdiction.id));
  }
  return null;
}

export const WORLD_DECISION_RULES: readonly DecisionStopRule[] = [
  watch('world-opened', 2610, state => state.slices.world.unlockedWeek === state.week
    ? stop('Act IV Governance is open. You can now review AI law and fleet integrity.', '#world-map') : null),
  watch('model-rogue', 2611, state => {
    const rogue = state.slices.world.containment.last?.changes.find(row => row.companyId === state.playerCompanyId && row.rogue);
    return rogue && state.slices.world.containment.last?.week === state.week
      ? stop(`${state.slices.models.versions[rogue.modelKey]?.name ?? 'A model'} is compromised. Review exposure and repair options.`, exact('#world-containment/model', rogue.modelKey)) : null;
  }),
  watch('threat-spawned', 2612, state => state.slices.world.containment.threat?.startWeek === state.week
    ? stop('A containment crisis has started. Review the threat and affected models.', '#world-crisis') : null),
  watch('law-announced', 2613, state => {
    const { jurisdictions, certificates } = state.slices.world.governance;
    const law = Object.values(jurisdictions).find(row => row.proposal?.announcedWeek === state.week && row.proposal.level > row.level
      && Object.values(certificates).some(item => item.jurisdictionId === row.id && item.companyId === state.playerCompanyId
        && item.status === 'valid' && item.level < row.proposal!.level));
    return law ? stop(`${JURISDICTIONS[law.id].name} announced a higher AI law tier for Week ${law.proposal!.effectiveWeek}.`, exact('#world-governments', law.id)) : null;
  }),
  watch('certificate-suspended', 2614, (state, before) => {
    const certificates = state.slices.world.governance.certificates;
    const item = Object.values(certificates).find(row => row.companyId === state.playerCompanyId && row.status === 'suspended'
      && before.slices.world?.governance.certificates[row.id]?.status === 'valid');
    return item ? stop(`A certificate in ${JURISDICTIONS[item.jurisdictionId].name} was suspended. ${item.reason ?? ''}`.trim(), exact('#world-governments', item.jurisdictionId)) : null;
  }),
  watch('corruption-warning', 2615, state => {
    const last = state.slices.world.containment.last;
    const warning = last?.week === state.week && last.changes.find(row => row.companyId === state.playerCompanyId && row.before < 5000 && row.after >= 5000);
    return warning ? stop('An exposed model crossed 50 corruption. Review its operation and audit.', exact('#world-containment/model', warning.modelKey)) : null;
  }),
  watch('tender-opened', 2616, state => {
    const world = state.slices.world;
    const tender = Object.values(world.governance.tenders).find(row => row.openedWeek === state.week && Object.values(world.governance.certificates).some(item =>
      item.companyId === state.playerCompanyId && usableCertificate(state, row.jurisdictionId, item.companyId, item.modelId, row.level)));
    return tender ? stop('A public tender opened for a model your lab has certified.', exact('#contracts-tenders', tender.id)) : null;
  }),
  watch('tender-decided', 2617, (state, before) => {
    const tender = Object.values(state.slices.world.governance.tenders).find(row => row.bids[state.playerCompanyId] && row.status !== 'open'
      && before.slices.world?.governance.tenders[row.id]?.status === 'open');
    return tender ? stop('A public tender your lab bid on has been decided.', exact('#contracts-tenders', tender.id)) : null;
  }),
  watch('accord-expiring', 2618, state => {
    const { factions, defense } = state.slices.world;
    const accord = Object.values(factions.accords).find(row => row.companyId === state.playerCompanyId && row.untilWeek === state.week + 1);
    if (accord) return stop('A faction accord ends next week.', exact('#world-containment/faction', accord.factionId));
    const partnership = Object.values(defense.partnerships).find(row => row.funderId === state.playerCompanyId && row.untilWeek === state.week + 1);
    return partnership ? stop('A defense partnership ends next week.', exact('#world-containment/defence', partnership.partnerId)) : null;
  }),
  watch('consortium-expiring', 2619, state => {
    const row = state.slices.world.consortiums[state.playerCompanyId];
    return row?.endWeek === state.week + 1 ? stop(`${CONSORTIUMS[row.consortiumId].name} membership ends next week.`, exact('#consortiums', row.consortiumId)) : null;
  }),
  watch('threat-contained', 2620, state => {
    const last = state.slices.world.containment.last;
    return last?.week === state.week && last.contained ? stop('The active crisis was contained. Review the mitigation breakdown.', '#world-containment/threat') : null;
  }),
  watch('intel-detected', 2621, state => Object.values(state.slices.world.intelligence.reports).some(row => row.targetCompanyId === state.playerCompanyId
    && row.deliveredWeek === state.week && row.detectedByTarget) ? stop('Your analyst detected a rival intelligence report.', '#rival-intelligence') : null),
  watch('act-iv-complete', 2622, state => state.slices.world.actIV.completedWeek === state.week
    ? stop('Act IV Governance is complete.', '#campaign') : null),
];
