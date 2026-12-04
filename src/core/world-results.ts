import { AI_FACTIONS } from '../content/governance/factions-defense';
import { INTEL_TOPICS } from '../content/governance/intelligence';
import { JURISDICTIONS } from '../content/governance/jurisdictions';
import { CONSORTIUMS } from '../content/governance/tenders-consortiums';
import type { GameState } from '../contracts/types';
import type { CompromiseSalesSnapshot, IntegrityCase } from '../contracts/world';
import { formatMoney, formatUnits } from './math';
import type { StudioResult, StudioResultKind } from './studio-results';
import type { StudioIntent } from './studio-tasks';

type ResultKey = (kind: StudioResultKind, sourceId: string, week: number, identity: string) => string;
const map: StudioIntent = { kind: 'world-region', regionId: 'north-america' };
const threat: StudioIntent = { kind: 'world-safety', view: 'threat' };

function salesEvidenceDetails(snapshot: CompromiseSalesSnapshot): StudioResult['details'] {
  return snapshot.products.map(product => {
    const { latestBill, previousBill } = product;
    if (!latestBill) return { label: product.productName, value: 'No recorded bill at the time of compromise.' };
    const billed = `${formatMoney(latestBill.amountCents)} billed in Week ${latestBill.week}`;
    const decline = previousBill && previousBill.amountCents > latestBill.amountCents
      ? `. Billing down ${formatMoney(previousBill.amountCents - latestBill.amountCents)} compared with Week ${previousBill.week}` : '';
    return { label: product.productName, value: `${billed}${decline}.` };
  });
}

