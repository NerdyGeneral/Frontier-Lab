import { FACTION_IDS } from '../content/governance/factions-defense';
import { INTEL_RULES, INTEL_TOPICS } from '../content/governance/intelligence';
import { JURISDICTION_IDS } from '../content/governance/jurisdictions';
import { CONSORTIUMS, CONSORTIUM_TERM_WEEKS } from '../content/governance/tenders-consortiums';
import type { GameState } from '../contracts/types';
import { assertContainmentEvidence } from './world-containment-validation';

const fail = (message: string): never => { throw new Error('Governance ' + message + '.'); };
const range = (value: unknown, minimum: number, maximum: number) => typeof value === 'number' && Number.isSafeInteger(value)
  && value >= minimum && value <= maximum;
const record = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function assertWorldState(state: GameState): void {
  const world = state.slices.world, companies = state.slices.company.companies, models = state.slices.models.versions;
  const { governance, consortiums, containment, factions, defense, intelligence, actIV, history } = world;
  const isWeek = (value: unknown) => range(value, 0, state.week);
  const isMoney = (value: unknown) => range(value, 0, Number.MAX_SAFE_INTEGER);
  const isBps = (value: unknown) => range(value, 0, 10_000);
  const isCompany = (companyId: string) => Object.hasOwn(companies, companyId);
  const ownsModel = (modelId: string, owner: string) => isCompany(owner) && models[modelId]?.companyId === owner;
  const limitMap = <T>(items: Record<string, T>, valid: (item: T, id: string) => boolean) => record(items)
    && Object.entries(items).every(([id, item]) => valid(item, id));
  if (world.schema !== 1 || (world.unlockedWeek !== null && !isWeek(world.unlockedWeek)) || !record(actIV)
    || !range(actIV.streak, 0, 4) || (actIV.completedWeek !== null && !isWeek(actIV.completedWeek))
    || !isBps(world.pressureBps) || !isBps(world.stabilityBps) || !isMoney(world.rogueAlertUntilWeek)) fail('chapter fields are invalid');
  const industryCompletion = state.slices.industry.companies[state.playerCompanyId]?.actIIICompletedWeek;
  if (world.unlockedWeek !== null && (industryCompletion == null || industryCompletion >= world.unlockedWeek)) fail('chapter precedes Act III completion');
  if (!record(governance) || !record(containment) || !record(factions) || !record(defense) || !record(intelligence)) fail('records are incomplete');
  if (!Array.isArray(history) || history.length > 12 || history.some((row, index) => !isWeek(row.week)
    || index > 0 && row.week <= history[index - 1].week || !isBps(row.pressureBps) || !isBps(row.accessBps)
    || !isBps(row.maxCorruptionBps) || !range(row.threatStrength, 0, 100) || !isMoney(row.exposedModels))) fail('history is invalid');

  const { jurisdictions, certificates, grants, tenders } = governance;
  if (!record(jurisdictions) || Object.keys(jurisdictions).length !== JURISDICTION_IDS.length
    || JURISDICTION_IDS.some(id => {
      const row = jurisdictions[id];
      return !row || row.id !== id || !range(row.level, 0, 2) || !range(row.budgetCents, 0, 100_000_000) || !isBps(row.readinessBps)
        || !isMoney(row.aidTotal) || row.proposal !== null && (!range(row.proposal.level, 0, 2) || !isWeek(row.proposal.announcedWeek)
          || !range(row.proposal.effectiveWeek, row.proposal.announcedWeek + 1, row.proposal.announcedWeek + 2));
    })) fail('jurisdiction records are invalid');
  const currentCertificates = new Set<string>();
  if (!limitMap(certificates, (item, id) => {
    const key = `${item.jurisdictionId}:${item.companyId}:${item.modelId}`;
    const audit = state.slices.models.reports[item.auditReportId];
    if (item.id !== id || ![key, `${key}:${item.commandId}`].includes(id) || !JURISDICTION_IDS.includes(item.jurisdictionId)
      || !ownsModel(item.modelId, item.companyId) || audit?.modelId !== item.modelId || audit.companyId !== item.companyId
      || audit.suiteId !== 'character-audit-1' || !range(item.level, 1, 2) || !isMoney(item.feePaidCents)
      || !state.slices.company.postedFacts[`government-certification:${item.commandId}`]
      || !isWeek(item.issuedWeek) || !['valid', 'suspended', 'superseded'].includes(item.status)) return false;
    if (item.status !== 'valid') return true;
    if (currentCertificates.has(key)) return false;
    currentCertificates.add(key);
    return true;
  })) fail('certificate evidence is invalid');
  if (!limitMap(grants, (row, key) => key === `${row.jurisdictionId}:${row.companyId}` && JURISDICTION_IDS.includes(row.jurisdictionId)
    && ownsModel(row.modelId, row.companyId) && isWeek(row.week) && range(row.amountCents, 1, Number.MAX_SAFE_INTEGER)
    && !!state.slices.company.postedFacts[`government-grant:${row.commandId}`])) fail('public grant is invalid');
  const openJurisdictions = new Set<string>();
  if (!range(governance.nextTenderSerial, 1, Number.MAX_SAFE_INTEGER) || !limitMap(tenders, (row, id) => {
    if (row.id !== id || id !== `tender-${row.serial}` || !range(row.serial, 1, governance.nextTenderSerial - 1) || !isWeek(row.openedWeek)
      || !range(row.closesWeek, row.openedWeek + 1, row.openedWeek + 2) || !JURISDICTION_IDS.includes(row.jurisdictionId)
      || !range(row.level, 1, 2) || !isMoney(row.ceilingCents) || !['research', 'operations'].includes(row.kind)
      || !['open', 'unawarded', 'delivering', 'delivered', 'forfeited'].includes(row.status)
      || !limitMap(row.bids, (bid, company) => bid.companyId === company && ownsModel(bid.modelId, company)
        && range(bid.priceBps, 7000, 10_000) && bid.priceBps % 100 === 0 && isWeek(bid.week) && typeof bid.withdrawn === 'boolean')) return false;
    if (row.status === 'open' || row.status === 'delivering') {
      if (openJurisdictions.has(row.jurisdictionId)) return false;
      openJurisdictions.add(row.jurisdictionId);
    }
    const award = row.award;
    if (row.status === 'open' || row.status === 'unawarded') return award === null;
    if (!award || !ownsModel(award.modelId, award.companyId) || !range(award.amountCents, 0, row.ceilingCents) || !isBps(award.scoreBps)
      || !isBps(award.fitBps) || !range(award.companyPoints, 0, 96) || !range(award.partnerPoints, 0, Math.floor(award.companyPoints / 2))) return false;
    const points = award.companyPoints + award.partnerPoints;
    return points <= 96 && (row.status === 'delivered' ? points === 96 && isWeek(award.deliveredWeek) : points < 96 && award.deliveredWeek === null);
  })) fail('public tender records are invalid');
  if (!limitMap(consortiums, (row, company) => row.companyId === company && ownsModel(row.modelId, company)
    && Object.hasOwn(CONSORTIUMS, row.consortiumId) && JURISDICTION_IDS.includes(row.sponsorId) && isWeek(row.startedWeek)
    && row.endWeek === row.startedWeek + CONSORTIUM_TERM_WEEKS && isMoney(row.duesPaidCents) && range(row.termQuotaCUw, 1, Number.MAX_SAFE_INTEGER)
    && range(row.weeklyMatchCUw, 1, row.termQuotaCUw) && range(row.matchedCUw, 0, row.termQuotaCUw))) fail('consortium membership is invalid');

  const { restoring, threat, integrityCases, recentRogue, last } = containment;
  if (!limitMap(containment.corruptionBps, (value, id) => Object.hasOwn(models, id) && range(value, 1, 10_000))
    || !limitMap(restoring, (row, id) => Object.hasOwn(models, id) && range(row.untilWeek, state.week + 1, state.week + 2) && isMoney(row.feePaidCents))
    || !limitMap(containment.defenderLimitCU, (value, id) => isCompany(id) && range(value, 1, 64))
    || !limitMap(containment.rogueCount, (value, id) => isCompany(id) && isMoney(value))
    || !limitMap(containment.restoredCount, (value, id) => isCompany(id) && isMoney(value))
    || !isMoney(containment.resolvedCount) || !isMoney(containment.nextCrisisWeek)
    || !Array.isArray(integrityCases) || integrityCases.length > 24 || integrityCases.some(row => !ownsModel(row.modelId, row.companyId) || !isWeek(row.week))
    || !Array.isArray(recentRogue) || recentRogue.length > 16 || recentRogue.some(row => !ownsModel(row.modelId, row.companyId) || !isWeek(row.week))
    || last !== null && (!isWeek(last.week) || !Array.isArray(last.changes) || last.changes.length > 64
      || last.changes.some(change => !ownsModel(change.modelKey, change.companyId) || !isBps(change.before) || !isBps(change.after)))) fail('containment records are invalid');
  if (threat !== null && (!isWeek(threat.startWeek) || !range(threat.strength, 1, 100)
    || threat.factionId !== null && !FACTION_IDS.includes(threat.factionId) || !['external', 'owned', 'rival'].includes(threat.origin)
    || (threat.origin === 'external' ? threat.sourceModelId !== null || threat.sourceCompanyId !== null
      : !threat.sourceModelId || !threat.sourceCompanyId || !ownsModel(threat.sourceModelId, threat.sourceCompanyId)))) fail('threat source is invalid');

  const channels = new Set<string>();
  if (!record(factions.rows) || Object.keys(factions.rows).length !== FACTION_IDS.length || FACTION_IDS.some(id => {
    const row = factions.rows[id];
    return !row || row.id !== id || !range(row.alignment, 0, 99) || !range(row.capabilityBps, 0, 9900)
      || !range(row.computeCU, 1, 512) || !range(row.reserve, 0, 1_000_000) || !limitMap(row.standing, (value, company) => isCompany(company) && range(value, 0, 100));
  }) || !limitMap(factions.channels, (row, key) => {
    if (channels.has(row.companyId) || key !== `${row.companyId}:${row.factionId}` || !isCompany(row.companyId)
      || !FACTION_IDS.includes(row.factionId) || !isWeek(row.openedWeek)) return false;
    channels.add(row.companyId);
    return true;
  }) || !limitMap(factions.accords, (row, key) => key === `${row.companyId}:${row.factionId}` && FACTION_IDS.includes(row.factionId)
    && ownsModel(row.envoyModelId, row.companyId) && isBps(row.envoyFitBps) && isWeek(row.startedWeek) && range(row.untilWeek - row.startedWeek, 13, 17))) fail('faction records are invalid');
  if (!limitMap(defense.programmes, (row, id) => row.companyId === id && isCompany(id) && isBps(row.readinessBps) && isMoney(row.totalAid))
    || !limitMap(defense.partnerships, (row, id) => id === `${row.funderId}:${row.partnerId}` && isCompany(row.partnerId)
      && ownsModel(row.envoyModelId, row.funderId) && row.partnerId !== row.funderId && isWeek(row.startedWeek)
      && range(row.untilWeek - row.startedWeek, 13, 17) && range(row.shareBonusBps, 800, 1600) && isMoney(row.grantCents))) fail('defense records are invalid');

  const reportCounts = new Map<string, number>();
  if (!limitMap(intelligence.pointsByCompany, (value, id) => isCompany(id) && range(value, 0, INTEL_RULES.maxStoredPoints))
    || !range(intelligence.nextSerial, 1, Number.MAX_SAFE_INTEGER) || !limitMap(intelligence.reports, (row, id) => {
      const serial = Number(id.slice(6));
      const count = (reportCounts.get(row.companyId) ?? 0) + 1;
      reportCounts.set(row.companyId, count);
      const terms = Object.hasOwn(INTEL_TOPICS, row.topic) ? INTEL_TOPICS[row.topic] : undefined;
      return row.id === id && id === `intel-${serial}` && range(serial, 1, intelligence.nextSerial - 1) && count <= INTEL_RULES.maxReportsPerCompany
        && isCompany(row.companyId) && isCompany(row.targetCompanyId) && row.companyId !== row.targetCompanyId && !!terms
        && range(row.bandBps, INTEL_RULES.minBandBps, INTEL_RULES.maxBandBps) && isBps(row.analystFitBps) && isWeek(row.commissionedWeek)
        && row.feePaidCents === terms.feeCents && row.pointsSpent === terms.points && !!state.slices.company.postedFacts[`world-intel:${id}:fee`]
        && (row.topic === 'tender' ? typeof row.tenderId === 'string' : row.tenderId === null)
        && typeof row.detectedByTarget === 'boolean'
        && (row.deliveredWeek === null ? row.payload === null && !row.detectedByTarget : isWeek(row.deliveredWeek)
          && row.deliveredWeek >= row.commissionedWeek + INTEL_RULES.deliveryWeeks && row.payload?.topic === row.topic);
    })) fail('intelligence records are invalid');
  if (world.unlockedWeek === null && (history.length || actIV.streak || actIV.completedWeek !== null || threat || world.pressureBps
    || Object.keys(certificates).length || Object.keys(tenders).length || Object.keys(containment.corruptionBps).length
    || Object.keys(intelligence.reports).length || Object.keys(consortiums).length)) fail('activity precedes the chapter opening');
  assertContainmentEvidence(state);
}
