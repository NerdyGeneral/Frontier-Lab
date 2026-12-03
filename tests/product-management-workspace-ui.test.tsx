import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Children, isValidElement, type KeyboardEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameState } from '../src/contracts/types';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import { DeveloperApiPanel, ProductPanel, ProductSectionTabs, ProductSettingsChoices, type ProductManagementSection, type ProductSettingsArea } from '../src/ui/product-panels';
import { StudioLaunchSelectionProvider, type StudioLaunchSelection } from '../src/ui/studio-interaction-context';

const noAction = () => assert.fail('Inspecting a product must not submit a command.');
function fixture() {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}
function render(game: GameState, api = false, selection: StudioLaunchSelection | null = null) {
  const Panel = api ? DeveloperApiPanel : ProductPanel;
  return renderToStaticMarkup(<StudioLaunchSelectionProvider value={selection}>
    <Panel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />
  </StudioLaunchSelectionProvider>);
}

test('the complete paid Chat and API workspaces use flat mounted sections instead of disclosure stacks', () => {
  const game = fixture(), before = canonicalStateHash(game);
  for (const api of [false, true]) {
    const kind = api ? 'developer-api' : 'basic-chat';
    assert.ok(Object.values(game.slices.products.offers).some(product => product.companyId === game.playerCompanyId && product.kind === kind && product.retiredWeek === undefined));
    const html = render(game, api);
    assert.doesNotMatch(html, /<(?:details|summary)\b/, 'Hosted children must participate in the same flat workspace.');
    const mainTabs = html.match(/<div class="product-management-tabs"[^>]*>([\s\S]*?)<\/div>/)?.[1]; assert.ok(mainTabs);
    const tabs = [...mainTabs.matchAll(/<button\b[^>]*role="tab"[^>]*aria-controls="([^"]+)"[^>]*>/g)];
    assert.ok(tabs.length >= 5 && tabs.length <= (api ? 7 : 6));
    for (const suffix of ['overview', 'settings', 'model', 'billing', 'slots']) assert.ok(tabs.some(tab => tab[1].endsWith('-' + suffix)));
    assert.match(mainTabs, />Model slot<\/button>/);
    assert.equal(tabs.filter(tab => /aria-selected="true"/.test(tab[0])).length, 1);
    const panels = [...html.matchAll(/<div\b[^>]*role="tabpanel"[^>]*>/g)].filter(panel => tabs.some(tab => panel[0].includes('id="' + tab[1] + '"')));
    assert.equal(panels.length, tabs.length);
    assert.equal(panels.filter(panel => !/\shidden=""/.test(panel[0])).length, 1);
    for (const tab of tabs) assert.ok(panels.some(panel => panel[0].includes('id="' + tab[1] + '"')));
    assert.equal((html.match(new RegExp('id="' + kind + '-price"', 'g')) ?? []).length, 1, 'The pricing draft has a single owner.');
    assert.ok(html.indexOf('data-studio-review="set_product_paused"') < html.indexOf('role="tabpanel"'), 'Status actions remain outside the selected page.');
    assert.match(html, /Invoice history/);
    assert.match(html, /Usage meter/);
    assert.doesNotMatch(html, /aria-label="Billing views"/, 'Usage and saved invoices share one Billing workspace.');
    if (api) assert.match(html, /aria-label="API service workflow"/);
  }
  assert.equal(canonicalStateHash(game), before);
});

test('read-only viewers can navigate product sections while editing and command actions remain disabled', () => {
  const html = render(fixture());
  const tabs = [...html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)];
  assert.ok(tabs.length >= 4);
  for (const [tab] of tabs) assert.doesNotMatch(tab, /\sdisabled(?:=|\s|>)/);
  const settingsChoices = [...html.matchAll(/<button\b[^>]*id="[^"]+-settings-choice-(?:price|audience|responses|guardrails)"[^>]*>/g)];
  assert.equal(settingsChoices.length, 4);
  for (const [choice] of settingsChoices) assert.doesNotMatch(choice, /\sdisabled(?:=|\s|>)/);
  const actions = [...html.matchAll(/<button\b[^>]*data-studio-review="[^"]+"[^>]*>/g)];
  assert.ok(actions.length >= 4);
  for (const [action] of actions) assert.match(action, /\sdisabled=""/);
  const price = html.match(/<input\b[^>]*id="basic-chat-price"[^>]*>/)?.[0];
  assert.ok(price); assert.match(price, /\sdisabled=""/);
});

test('an incoming exact replacement intent immediately selects Model before effects run', () => {
  const game = fixture();
  const html = render(game, false, { intentId: 50, modelId: 'missing-exact-model', reportId: 'missing-exact-report' });
  const selected = html.match(/<button\b[^>]*role="tab"[^>]*aria-selected="true"[^>]*>/)?.[0];
  assert.ok(selected); assert.match(selected, /-tab-model"/);
  assert.match(html, /The chosen replacement is unavailable/);
  const replacement = html.match(/<button\b[^>]*data-studio-review="incomplete"[^>]*>Deploy replacement model/);
  assert.ok(replacement); assert.match(replacement[0], /disabled=""/);
});

test('product tabs support arrow, Home and End navigation without changing product data', () => {
  const selected: ProductManagementSection[] = [], focused: number[] = [];
  const element = ProductSectionTabs({ id: 'product-test', value: 'overview', onChange: value => selected.push(value) });
  const buttons = Children.toArray(element.props.children);
  assert.equal(buttons.length, 4);
  const first = buttons[0];
  assert.ok(isValidElement<{ onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void }>(first));
  for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
    let prevented = false;
    first.props.onKeyDown({ key, preventDefault: () => { prevented = true; }, currentTarget: { parentElement: {
      querySelectorAll: () => [0, 1, 2, 3].map(index => ({ focus: () => focused.push(index) })),
    } } } as unknown as KeyboardEvent<HTMLButtonElement>);
    assert.ok(prevented);
  }
  assert.deepEqual(selected, ['billing', 'settings', 'overview', 'billing']);
  assert.deepEqual(focused, [3, 1, 0, 3]);
});

test('Settings area choices are keyboard operable without submitting or remounting forms', () => {
  const selected: ProductSettingsArea[] = [], focused: number[] = [];
  const choices = ProductSettingsChoices({ id: 'settings-test', value: 'price', onChange: value => selected.push(value) });
  const buttons = Children.toArray(choices.props.children);
  assert.equal(buttons.length, 4);
  const first = buttons[0];
  assert.ok(isValidElement<{ onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void }>(first));
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End']) {
    let prevented = false;
    first.props.onKeyDown({ key, preventDefault: () => { prevented = true; }, currentTarget: { parentElement: {
      querySelectorAll: () => [0, 1, 2, 3].map(index => ({ focus: () => focused.push(index) })),
    } } } as unknown as KeyboardEvent<HTMLButtonElement>);
    assert.ok(prevented);
  }
  assert.deepEqual(selected, ['guardrails', 'audience', 'audience', 'guardrails', 'price', 'guardrails']);
  assert.deepEqual(focused, [3, 1, 1, 3, 0, 3]);
});
