import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { INCIDENT_RULES } from '../src/content/incidents';
import type { IncidentRecord } from '../src/contracts/fleet';
import { lateTrustRecoveryBps, promptTrustCostBps } from '../src/modules/incidents';
import { createInitialState, getGameView } from '../src/core/index';
import { PublicTrustPanel } from '../src/ui/public-trust-panel';
import { StudioIncidentSelectionProvider, StudioEntryTaskProvider } from '../src/ui/studio-interaction-context';
import { getStudioSection } from '../src/core/studio-navigation';
import { ReputationScreen, reputationPartFor } from '../src/ui/reputation-screen';

const noAction = () => assert.fail('Rendering must not queue incident responses.');

function incidents() {
  const game = structuredClone(createInitialState());
  const owner = game.playerCompanyId;
  const model = Object.values(game.slices.models.versions).find(version => version.companyId === owner)!;
  game.week = 12;
  game.slices.company.companies[owner].finance.revenueWindow = [{ week: 8, recurringCents: 65_000, incidentCostCents: 0 }];
  const open: IncidentRecord = { id: 'open-incident', companyId: owner, week: 10, type: 'confident-error',
    source: { kind: 'slot', assignmentId: owner + ':support-agent', slotId: 'support-agent', modelId: model.id },
    responseCostCents: 18_000, trustLossBps: 50, status: 'open', respondByWeek: 14, investigation: null,
    compensation: null, resolvedWeek: null, trustRecoveredBps: 0, caseUnits: 0,
    promptUntilWeek: 10 + INCIDENT_RULES.promptResponseWeeks, trustCharge: null };
  // Answered at the first decision point: the smaller prompt charge, no late recovery.
  const resolved: IncidentRecord = { ...open, id: 'resolved-incident', week: 11, type: 'over-refusal', status: 'compensated', trustLossBps: 30,
    resolvedWeek: 12, compensation: { commandId: 'compensation-command', costCents: 16_000 }, trustRecoveredBps: 0,
    promptUntilWeek: 11 + INCIDENT_RULES.promptResponseWeeks, trustCharge: { week: 12, bps: promptTrustCostBps({ trustLossBps: 30 }, 'compensate'), prompt: true } };
  const rival = { ...open, id: 'private-rival-incident', companyId: 'atlas', type: 'unsafe-answer' as const };
  game.slices.fleet.incidents = { [open.id]: open, [resolved.id]: resolved, [rival.id]: rival };
  return { game, open, resolved, rival };
}

const points = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' pp';
function renderIncident(game: ReturnType<typeof incidents>['game'], incidentId: string) {
  return renderToStaticMarkup(<StudioEntryTaskProvider value="respond-incident">
    <StudioIncidentSelectionProvider value={{ intentId: 1, incidentId }}>
      <PublicTrustPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
    </StudioIncidentSelectionProvider>
  </StudioEntryTaskProvider>).replaceAll('&#x27;', "'");
}

test('a new incident shows what each prompt response costs and saves', () => {
  const { game, open } = incidents();
  const fresh: IncidentRecord = { ...open, id: 'fresh-incident', week: game.week, respondByWeek: game.week + INCIDENT_RULES.respondWeeks,
    promptUntilWeek: game.week + INCIDENT_RULES.promptResponseWeeks };
  game.slices.fleet.incidents[fresh.id] = fresh;
  const html = renderIncident(game, fresh.id);
  for (const response of ['investigate', 'compensate'] as const) {
    const line = `Respond this week: trust −${points(promptTrustCostBps(fresh, response))} instead of −${points(fresh.trustLossBps)}</strong>, and this week's trust gain is kept.`;
    assert.ok(html.includes(line), response + ': ' + line);
  }
  assert.ok(promptTrustCostBps(fresh, 'compensate') < fresh.trustLossBps && promptTrustCostBps(fresh, 'investigate') < fresh.trustLossBps);
  assert.match(html, new RegExp(`A response chosen by Week ${fresh.promptUntilWeek - 1} counts as prompt`));
  assert.match(html, /Trust at stake/);
  assert.match(html, /data-studio-review="respond_to_incident"[^>]*>Compensate customers/);
});

