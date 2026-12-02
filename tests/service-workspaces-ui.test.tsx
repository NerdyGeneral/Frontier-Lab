import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CustomerBrief } from '../src/contracts/customer-briefs';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import { AgentsPanel } from '../src/ui/agent-panels';
import { CustomerBriefsPanel, deliveryLink } from '../src/ui/customer-briefs-panel';
import { SystemsBriefsPanel, resolveSystemsOfferSelection } from '../src/ui/systems-briefs-panel';
import { ChapterPanel } from '../src/ui/chapter-panel';
import { getBriefModelProgress } from '../src/modules/customer-briefs';
import { initializeCompanyProgression } from '../src/modules/progression-state';
import { AI_SYSTEMS_CONTENT_VERSION } from '../src/core/ai-systems-version';
import { getSystemsBriefOffers } from '../src/modules/systems-briefs';

function fixture() {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}
const noAction = () => assert.fail('Browsing a workspace must not queue a command.');

test('Agent services retain forms while presenting one task view and bounded histories', () => {
  const game = fixture(), hash = canonicalStateHash(game);
  const html = renderToStaticMarkup(<AgentsPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />);
  assert.doesNotMatch(html, /<(details|summary)\b/);
  for (const label of ['Jobs', 'Accept an order', 'Billing', 'Methods &amp; recovery']) assert.ok(html.includes('>' + label + '</button>'));
  assert.match(html, /Permissions and limits/);
  assert.match(html, /Estimated resources/);
  assert.match(html, /role="group" aria-label="Choose an agent job"/);
  const jobButtons = html.match(/class="agent-job-selector"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
  assert.ok((jobButtons.match(/<button /g) ?? []).length <= 6);
  const tabs = [...html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)];
  assert.ok(tabs.length >= 4);
  for (const [button] of tabs) assert.doesNotMatch(button, /disabled=/, 'Read-only players can browse.');
  assert.equal(canonicalStateHash(game), hash);
});

test('Customer offers show one renewable offer at a time and keep history in its own view', () => {
  const game = fixture();
  const html = renderToStaticMarkup(<SystemsBriefsPanel game={game} canAct={false} onQueue={noAction} view="offers" />);
  assert.equal((html.match(/<article /g) ?? []).length, 1);
  assert.match(html, /Compare a client offer/);
  assert.doesNotMatch(html, /Systems delivery history|Client relationships and earned access|<details/);
  const all = renderToStaticMarkup(<CustomerBriefsPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />);
  assert.doesNotMatch(all, /<(details|summary)\b/);
  assert.equal((all.match(/role="tabpanel"/g) ?? []).length, 4);
  assert.equal((all.match(/role="tabpanel"[^>]* hidden=""/g) ?? []).length, 3);
});

test('a first agent order is visible in the retained empty Jobs view', () => {
  const game = fixture();
  game.slices.agents.jobs = {};
  const html = renderToStaticMarkup(<AgentsPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />);
  assert.match(html, /aria-pressed="true"[^>]*>Active &amp; approval/);
  assert.match(html, /No active jobs/);
});

test('historical commission rules do not promise unsupported acquisition bonuses', () => {
  const game = fixture();
  game.contentVersion = AI_SYSTEMS_CONTENT_VERSION;
  const html = renderToStaticMarkup(<SystemsBriefsPanel game={game} canAct={false} onQueue={noAction} view="relationships" />);
  assert.match(html, /original commission rules/);
  assert.doesNotMatch(html, /12%|25%/);
});

test('an expired explicit client offer cannot silently accept a different client', () => {
  const offers = getSystemsBriefOffers(fixture());
  assert.ok(offers.length > 1);
  assert.equal(resolveSystemsOfferSelection(offers, '').offer, offers[0]);
  assert.equal(resolveSystemsOfferSelection(offers, offers[1].id).offer, offers[1]);
  assert.deepEqual(resolveSystemsOfferSelection(offers, 'expired-window-offer'), { offer: undefined, unavailable: true });
});

test('an active delivery deadline and blocker remain visible outside the selected view', () => {
  const game = fixture();
  game.slices.campaign.customerBriefs = { 'consultancy-pilot': { id: 'consultancy-pilot', startedWeek: game.week,
    deadlineWeek: game.week + 2, finishedWeek: null, status: 'active', qualifyingWeeks: 0,
    feedback: 'Waiting for the new model evaluation.', targetId: null, contractGeneration: 0, baselineCostCents: 0 } };
  const html = renderToStaticMarkup(<CustomerBriefsPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />);
  const strip = html.match(/<aside class="brief-active-status"[\s\S]*?<\/aside>/)?.[0];
  assert.ok(strip);
  assert.match(strip, /Due Week/); assert.match(strip, /Waiting for the new model evaluation/);
  assert.ok(html.indexOf(strip) < html.indexOf('role="tablist"'));
  assert.doesNotMatch(strip, /hidden=""|disabled=""/);
});

test('Pilot next action requires qualifying evidence for the newly trained model', () => {
  const game = fixture();
  const brief: CustomerBrief = { id: 'consultancy-pilot', startedWeek: game.week, deadlineWeek: game.week + 20,
    finishedWeek: null, status: 'active', qualifyingWeeks: 0, feedback: '', targetId: null, contractGeneration: 0, baselineCostCents: 0 };
  const original = Object.values(game.slices.models.trainingRuns).find(run => run.companyId === game.playerCompanyId && run.status === 'complete' && run.outputModelId);
  assert.ok(original);
  const freshRun = { ...original, id: 'ui-regression-new-run', startedWeek: game.week };
  game.slices.models.trainingRuns[freshRun.id] = freshRun;
  const view = getGameView(game);
  assert.ok(view.progress.evaluated, 'An older evaluated model reproduces the original misleading route.');
  const props = { game, view, canAct: false, onQueue: noAction };
  assert.equal(getBriefModelProgress(game, brief).tested.size, 0);
  assert.deepEqual(deliveryLink(brief, props), { href: '#models', label: 'Test the new model' });
  const report = Object.values(game.slices.models.reports).find(item => item.companyId === game.playerCompanyId && item.heldOut && item.basicChatEligible && !item.scenarioStart);
  assert.ok(report);
  game.slices.models.reports['ui-regression-new-report'] = { ...report, id: 'ui-regression-new-report', modelId: freshRun.outputModelId!, week: game.week };
  assert.ok(getBriefModelProgress(game, brief).tested.has(freshRun.outputModelId));
  assert.deepEqual(deliveryLink(brief, props), { href: '#product', label: 'Launch Basic Chat' });
  game.slices.models.reports['ui-regression-new-report'].scenarioStart = true;
  assert.equal(deliveryLink(brief, props).href, '#models');
});

test('Company chapters expose one selected chapter with accessible requirement status', () => {
  const game = fixture();
  initializeCompanyProgression(game);
  const html = renderToStaticMarkup(<ChapterPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />);
  assert.equal((html.match(/<article /g) ?? []).length, 1);
  assert.doesNotMatch(html, /<details/);
  assert.match(html, /Inspect chapter/);
  assert.match(html, /class="visually-hidden">(?:Met: |Still needed: )/);
  assert.doesNotMatch(html.match(/<select[^>]*id="company-chapter"[^>]*>/)?.[0] ?? '', /disabled=/);
});
