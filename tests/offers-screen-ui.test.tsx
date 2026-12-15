import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { CONTENT } from '../src/content/catalog';
import { SEGMENT_BY_ID } from '../src/content/wave2-market';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { advanceWeek, canonicalStateHash, createInitialState, deserializeState, getGameView, submitCommand } from '../src/core/index';
import { rankStudioMenuResults } from '../src/core/studio-menu-catalog';
import { getStudioSection, getStudioSectionForPanel, resolveStudioHash } from '../src/core/studio-navigation';
import type { StudioIntent, StudioPanelId } from '../src/core/studio-tasks';
import { getModelTable } from '../src/modules/model-scorecard';
import { getProductView } from '../src/modules/products';
import { getOfferDemandBreakdown, getOfferGrowthLimit, previewOfferOverlap } from '../src/modules/offer-insights';
import { OffersScreen as LazyOffersScreen } from '../src/ui/lazy-panels';
import type { StudioSectionScreenProps } from '../src/ui/studio-section-screens';
import { STUDIO_SECTION_SCREENS } from '../src/ui/studio-section-screens';
import { getCanaryCandidateFixture } from './fixtures/wave27-canary';

// The screen modules are compiled here so ActionControl can be replaced by a recorder: every
// table, selector and form is production code, and each recorded action is the exact command a
// player would confirm.
type Recorded = { label: string; payload: CommandPayload | null; extraDisabled?: boolean; canAct: boolean; emptyReason?: string };
const SCREEN_MODULES = ['./offers-screen', './offer-change-model', './offer-forms'];
const screenFile = new URL('../src/ui/offers-screen.tsx', import.meta.url), requireUi = createRequire(screenFile);
const realComponents = requireUi('./components');
const context = requireUi('./studio-interaction-context');
const actions: Recorded[] = [];
function ActionRecorder(props: Recorded) {
  actions.push({ label: props.label, payload: props.payload, extraDisabled: props.extraDisabled, canAct: props.canAct, emptyReason: props.emptyReason });
  return <span data-recorded-action={props.label} data-disabled={!props.canAct || !props.payload || props.extraDisabled ? 'true' : undefined}>{props.label}</span>;
}
const compiled = new Map<string, Record<string, unknown>>();
function load(name: string): Record<string, unknown> {
  if (compiled.has(name)) return compiled.get(name)!;
  const file = new URL('../src/ui/' + name.slice(2) + '.tsx', import.meta.url);
  const source = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as Record<string, unknown> };
  compiled.set(name, module.exports);
  new Function('require', 'module', 'exports', source)((id: string) => id === './components' ? { ...realComponents, ActionControl: ActionRecorder }
    : SCREEN_MODULES.includes(id) ? load(id) : requireUi(id), module, module.exports);
  return module.exports;
}
const screen = load('./offers-screen') as {
  growthLimitSentence: typeof import('../src/ui/offers-screen').growthLimitSentence;
  OfferSettingsPart: typeof import('../src/ui/offers-screen').OfferSettingsPart;
  OffersScreen: ComponentType<StudioSectionScreenProps>;
  OfferBillingPart: ComponentType<{ game: GameState; view: ReturnType<typeof getGameView>; canAct: boolean; onQueue: () => void; offerId: string; onOpenPanel: () => void }>;
  offersRequestFor: (game: GameState, panel: StudioPanelId | null, intent: StudioIntent | null) => { part: string; offerId: string | null; tab: string; newKind: string; candidateId: string | null } | null;
  offersTabFor: (part: string) => string;
};
/** The tab the screen has open: every part stays mounted, and only the open tab's part is shown. */
function openOffersTab(html: string) {
  const parts = [...html.matchAll(/<section class="sites-section offers-part[^"]*" id="([^"]+)" role="tabpanel" aria-labelledby="([^"]+)"( hidden="")?>/g)];
  assert.deepEqual(parts.map(part => part[1]), ['offers-all', 'offers-new', 'offers-appliances'], 'Every part of the screen stays mounted');
  for (const [, id, tab] of parts) assert.equal(tab, id + '-tab', 'Each part is labelled by its tab');
  const open = parts.filter(part => !part[3]).map(part => part[1]);
  assert.equal(open.length, 1, 'Exactly one tab is open');
  assert.match(html, new RegExp('<button type="button" role="tab" id="' + open[0] + '-tab" aria-selected="true" aria-controls="' + open[0] + '"'));
  return open[0];
}
/** The labels of the screen's own row of tabs. */
const screenTabLabels = (html: string) => [...html.split('role="tablist" aria-label="Offers">')[1].split('</div>')[0].matchAll(/<button type="button" role="tab"[^>]*>([^<]*)<\/button>/g)].map(match => match[1]);

const noAction = () => assert.fail('Rendering must not queue a command');
const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;|&#39;|’/g, '\'').replace(/\s+/g, ' ').trim();
function render(game: GameState, options: { panel?: StudioPanelId | null; intent?: StudioIntent | null; canAct?: boolean; launch?: unknown; wrap?: (node: ReactNode) => ReactNode } = {}) {
  actions.length = 0;
  const node = <screen.OffersScreen game={game} view={getGameView(game)} canAct={options.canAct ?? true} onQueue={noAction} paused section={getStudioSection('offers')}
    requestedPanel={options.panel ?? null} intent={options.intent ?? null} requestId={0} onOpenPanel={noAction} />;
  const tasks = { prepareData: noAction, evaluateModel: noAction, launchBasicChat: noAction, reviewResources: noAction, hireStaff: noAction, assignStaff: noAction };
  return renderToStaticMarkup(<context.StudioTaskActionsProvider value={tasks}>
    <context.StudioLaunchSelectionProvider value={options.launch ?? null}>{options.wrap ? options.wrap(node) : node}</context.StudioLaunchSelectionProvider>
  </context.StudioTaskActionsProvider>);
}
const action = (label: string | RegExp) => {
  const found = actions.find(item => typeof label === 'string' ? item.label === label : label.test(item.label));
  assert.ok(found, 'Expected the action ' + label + '; saw ' + actions.map(item => item.label).join(' | '));
  return found;
};

function fixture(name: string): GameState {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}
let lateSave: GameState | undefined;
const late = () => structuredClone(lateSave ??= fixture('wave12-snapshot.json'));
const ownOffer = (game: GameState, kind: string) => Object.values(game.slices.products.offers).find(offer => offer.companyId === game.playerCompanyId && offer.kind === kind && offer.retiredWeek === undefined)!;
let candidateFixture: ReturnType<typeof getCanaryCandidateFixture> | undefined;
const replacement = () => (candidateFixture ??= getCanaryCandidateFixture('qualifying'));
let ids = 0;
function submit(game: GameState, payload: CommandPayload) {
  const result = submitCommand(game, payload, CONTENT, 'offers-ui-' + ids++);
  assert.ok(result.accepted, payload.kind + ': ' + result.reason?.message);
  return result.state;
}
function step(game: GameState) { const tick = advanceWeek(game, CONTENT); assert.ok(tick.accepted, tick.reason?.message); return tick.state; }
/** The screen without the folded rows that mount panels shared with Customers & contracts
 * (audience, guardrails, API services); those keep their own controls. */
function ownParts(html: string) {
  let out = '', depth = 0, skipping = 0;
  for (const piece of html.split(/(<details\b[^>]*>|<\/details>)/)) {
    if (piece.startsWith('<details')) { depth++; if (!skipping && piece.includes('class="offer-more"')) skipping = depth; }
    if (!skipping) out += piece;
    if (piece === '</details>') { if (skipping === depth) skipping = 0; depth--; }
  }
  return out;
}
/** Every <select> on the page offers at least four choices; fewer are shown as buttons. */
function assertNoShortSelects(html: string) {
  for (const match of html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
    // The audience picker is the shared product-strategy control (also on Customers & contracts).
    if (/id="[^"]*-audience"/.test(match[1])) continue;
    const options = [...match[2].matchAll(/<option\b/g)].length;
    assert.ok(options >= 4, 'A choice of ' + options + ' must use buttons, not a dropdown');
  }
}

test('Offers is the registered screen for every old Offers panel and its deep links', () => {
  assert.equal(STUDIO_SECTION_SCREENS.offers, LazyOffersScreen);
  // All menus: the old names find the Offers screen.
  for (const [query, id] of [['Release desk', 'panel:release-desk'], ['Billing', 'panel:product'], ['Developer API', 'panel:developer-api'], ['Basic Chat', 'panel:product'], ['Offers', 'panel:product']] as const) {
    const top = rankStudioMenuResults({ query })[0];
    assert.equal(top?.id, id, query); assert.equal(getStudioSectionForPanel(top.entry.panel!)?.id, 'offers', query);
  }
  for (const panel of ['product', 'developer-api', 'release-desk'] as const) {
    assert.equal(getStudioSectionForPanel(panel)?.id, 'offers');
    assert.equal(resolveStudioHash('#' + panel)?.panel, panel);
  }
  const game = late(), chat = ownOffer(game, 'basic-chat'), api = ownOffer(game, 'developer-api');
  const replace = resolveStudioHash('#developer-api/replace/' + api.id)!;
  assert.deepEqual(screen.offersRequestFor(game, replace.panel, replace.intent ?? null), { part: 'selected', offerId: api.id, tab: 'model', newKind: 'basic-chat', candidateId: null });
  assert.deepEqual(screen.offersRequestFor(game, 'product', null), { part: 'selected', offerId: chat.id, tab: 'overview', newKind: 'basic-chat', candidateId: null });
  assert.equal(screen.offersRequestFor(game, 'developer-api', null)?.offerId, api.id);
  assert.equal(screen.offersRequestFor(game, 'release-desk', null)?.tab, 'model');
  assert.equal(screen.offersRequestFor(game, null, { kind: 'task', task: 'release-decision' })?.tab, 'model');
  assert.deepEqual(screen.offersRequestFor(game, 'release-desk', { kind: 'product-candidate', productId: chat.id, candidateId: 'some-model' }),
    { part: 'selected', offerId: chat.id, tab: 'model', newKind: 'basic-chat', candidateId: 'some-model' });
  assert.equal(screen.offersRequestFor(game, 'product', { kind: 'task', task: 'manage-basic-chat' })?.tab, 'settings');
  assert.equal(screen.offersRequestFor(game, null, null), null);
  const fresh = createInitialState();
  assert.deepEqual(screen.offersRequestFor(fresh, 'product', null), { part: 'new', offerId: null, tab: 'overview', newKind: 'basic-chat', candidateId: null });
  assert.equal(screen.offersRequestFor(fresh, 'developer-api', null)?.newKind, 'developer-api');
  assert.equal(screen.offersRequestFor(fresh, 'product', { kind: 'first-launch', candidateId: 'x' })?.part, 'new');
  assert.equal(screen.offersRequestFor(fresh, 'release-desk', null)?.part, 'appliances');

  // Each request opens its part in the rendered screen: one row of tabs, and the tab that holds the part is open.
  assert.equal(screen.offersTabFor('offers'), 'offers'); assert.equal(screen.offersTabFor('selected'), 'offers', 'The chosen offer opens inside the table');
  assert.equal(screen.offersTabFor('new'), 'new'); assert.equal(screen.offersTabFor('appliances'), 'appliances');
  const developerApi = render(game, { panel: 'developer-api' });
  assert.match(developerApi, new RegExp('data-selected-offer="' + api.id + '"'));
  assert.equal(openOffersTab(developerApi), 'offers-all');
  assert.deepEqual(screenTabLabels(developerApi), ['All offers', 'New offer', 'Private appliances']);
  assert.equal((developerApi.match(/class="develop-tabs screen-tabs/g) ?? []).length, 1, 'One row of screen tabs');
  assert.doesNotMatch(developerApi, /offers-jump|aria-label="Offers parts"/, 'The tabs replace the jump links');
  for (const heading of ['offers-all-heading', 'offers-new-heading', 'offers-appliances-heading']) assert.match(developerApi, new RegExp('<h3 id="' + heading + '" class="visually-hidden">'));
  assert.equal(developerApi.split('id="offers-selected"').length, 2, 'The chosen offer keeps its link target');
  const releaseDesk = render(game, { panel: 'release-desk' });
  assert.match(releaseDesk, /data-offer-part="model"/); assert.match(releaseDesk, /aria-selected="true"[^>]*>Models</);
  assert.equal(openOffersTab(releaseDesk), 'offers-all');
  assert.equal(openOffersTab(render(game)), 'offers-all', 'A plain visit opens All offers');
  // With no offer to release, the release desk opens Private appliances, whose content shows without a second click.
  const appliances = render(fresh, { panel: 'release-desk' });
  assert.equal(openOffersTab(appliances), 'offers-appliances');
  const appliancePart = appliances.split('id="offers-appliances"')[1];
  assert.doesNotMatch(appliancePart, /<summary>/, 'Private appliances is a tab, not a folded row');
  assert.match(text(appliancePart), /Sell a model with its own hardware to one buyer\./);
  assert.match(text(appliancePart), /Build a private appliance/);
  assert.doesNotMatch(render(game), /Build a private appliance/, 'The appliance desk is built when its tab first opens');
  // A new lab has nothing to list, so a plain visit opens the new-offer form.
  assert.equal(openOffersTab(render(fresh)), 'offers-new');
  assert.equal(openOffersTab(render(fresh, { panel: 'product' })), 'offers-new');
});

test('the all-offers table lists every Chat and API offer with model, price, accounts, revenue and growth limit', () => {
  const game = late(), before = canonicalStateHash(game), html = render(game, { panel: 'product' });
  const offers = Object.values(game.slices.products.offers).filter(offer => offer.companyId === game.playerCompanyId && offer.retiredWeek === undefined);
  for (const offer of offers) {
    if (offer.kind === 'business-docs') { assert.doesNotMatch(html, new RegExp('data-offer-row="' + offer.id + '"'), 'Business Documents belong to Customers & contracts'); continue; }
    const row = html.slice(html.indexOf('data-offer-row="' + offer.id + '"'));
    assert.match(row, /data-label="Model"/); assert.match(row, /data-label="Margin"/);
    const growth = getOfferGrowthLimit(game, offer.id, CONTENT)!, id = growth.nextWeek.binding ?? growth.lastWeek.binding, limit = growth.limits.find(item => item.id === id)!;
    assert.ok(text(row.slice(0, row.indexOf('</tr>'))).includes(screen.growthLimitSentence(growth, limit)));
  }
  assert.equal(openOffersTab(html), 'offers-all');
  assert.equal(screenTabLabels(html).length, 3);
  assert.equal((html.split('id="offers-selected"')[1].match(/role="tab"/g) ?? []).length, 5, 'five primary product views');
  assert.equal((html.match(/role="tab"/g) ?? []).length, 8, 'three screen tabs and five offer views, with no other tab sets');
  assert.doesNotMatch(html, /Model slot|Release desk/);
  assertNoShortSelects(ownParts(html));
  assert.equal(canonicalStateHash(game), before);
});

test('Overview names the growth limit with its numbers, an action and the demand factors', () => {
  const { run, productId } = replacement(), game = run.state, html = render(game, { panel: 'product', intent: null });
  const growth = getOfferGrowthLimit(game, productId, CONTENT)!;
  assert.equal(growth.nextWeek.binding, 'reach');
  const reach = growth.limits.find(limit => limit.id === 'reach')!;
  const overview = text(html.slice(html.indexOf('data-offer-part="overview"')));
  assert.ok(overview.includes(`Growth factors Reach · up to ${reach.trialsPerWeek} prospective trials (${growth.lastWeek.trials} admitted last week)`));
  assert.ok(overview.includes(`Hire one commercial staff member to reach up to ${reach.fix!.liftsTrialsPerWeek} more shoppers a week`));
  for (const label of ['Trials already queued', 'Potential shoppers', 'Expected trials · W', 'Spare trial slots', '2 weeks', '4 weeks', '8 weeks']) assert.ok(overview.includes(label));
  assert.doesNotMatch(overview, /Cheapest fix/);
  assert.match(html, /<button[^>]*class="offer-link-button"[^>]*>Hire commercial staff<\/button>/);
  const demand = getOfferDemandBreakdown(game, productId, CONTENT)!;
  for (const segment of demand.segments) {
    assert.match(overview, new RegExp(segment.name));
    if (segment.eligible) {
      assert.match(overview, new RegExp(`Why ${(segment.conversionBps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}% of ${segment.name} trials pay`));
      for (const factor of segment.factors) assert.match(overview, new RegExp(factor.label));
    } else assert.match(overview, new RegExp(segment.ineligibleReason!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('Change model compares the current and candidate models and offers Swap now and Safe rollout', () => {
  const { run, productId, candidateModelId } = replacement(), game = run.state, before = canonicalStateHash(game);
  const html = render(game, { panel: 'release-desk', intent: { kind: 'product-candidate', productId, candidateId: candidateModelId } });
  const current = game.slices.models.versions[game.slices.products.deployments[game.slices.products.offers[productId].deploymentId].modelId];
  const candidate = game.slices.models.versions[candidateModelId], body = text(html);
  // The picker shows the model table's scores, without checkpoints or archived models.
  const listed = getModelTable(game, CONTENT).filter(row => row.modelId !== current.id);
  const hidden = getModelTable(game, CONTENT, { includeCheckpoints: true, includeArchived: true }).filter(row => !listed.some(item => item.modelId === row.modelId) && row.modelId !== current.id);
  const picker = html.slice(html.indexOf('offer-model-picker'), html.indexOf('</table>', html.indexOf('offer-model-picker')));
  assert.equal((picker.match(/<tr data-selected|<tr>/g) ?? []).length - 1, listed.length);
  for (const row of hidden) assert.doesNotMatch(picker, new RegExp('>' + row.name + '<'));
  assert.match(picker, /Serving work \/ 1,000/); assert.match(picker, /Can serve/);
  assert.match(html, new RegExp(`aria-pressed="true"[^>]*>${candidate.name}<`));
  // Side by side: skills, behaviour, cost, memory, gates and demand per segment.
  assert.match(body, new RegExp(`${current.name} now versus ${candidate.name}`));
  for (const measure of ['Conversation', 'Reliability', 'Confident errors', 'False refusals', 'Serving work per 1,000 requests', 'Resident memory', 'Initial interest · Casual', 'Initial interest · Regular'])
    assert.match(body, new RegExp(measure));
  assert.match(html, /aria-label="Release gates"/);
  const swap = action('Swap to ' + candidate.name), rollout = action('Roll out ' + candidate.name + ' safely');
  assert.deepEqual(swap.payload, { kind: 'upgrade_product', productId, modelId: candidateModelId });
  assert.deepEqual(rollout.payload, { kind: 'start_release_rehearsal', productId, candidateModelId, autoAdvance: true });
  assert.match(body, /rehearsal on the same reserved cases, then a live test on 10% of paid requests/);
  assert.equal(canonicalStateHash(game), before);

  // Swap now is accepted as an ordinary model replacement.
  submit(game, swap.payload!);
  // Safe rollout starts and the Model tab follows it.
  let state = submit(game, rollout.payload!);
  state = step(state);
  const started = render(state, { panel: 'release-desk' });
  assert.match(started, /data-rollout-stage="(rehearsal|preparing|live-test)"/);
  assert.match(text(started), new RegExp(`Safe rollout in progress: ${current.name} to ${candidate.name}`));
  assert.match(text(started), /Rehearsal Live test Switch/);
  assert.doesNotMatch(text(started), /Roll out .* safely/, 'a second rollout is not offered while one runs');
});

test('a new offer shows its overlap with existing offers before it is created', () => {
  const game = late();
  assert.doesNotMatch(render(game), /aria-label="Kind of offer"/, 'The unvisited builder should do no work');
  const html = render(game, { launch: { intentId: 1, modelId: game.slices.products.deployments[ownOffer(game, 'basic-chat').deploymentId].modelId, offerDraft: { price: '12', allowance: '100', workload: 'general' } } });
  const part = html.slice(html.indexOf('id="offers-new"'));
  assert.match(part, /aria-label="Kind of offer"/);
  const deploy = action('Deploy Basic Chat');
  assert.ok(deploy.payload && deploy.payload.kind === 'deploy_product');
  const draft = deploy.payload as Extract<CommandPayload, { kind: 'deploy_product' }>;
  const overlap = previewOfferOverlap(game, game.playerCompanyId, { productKind: 'basic-chat', modelId: draft.modelId, priceCents: draft.priceCents, allowance: draft.allowance, workload: 'general' }, CONTENT)!;
  assert.ok(overlap.draftSegments.length > 0, 'the selected model can serve Basic Chat');
  const body = text(part);
  assert.match(body, new RegExp(`Overlap with your offers ${overlap.trialsPerWeek.netNew >= 0 ? '\\+' : '-'}${Math.abs(overlap.trialsPerWeek.netNew)} trials a week for the company: ${overlap.trialsPerWeek.before} now, ${overlap.trialsPerWeek.after} with this offer`));
  for (const item of overlap.overlaps.filter(entry => entry.sharedSegments.length)) assert.match(body, new RegExp(`${item.offerName} shares ${item.sharedSegments.length} of ${overlap.draftSegments.length} segments`));
  assert.match(body, new RegExp(overlap.draftSegments.map(id => SEGMENT_BY_ID[id as keyof typeof SEGMENT_BY_ID].name.replace(' consumers', '')).join(', ')));
});

test('Plans contains pricing and service controls, separate from Settings and Billing', () => {
  let game = late();
  const chat = ownOffer(game, 'basic-chat'), terms = getProductView(game, chat.id, CONTENT).contract;
  let html = render(game, { intent: { kind: 'task', task: 'manage-basic-chat' } }), body = text(html);
  for (const heading of ['Manage prices and signups in Plans', 'Pause or retire', 'Offer and customer needs', 'Audience', 'Runtime guardrails']) assert.match(body, new RegExp(heading));
  assert.match(html, /<button type="button" role="tab"[^>]*>Financials<\/button>/, 'Financials is one of the open offer’s views');
  const billing = renderToStaticMarkup(<screen.OfferBillingPart game={game} view={getGameView(game)} canAct onQueue={noAction} offerId={chat.id} onOpenPanel={noAction} />);
  assert.match(billing, /data-offer-part="billing"/); assert.match(text(billing), /Invoice history/);
  assert.doesNotMatch(billing, /role="tablist"/, 'Billing has no row of tabs of its own');
  assert.equal((ownParts(html).split('id="offers-selected"')[1].match(/role="tablist"/g) ?? []).length, 1, 'Settings has no second row of tabs');
  assert.equal((ownParts(html).match(/role="tablist"/g) ?? []).length, 2, 'Only the screen tabs and the offer’s own views');
  assert.match(html, /data-interrupt="true"/);
  assert.doesNotMatch(body, /Update price and allowance/);
  const plans = renderToStaticMarkup(<screen.OfferSettingsPart tab="plans" game={game} view={getGameView(game)} canAct onQueue={noAction} offerId={chat.id} onOpenPanel={noAction} />);
  for (const label of ['Pro price and terms', 'Signups and rate limits', 'Close signups', 'Model routing', 'Cut 25%', 'Cut 50%', 'Compare these plan settings']) assert.ok(text(plans).includes(label));
  assert.doesNotMatch(plans, /Pause or retire/);
  const update = action('Update price and allowance');
  assert.deepEqual(update.payload, { kind: 'set_product_terms', productId: chat.id, priceCents: terms.weeklyPriceCents, allowance: terms.allowance });
  assert.equal(update.extraDisabled, true, 'unchanged terms cannot be resubmitted');
  const pause = action('Pause ' + chat.name);
  assert.deepEqual(pause.payload, { kind: 'set_product_paused', productId: chat.id, paused: true });
  assert.doesNotMatch(html, /Retire empty offer/, 'retirement needs a paused offer');
  assertNoShortSelects(ownParts(html));

  game = step(submit(game, pause.payload!));
  html = render(game, { intent: { kind: 'task', task: 'manage-basic-chat' } }); body = text(html);
  assert.deepEqual(action('Resume ' + chat.name).payload, { kind: 'set_product_paused', productId: chat.id, paused: false });
  assert.match(html, />Retire empty offer<\/button>/, 'a paused offer can be retired from the same page');
  assert.match(body, /Service and new trials are paused/);

  // Observers can read every part, but every action stays disabled.
  render(late(), { intent: { kind: 'task', task: 'manage-basic-chat' }, canAct: false });
  assert.ok(actions.every(item => !item.canAct));
});

test('a new lab starts its first offer from the screen without a dropdown for a short choice', () => {
  const fresh = createInitialState(), html = render(fresh, { panel: 'product' }), body = text(html);
  assert.equal(openOffersTab(html), 'offers-new', 'The first offer starts on the New offer tab');
  assert.match(html, /No offers yet\. <button type="button" class="offer-link-button">Create your first offer<\/button>/, 'The empty table points at the New offer tab');
  assert.match(html, /aria-pressed="true"[^>]*>Basic Chat</);
  assert.match(body, /Test your first model, then launch it\./);
  assertNoShortSelects(html);
});

// OffersScreen's own hook frame, kept between renders like a mounted screen, so the test can
// follow the engine week by week. Child components are elements and are inspected, not run.
function retainedScreen(getGame: () => GameState) {
  const frame = { slots: [] as unknown[], effects: [] as Array<() => void>, index: 0, changed: false };
  function useState(initial: unknown) {
    const index = frame.index++;
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    return [frame.slots[index], (update: unknown) => {
      const next = typeof update === 'function' ? (update as (value: unknown) => unknown)(frame.slots[index]) : update;
      if (!Object.is(next, frame.slots[index])) { frame.slots[index] = next; frame.changed = true; }
    }];
  }
  const hooks = { ...React, useState, useContext: () => null, useMemo: (read: () => unknown) => read(),
    useEffect: (effect: () => void, dependencies?: unknown[]) => {
      const index = frame.index++, previous = frame.slots[index] as unknown[] | undefined;
      if (!dependencies || !previous || dependencies.some((value, i) => !Object.is(value, previous[i]))) frame.effects.push(effect);
      frame.slots[index] = dependencies;
    } };
  const studio = { ...context, useStudioLaunchSelection: () => null, useStudioResearchApplicationSelection: () => null, useStudioTaskActions: () => null };
  const source = ts.transpileModule(readFileSync(screenFile, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as { OffersScreen: (props: StudioSectionScreenProps) => unknown } };
  // The screen's tab state lives in screen-tabs, so it runs on the same retained hook frame.
  const tabsSource = ts.transpileModule(readFileSync(new URL('../src/ui/screen-tabs.tsx', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const tabsModule = { exports: {} as Record<string, unknown> };
  new Function('require', 'module', 'exports', tabsSource)((id: string) => id === 'react' ? hooks : requireUi(id), tabsModule, tabsModule.exports);
  new Function('require', 'module', 'exports', source)((id: string) => id === 'react' ? hooks : id === './studio-interaction-context' ? studio : id === './screen-tabs' ? tabsModule.exports : requireUi(id), module, module.exports);
  return () => {
    for (let pass = 0; pass < 15; pass++) {
      frame.index = 0; frame.effects = []; frame.changed = false;
      const game = getGame();
      const output = module.exports.OffersScreen({ game, view: getGameView(game), canAct: true, onQueue: noAction, paused: true, section: getStudioSection('offers'), requestedPanel: null, intent: null, requestId: 0, onOpenPanel: noAction });
      for (const effect of frame.effects) effect();
      if (!frame.changed) return output;
    }
    return assert.fail('The screen must settle without a render loop.');
  };
}
type Node = ReactElement<Record<string, unknown>>;
function tree(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(tree);
  if (!React.isValidElement(node)) return [];
  return [node as Node, ...tree((node as Node).props.children)];
}
function opened(output: unknown) {
  const table = tree(output).find(element => typeof element.type === 'function' && element.type.name === 'OffersTable' && (element.props.rows as unknown[]).length);
  assert.ok(table, 'Expected the offers table');
  const offerId = table.props.selectedId as string | null;
  return { offerId, tab: offerId ? ((table.props.renderDetail as (row: unknown) => Node)({ offer: { id: offerId } })).props.tab : null, select: table.props.onSelect as (id: string) => void };
}
/** The screen's own row of tabs: which is open, and the handler a click on a tab calls. */
function screenTabs(output: unknown) {
  const tabs = tree(output).find(element => typeof element.type === 'function' && element.type.name === 'ScreenTabs');
  assert.ok(tabs, 'Expected the screen tabs');
  return { open: tabs.props.value as string, choose: tabs.props.onChange as (tab: string) => void };
}

test('a newly created offer opens in place, and a later explicit choice is kept', () => {
  let game = late();
  const original = ownOffer(game, 'basic-chat'), render = retainedScreen(() => game);
  assert.equal(opened(render()).offerId, original.id);
  const model = game.slices.products.deployments[original.deploymentId].modelId;
  const id = 'offers-ui-' + ids;
  game = step(submit(game, { kind: 'deploy_product', productKind: 'basic-chat', modelId: model, priceCents: 1400, allowance: 100, features: { deepReasoning: false, extendedContext: false, memory: false }, name: 'Second chat offer', workload: 'general' }));
  const created = 'product:' + id;
  assert.ok(game.slices.products.offers[created], 'the launch created its offer');
  assert.deepEqual({ offerId: opened(render()).offerId, tab: opened(render()).tab }, { offerId: created, tab: 'overview' });
  assert.equal(screenTabs(render()).open, 'offers', 'the launch lands on the offer it made, in All offers');
  opened(render()).select(original.id);
  game = step(game);
  assert.equal(opened(render()).offerId, original.id, 'a choice made after the launch stays put');
  screenTabs(render()).choose('new');
  game = step(game);
  assert.equal(screenTabs(render()).open, 'new', 'a tab chosen after the launch stays open');
});

test('desktop Plans shows scheduled invitations and token-aware rates without changing signed terms', () => {
  let game = fixture('wave27-appliance-published.json');
  const chat = ownOffer(game, 'basic-chat'), api = ownOffer(game, 'developer-api');
  game = step(submit(game, { kind: 'set_offer_access', productId: chat.id, trialLimit: null,
    starter: { weeklyPriceCents: 400, allowance: 15 }, autoInvite: true }));
  const plans = (id: string) => text(renderToStaticMarkup(<screen.OfferSettingsPart tab="plans" game={game}
    view={getGameView(game)} canAct onQueue={noAction} offerId={id} onOpenPanel={noAction} />));
  const chatPlan = plans(chat.id);
  assert.ok(chatPlan.includes('Invite Starter subscribers to Pro every four weeks'));
  assert.ok(chatPlan.includes('Next check in Week ' + (game.week + 4)));
  const apiPlan = plans(api.id);
  assert.ok(apiPlan.includes('599 completed requests'));
  assert.ok(apiPlan.includes('$149.77'));
  assert.ok(!apiPlan.includes('Invite Starter subscribers'));
  game = step(submit(game, { kind: 'set_product_terms', productId: api.id, priceCents: 100000, allowance: 25 }));
  assert.ok(plans(api.id).includes('No buyers at this rate'));
});