test('an incident past its prompt window says so and offers only the late recovery', () => {
  const { game, open } = incidents();
  const waiting = renderIncident(game, open.id);
  assert.match(waiting, /Past the prompt window: the full −0\.5 pp and that week's trust gain are charged at the next weekly boundary/);
  assert.doesNotMatch(waiting, /Respond this week/);
  const charged: IncidentRecord = { ...open, id: 'charged-incident', week: 9, respondByWeek: 13, promptUntilWeek: 9 + INCIDENT_RULES.promptResponseWeeks,
    trustCharge: { week: 9 + INCIDENT_RULES.promptResponseWeeks + 1, bps: open.trustLossBps, prompt: false } };
  game.slices.fleet.incidents[charged.id] = charged;
  const html = renderIncident(game, charged.id);
  assert.match(html, new RegExp(`Past the prompt window: the full −0\\.5 pp was charged in Week ${charged.trustCharge!.week} and that week's trust gain was lost`));
  assert.ok(html.includes(`Late response: restores ${points(lateTrustRecoveryBps(charged, 'compensate'))} of the ${points(charged.trustLossBps)} already lost when the payment settles.`));
  assert.ok(html.includes(`Late response: restores ${points(lateTrustRecoveryBps(charged, 'investigate'))} of the ${points(charged.trustLossBps)} already lost when the investigation completes.`));
  assert.doesNotMatch(html, /Respond this week/);
});

test('an exact incident intent opens its two response paths and never shows rival incidents', () => {
  const { game, open } = incidents();
  const html = renderToStaticMarkup(<StudioEntryTaskProvider value="respond-incident">
    <StudioIncidentSelectionProvider value={{ intentId: 1, incidentId: open.id }}>
      <PublicTrustPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
    </StudioIncidentSelectionProvider>
  </StudioEntryTaskProvider>);
  assert.match(html, /Respond by Week 14/);
  assert.match(html, /2 weeks remaining/);
  assert.match(html, /data-studio-review="respond_to_incident"[^>]*>Investigate incident/);
  assert.match(html, /data-studio-review="respond_to_incident"[^>]*>Compensate customers/);
  assert.match(html, /Compensate customers[^<]*<span[^>]*> · \$360/);
  assert.doesNotMatch(html, /private-rival-incident/);
});

test('resolved incident responses show their settlement and an unavailable deep link does not select another record', () => {
  const { game, resolved, rival } = incidents();
  const render = (incidentId: string) => renderToStaticMarkup(<StudioEntryTaskProvider value="respond-incident">
    <StudioIncidentSelectionProvider value={{ intentId: 1, incidentId }}>
      <PublicTrustPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
    </StudioIncidentSelectionProvider>
  </StudioEntryTaskProvider>);
  const html = render(resolved.id);
  // History is a list with the chosen incident's facts beside it: the linked one is the chosen row.
  assert.match(html, /<li data-selected="true" data-record-id="resolved-incident"><button type="button" class="side-detail-row" aria-expanded="true" aria-controls="incident-resolved-incident"/);
  const row = html.slice(html.indexOf('<div class="side-detail-body" id="incident-' + resolved.id + '"'));
  assert.match(row, /^<div class="side-detail-body" id="incident-resolved-incident" tabindex="-1" data-focused="true">/, 'the linked history row opens');
  assert.match(row, /Compensated in Week 12/);
  assert.match(row, /Compensation paid<\/dt><dd>\$160/);
  assert.ok(row.replaceAll('&#x27;', "'").includes(`Answered promptly: trust −${points(resolved.trustCharge!.bps)} instead of −${points(resolved.trustLossBps)}, and that week's trust gain was kept.`));
  assert.doesNotMatch(row.slice(0, row.indexOf('</li>')), /data-studio-review="respond_to_incident"/, 'a settled incident has no response buttons');
  const unavailable = render(rival.id);
  assert.match(unavailable, /This incident is unavailable in the current lab/);
  assert.doesNotMatch(unavailable, /data-focused/, 'no other incident is picked in its place');
  assert.doesNotMatch(unavailable, /private-rival-incident/);
});

test('the response task starts with an actionable incident ahead of a newer settled one', () => {
  const { game } = incidents();
  const html = renderToStaticMarkup(<StudioEntryTaskProvider value="respond-incident">
    <PublicTrustPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
  </StudioEntryTaskProvider>);
  assert.match(html, /Respond by Week 14/);
  assert.match(html, /data-studio-review="respond_to_incident"/);
});

test('open incidents lead the page and a link to an old incident shows it beyond the first ten', () => {
  const { game, open, resolved } = incidents();
  for (let index = 0; index < 12; index++) {
    const id = `more-recent-${index}`;
    game.slices.fleet.incidents[id] = { ...resolved, id, week: 11 };
  }
  const oldest: IncidentRecord = { ...resolved, id: 'oldest-incident', week: 2, resolvedWeek: 3 };
  game.slices.fleet.incidents[oldest.id] = oldest;
  const render = (incidentId?: string) => renderToStaticMarkup(incidentId ? <StudioIncidentSelectionProvider value={{ intentId: 1, incidentId }}>
    <PublicTrustPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
  </StudioIncidentSelectionProvider> : <PublicTrustPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />);
  const plain = render();
  const order = ['id="public-trust-trust"', 'id="incident-' + open.id + '"', 'id="public-trust-history"'].map(marker => plain.indexOf(marker));
  assert.ok(order.every(index => index >= 0)); assert.deepEqual([...order].sort((a, b) => a - b), order);
  // One page of history rows (sized to the window on a desktop; ten without a layout), newest first, with a pager.
  const history = (html: string) => html.slice(html.indexOf('id="public-trust-history"'));
  assert.equal((history(plain).match(/ data-record-id="/g) ?? []).length, 10);
  assert.doesNotMatch(plain, /oldest-incident/);
  assert.match(history(plain), /aria-label="Incident history pages".*1–10 of 14/);
  const linked = render(oldest.id);
  assert.match(linked, /<div class="side-detail-body" id="incident-oldest-incident" tabindex="-1" data-focused="true">/);
  assert.match(history(linked), /11–14 of 14/, 'the link turns to the page that holds the incident');
  assert.match(linked, /14 of 14 incidents/);
  assert.doesNotMatch(plain, /<select/, 'two incident types are filtered with buttons, not a dropdown');
});

test('investigating says Design points, the same label the engine quote uses', () => {
  const { game, open } = incidents();
  const html = renderIncident(game, open.id);
  assert.match(html, /Uses 20 Design points over at least 2 weeks/);
  assert.match(html, /Investigate with 20 Design points/);
  assert.doesNotMatch(html, /ML engineering/);
});

test('Reputation is one page: trust, open incidents, history, then the journal; a new lab opens on trust', () => {
  const fresh = createInitialState();
  const screen = (game: typeof fresh, requestedPanel: 'public-trust' | 'company-log' | null) => renderToStaticMarkup(<ReputationScreen game={game} view={getGameView(game)} canAct onQueue={noAction}
    section={getStudioSection('reputation')} requestedPanel={requestedPanel} intent={null} requestId={1} paused={false} onOpenPanel={() => undefined} />);
  const html = screen(fresh, null);
  const order = ['<h2>Reputation</h2>', 'id="reputation-trust"', 'id="reputation-incidents"', 'id="reputation-history"', 'id="reputation-journal"'].map(marker => html.indexOf(marker));
  assert.ok(order.every(index => index >= 0), 'every part is on the page'); assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(html, /Incident monitoring begins/);
  assert.match(html, /No incidents need a response/);
  assert.equal(reputationPartFor(null, null), 'trust');
  assert.equal(reputationPartFor('public-trust', null), 'trust');
  assert.equal(reputationPartFor('company-log', null), 'journal', 'old journal links land on the journal part');
  assert.equal(reputationPartFor(null, 'respond-incident'), 'incidents', 'the respond-incident task lands on open incidents');
  const { game } = incidents();
  assert.match(screen(game, 'company-log'), /Open incidents · 1/);
});
