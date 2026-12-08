import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { IncidentRecord } from '../src/contracts/fleet';
import { createInitialState, getGameView } from '../src/core/index';
import { PublicTrustPanel } from '../src/ui/public-trust-panel';
import { StudioIncidentSelectionProvider, StudioEntryTaskProvider } from '../src/ui/studio-interaction-context';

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
    compensation: null, resolvedWeek: null, trustRecoveredBps: 0, caseUnits: 0 };
  const resolved: IncidentRecord = { ...open, id: 'resolved-incident', week: 11, type: 'over-refusal', status: 'compensated',
    resolvedWeek: 12, compensation: { commandId: 'compensation-command', costCents: 16_000 }, trustRecoveredBps: 15, trustLossBps: 30 };
  const rival = { ...open, id: 'private-rival-incident', companyId: 'atlas', type: 'unsafe-answer' as const };
  game.slices.fleet.incidents = { [open.id]: open, [resolved.id]: resolved, [rival.id]: rival };
  return { game, open, resolved, rival };
}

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
  assert.match(html, /Compensated in Week 12/);
  assert.match(html, /Compensation paid<\/dt><dd>\$160/);
  assert.doesNotMatch(html, /data-studio-review="respond_to_incident"/);
  const unavailable = render(rival.id);
  assert.match(unavailable, /This incident is unavailable in the current lab/);
  assert.doesNotMatch(unavailable, /data-studio-review="respond_to_incident"/);
});

test('the response task starts with an actionable incident ahead of a newer settled one', () => {
  const { game } = incidents();
  const html = renderToStaticMarkup(<StudioEntryTaskProvider value="respond-incident">
    <PublicTrustPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
  </StudioEntryTaskProvider>);
  assert.match(html, /Respond by Week 14/);
  assert.match(html, /data-studio-review="respond_to_incident"/);
});

test('an older exact incident is selected on its own list page', () => {
  const { game, open, resolved } = incidents();
  for (let index = 0; index < 8; index++) {
    const id = `more-recent-${index}`;
    game.slices.fleet.incidents[id] = { ...resolved, id };
  }
  const html = renderToStaticMarkup(<StudioEntryTaskProvider value="respond-incident">
    <StudioIncidentSelectionProvider value={{ intentId: 1, incidentId: open.id }}>
      <PublicTrustPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />
    </StudioIncidentSelectionProvider>
  </StudioEntryTaskProvider>);
  assert.match(html, /9–10 of 10/);
  assert.match(html, /Respond by Week 14/);
});