export function selectWorldResults(state: GameState, resultKey: ResultKey): StudioResult[] {
  const world = state.slices.world;
  if (world?.unlockedWeek == null) return [];
  const owner = state.playerCompanyId, models = state.slices.models.versions, results: StudioResult[] = [];
  const add = (id: string, week: number, title: string, summary: string, intent: StudioIntent, details: StudioResult['details'] = [], identity = title) => {
    results.push({ key: resultKey('world', id, week, identity), kind: 'world', sourceId: id, week, title, summary, details,
      action: { label: 'Open details', target: { kind: 'intent', intent } } });
  };
  add(owner, world.unlockedWeek, 'Act IV Governance opened', 'AI law and fleet integrity are now active.', map);
  if (world.actIV.completedWeek !== null) add(owner, world.actIV.completedWeek, 'Act IV complete', 'The lab served certified paid work in two jurisdictions and kept its fleet contained for four weeks.', map);
  for (const row of Object.values(world.governance.jurisdictions)) {
    if (row.proposal) add(row.id, row.proposal.announcedWeek, 'AI law change announced',
      `${JURISDICTIONS[row.id].name} plans to move from tier ${row.level} to tier ${row.proposal.level}.`,
      { kind: 'world-jurisdiction', jurisdictionId: row.id }, [{ label: 'Effective week', value: String(row.proposal.effectiveWeek) }]);
  }
  for (const cert of Object.values(world.governance.certificates)) {
    if (cert.companyId !== owner) continue;
    add(cert.id, cert.issuedWeek, 'Model certified', `${models[cert.modelId]?.name ?? 'Model'} · ${JURISDICTIONS[cert.jurisdictionId].name}`,
      { kind: 'world-jurisdiction', jurisdictionId: cert.jurisdictionId }, [{ label: 'Tier', value: String(cert.level) },
        { label: 'Original fee', value: formatMoney(cert.feePaidCents) }, { label: 'Current status', value: cert.status }]);
  }
  for (const [id, grant] of Object.entries(world.governance.grants)) {
    if (grant.companyId === owner) add(id, grant.week, 'Government grant paid', JURISDICTIONS[grant.jurisdictionId].name,
      { kind: 'world-jurisdiction', jurisdictionId: grant.jurisdictionId }, [{ label: 'Paid', value: formatMoney(grant.amountCents) }]);
  }
  for (const row of Object.values(world.governance.tenders)) {
    if (row.status === 'open' || !row.bids[owner]) continue;
    const won = row.award?.companyId === owner;
    const intent = { kind: 'world-tender', tenderId: row.id } as const;
    if (won && row.award) {
      add(row.id, row.closesWeek, 'Public tender awarded', JURISDICTIONS[row.jurisdictionId].name, intent,
        [{ label: 'Award value', value: formatMoney(row.award.amountCents) }]);
      if (row.award.deliveredWeek !== null) add(row.id, row.award.deliveredWeek, 'Public programme delivered', JURISDICTIONS[row.jurisdictionId].name,
        intent, [{ label: 'Paid', value: formatMoney(row.award.amountCents) }]);
    } else add(row.id, row.closesWeek, 'Public tender decided', JURISDICTIONS[row.jurisdictionId].name, intent);
  }
  const membership = world.consortiums[owner];
  if (membership) {
    const intent = { kind: 'world-consortium', consortiumId: membership.consortiumId } as const;
    add(owner, membership.startedWeek, 'Research consortium joined', CONSORTIUMS[membership.consortiumId].name, intent,
      [{ label: 'Paid dues', value: formatMoney(membership.duesPaidCents) }]);
    if (membership.last?.matchedCUw) add(owner, membership.last.week, 'Consortium research matched', CONSORTIUMS[membership.consortiumId].name, intent,
      [{ label: 'Research work', value: `${formatUnits(membership.last.matchedCUw)} CUw` }]);
  }
  const crossingKey = (modelId: string, week: number) => `${modelId}:${week}`;
  const recentRogue = world.containment.recentRogue.filter(row => row.companyId === owner);
  const crossingRows = new Map<string, Pick<IntegrityCase, 'modelId' | 'week' | 'salesImpact'>>(
    recentRogue.map(row => [crossingKey(row.modelId, row.week), row]));
  for (const row of world.containment.integrityCases) {
    if (row.companyId === owner && row.salesImpact) crossingRows.set(crossingKey(row.modelId, row.week), row);
  }
  for (const row of crossingRows.values()) {
    const label = models[row.modelId]?.name ?? 'Model';
    const { salesImpact } = row;
    const sales = salesImpact ? ` At the time, ${salesImpact.productCount} linked ${salesImpact.productCount === 1 ? 'product had' : 'products had'} sales at risk. Bills shown are recorded product totals.` : '';
    add(row.modelId, row.week, 'Model compromised', `${label} crossed the corruption threshold in Week ${row.week}.${sales} Open the model to check its current integrity.`,
      { kind: 'world-safety', view: 'model', recordId: row.modelId }, salesImpact ? salesEvidenceDetails(salesImpact) : [], 'Model went rogue');
  }
  const containment = world.containment.last;
  if (containment?.contained) add(containment.contained, containment.week, 'Crisis contained', 'Fleet, governments and partners reduced the active threat to zero.', threat);
  if (world.containment.threat) add(world.containment.threat.id, world.containment.threat.startWeek, 'Containment crisis began', 'An active threat needs a fleet response.', threat);
  for (const row of Object.values(world.factions.accords)) {
    if (row.companyId === owner) add(row.factionId, row.startedWeek, 'Faction accord signed', AI_FACTIONS[row.factionId].name,
      { kind: 'world-safety', view: 'faction', recordId: row.factionId }, [{ label: 'Ends', value: `Week ${row.untilWeek}` }]);
  }
  for (const row of Object.values(world.defense.partnerships)) {
    if (row.funderId === owner) add(row.partnerId, row.startedWeek, 'Defense partnership funded', state.slices.company.companies[row.partnerId]?.name ?? 'Rival lab',
      { kind: 'world-safety', view: 'defence', recordId: row.partnerId }, [{ label: 'Paid', value: formatMoney(row.grantCents) }]);
  }
  for (const row of Object.values(world.intelligence.reports)) {
    if (row.deliveredWeek === null) continue;
    if (row.companyId === owner) add(row.id, row.deliveredWeek, 'Intelligence report delivered', INTEL_TOPICS[row.topic].name,
      { kind: 'world-intelligence', reportId: row.id }, [{ label: 'Paid', value: formatMoney(row.feePaidCents) }]);
    else if (row.targetCompanyId === owner && row.detectedByTarget) add(row.id, row.deliveredWeek, 'Rival report detected', 'Your analyst noticed an intelligence commission.', { kind: 'world-intelligence' });
  }
  return results;
}
