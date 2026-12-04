import { INTEGRITY_CASE_RULES, RESTORE_RULES } from '../content/governance/containment';
import type { GameState, LedgerFact } from '../contracts/types';
import { restorationFeeCents } from '../modules/world-containment-math';
import { integrityCaseId, integrityPacketId, INTEGRITY_CASE_CATALOG_ID } from '../modules/world-integrity-cases';
import { containmentSnapshotKey } from '../modules/world-model-availability';
import { canonicalEqual } from './canonical';

const count = (value: unknown, maximum = Number.MAX_SAFE_INTEGER, minimum = 0) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function assertContainmentEvidence(state: GameState): void {
  const { world, models, data, company } = state.slices, { containment } = world;
  const cases = new Map(containment.integrityCases.map(row => [row.id, row]));
  const packets = Object.values(data.packets).filter(packet => packet.catalogId === INTEGRITY_CASE_CATALOG_ID || packet.integrityCase !== undefined);
  const accepted = (commandId: string, week: number) => state.commandReceipts[commandId]?.status === 'accepted' && state.commandReceipts[commandId].week === week;
  const charged = (factId: string, owner: string, sourceId: string, week: number, amountCents: number, kind: LedgerFact['kind']) => {
    const fact = company.ledger.find(row => row.id === factId);
    return company.postedFacts[factId] === true && (!fact || fact.companyId === owner && fact.sourceId === sourceId && fact.week === week
      && fact.amountCents === amountCents && fact.kind === kind && fact.category === (kind === 'expense' ? 'operating' : 'financing'));
  };
  check(world.pressureBps === (containment.threat?.strength ?? 0) * 100, 'World pressure must match the active containment threat.');
  if (world.unlockedWeek === null) {
    check(!packets.length && !cases.size && !Object.keys(containment.restoring).length && !Object.keys(world.defense.partnerships).length
      && !Object.keys(world.factions.channels).length && !Object.keys(world.factions.accords).length,
    'Containment evidence cannot predate Act IV.');
    return;
  }
  for (const key of Object.keys(containment.corruptionBps)) {
    check(models.versions[key] && key === containmentSnapshotKey(models.versions[key]), 'Corruption must use the canonical model snapshot.');
  }
  for (const [key, restored] of Object.entries(containment.restoring)) {
    const owner = models.versions[key]?.companyId, start = restored.untilWeek - RESTORE_RULES.offlineWeeks;
    check(owner && key === containmentSnapshotKey(models.versions[key]) && containment.corruptionBps[key] > 0 && start >= world.unlockedWeek
      && accepted(restored.commandId, start) && restored.feePaidCents === restorationFeeCents(containment.corruptionBps[key])
      && charged('world-restore:' + restored.commandId, owner, key, start, restored.feePaidCents, 'expense'),
    'Restoration must retain the paid admission for its exact offline snapshot.');
  }
  const caseIds = new Set<string>();
  for (const row of containment.integrityCases) {
    check(!caseIds.has(row.id) && row.id === integrityCaseId(row.companyId, row.modelId, row.week)
      && row.week >= world.unlockedWeek && row.behaviorUnits === INTEGRITY_CASE_RULES.behaviorUnitsPerRogueEvent && row.qualityBps === INTEGRITY_CASE_RULES.qualityBps
      && models.versions[row.modelId]?.companyId === row.companyId, 'Integrity case has an invalid event identity or data receipt.');
    caseIds.add(row.id);
    if (row.week === state.week) {
      const snapshot = containmentSnapshotKey(models.versions[row.modelId]);
      check(row.mintedPacketId === null && containment.last?.week === row.week
        && containment.last.changes.some(change => change.modelKey === snapshot && change.companyId === row.companyId && change.rogue),
      'New integrity cases require a rogue crossing before the next Lab boundary.');
    } else {
      const id = integrityPacketId(row.id);
      check(row.mintedPacketId === id && data.packets[id]?.integrityCase?.caseId === row.id, 'Integrity case must be written back to its exact Lab packet.');
    }
  }
  for (const packet of packets) {
    const proof = packet.integrityCase;
    check(proof && packet.catalogId === INTEGRITY_CASE_CATALOG_ID && packet.companyId && models.versions[proof.modelId]?.companyId === packet.companyId
      && count(proof.week, state.week - 1, world.unlockedWeek) && proof.behaviorUnits === INTEGRITY_CASE_RULES.behaviorUnitsPerRogueEvent
      && proof.qualityBps === INTEGRITY_CASE_RULES.qualityBps
      && proof.caseId === integrityCaseId(packet.companyId, proof.modelId, proof.week), 'Integrity dataset lost its exact model and event lineage.');
    const id = integrityPacketId(proof.caseId), row = cases.get(proof.caseId);
    if (row) check(row.mintedPacketId === id && row.behaviorUnits === proof.behaviorUnits && row.qualityBps === proof.qualityBps,
      'Integrity dataset differs from its recorded cases.');
    check(packet.rawUnits === proof.behaviorUnits && packet.behaviorUnits === proof.behaviorUnits && packet.broadUnits === 0
      && canonicalEqual(packet.sourceIds, [proof.caseId]) && canonicalEqual(packet.rights, { hosted: true, weights: true, feedback: false })
      && Object.values(packet.coverageBps).every(value => value === 0) && packet.advancedCoverageBps === undefined,
    'Integrity dataset changed its frozen units, domain coverage or licence.');
    if (packet.parentPacketId) check(canonicalEqual(data.packets[packet.parentPacketId]?.integrityCase, proof), 'Integrity data revision has no matching provenance.');
    else check(packet.id === id && packet.prepared && packet.readyUnits === proof.behaviorUnits && packet.qualityBps === proof.qualityBps,
      'Original integrity data has a changed identity or preparedness.');
  }
  for (const row of Object.values(world.factions.channels)) check(accepted(row.commandId, row.openedWeek) && row.openedWeek >= world.unlockedWeek,
    'An envoy channel must retain its accepted admission.');
  for (const row of Object.values(world.factions.accords)) check(accepted(row.commandId, row.startedWeek) && row.startedWeek >= world.unlockedWeek
    && row.untilWeek >= state.week && count(row.lastReviewWeek, state.week, row.startedWeek) && row.untilWeek - row.startedWeek <= 16,
  'An envoy accord must retain its accepted admission and fixed term.');
  for (const [key, row] of Object.entries(world.defense.partnerships)) {
    check(accepted(row.commandId, row.startedWeek) && row.startedWeek >= world.unlockedWeek && row.untilWeek >= state.week
      && row.untilWeek - row.startedWeek <= 16 && count(row.grantCents, Number.MAX_SAFE_INTEGER, 1)
      && charged('world-defence-paid:' + row.commandId, row.funderId, key, row.startedWeek, row.grantCents, 'expense')
      && charged('world-defence-received:' + row.commandId, row.partnerId, key, row.startedWeek, row.grantCents, 'receipt'),
    'Defence partnership must retain its balanced, paid programme grant.');
  }
  for (const programme of Object.values(world.defense.programmes)) {
    const weekly = programme.last;
    if (weekly === null) continue;
    check(count(weekly.week, state.week, world.unlockedWeek) && count(weekly.budgetCU, 64)
      && count(weekly.defenceCU, weekly.budgetCU) && count(weekly.developmentCU, weekly.budgetCU - weekly.defenceCU)
      && count(weekly.aid) && count(weekly.costCents), 'Defence programme work or aid exceeds its weekly budget.');
    if (weekly.costCents > 0) check(programme.companyId !== state.playerCompanyId && charged(`${programme.companyId}:world-defence:${weekly.week}`,
      programme.companyId, programme.companyId, weekly.week, weekly.costCents, 'expense'), 'Defence programme aid is missing its paid operations.');
  }
}
