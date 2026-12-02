import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { advanceWeek, previewCommand } from '../src/core/engine';
import { canonicalStateHash } from '../src/core/index';
import { getPrivateApplianceView } from '../src/modules/private-appliances';
import { StudioPrivateAppliance } from '../src/ui/studio-appliance-desk';
import { getPrivateApplianceFixture } from './fixtures/wave27-appliance';
import { componentName as name, elements, find, invoke, retainedTrainingUi, tabs } from './helpers/retained-training-ui';
import type { CommandPayload } from '../src/contracts/types';

const noAction = () => assert.fail('Inspecting appliance terms must not accept an order or advance time.');
const child = (node: unknown, component: string) => find(node, element => name(element) === component);
const change = (node: unknown, id: string, value: string) => invoke(find(node, element => element.props.id === id).props.onChange, { target: { value } });

test('paid appliance stages expose flat retained pages, one order commitment, and enabled observer navigation', () => {
  const fixture = getPrivateApplianceFixture();
  for (const [stage, game] of [['before', fixture.beforeOrder], ['ordered', fixture.ordered], ['ready', fixture.ready], ['served', fixture.served]] as const) {
    const before = canonicalStateHash(game), html = renderToStaticMarkup(<StudioPrivateAppliance game={game} canAct={false} onQueue={noAction} />);
    assert.doesNotMatch(html, /<(?:details|summary)\b/);
    const tabButtons = [...html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)]; assert.equal(tabButtons.length, stage === 'before' ? 2 : 5);
    for (const [button] of tabButtons) assert.doesNotMatch(button, /disabled=/);
    for (const [select] of html.matchAll(/<select\b[^>]*>/g)) assert.match(select, /disabled=""/);
    const panels = [...html.matchAll(/<div\b[^>]*class="appliance-workspace-page"[^>]*>/g)];
    assert.equal(panels.filter(match => !match[0].includes('hidden=""')).length, 1);
    assert.equal((html.match(/data-studio-review="accept_private_appliance_order"/g) ?? []).length, 0, 'An incomplete draft has no order payload and an existing order has no second accept action.');
    if (stage === 'before') assert.equal((html.match(/>Accept appliance order</g) ?? []).length, 1);
    else { assert.match(html, /Package records/); assert.match(html, /Saved service invoices/); assert.doesNotMatch(html, /Accept appliance order/); }
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]); assert.equal(new Set(ids).size, ids.length);
    assert.equal(canonicalStateHash(game), before);
  }
});

test('order setup keeps the exact model, hardware and foundry through buyer review and never substitutes unavailable evidence', () => {
  const fixture = getPrivateApplianceFixture(), game = fixture.beforeOrder, ui = retainedTrainingUi(game), before = canonicalStateHash(game);
  const render = () => ui.render('studio-appliance-desk', 'PrivateApplianceContent', 'appliance');
  let body = render(); change(body, 'appliance-model', fixture.modelId); change(body, 'appliance-design', fixture.designId); change(body, 'appliance-foundry', fixture.foundry); body = render();
  const payload = child(body, 'ActionControl').props.payload as CommandPayload;
  assert.deepEqual(payload, fixture.payload); assert.ok(previewCommand(game, payload).accepted);
  let pages = ui.renderElement('pages', child(body, 'AppliancePages'));
  invoke(tabs(pages, 'Private appliance views').props.onChange, 'buyer'); pages = ui.renderElement('pages', child(render(), 'AppliancePages'));
  assert.equal(tabs(pages, 'Private appliance views').props.value, 'buyer');
  invoke(tabs(pages, 'Private appliance views').props.onChange, 'setup'); body = render();
  assert.equal(find(body, element => element.props.id === 'appliance-model').props.value, fixture.modelId);
  assert.equal(find(body, element => element.props.id === 'appliance-design').props.value, fixture.designId);
  assert.equal(find(body, element => element.props.id === 'appliance-foundry').props.value, fixture.foundry);
  assert.deepEqual(child(body, 'ActionControl').props.payload, fixture.payload);
  assert.equal(canonicalStateHash(game), before);
  delete game.slices.models.versions[fixture.modelId]; body = render();
  assert.equal(find(body, element => element.props.id === 'appliance-model').props.value, fixture.modelId);
  assert.equal(child(body, 'ActionControl').props.payload, null, 'A missing exact candidate cannot produce an order for another model.');
  assert.ok(find(body, element => element.type === 'option' && element.props.value === fixture.modelId && element.props.children === 'Saved selection is no longer available'));
});

test('saved service invoices remain bounded and reachable across Billing views, while the latest order stays authoritative', () => {
  let game = getPrivateApplianceFixture().served;
  for (let count = 0; count < 9; count++) { const next = advanceWeek(game); assert.ok(next.accepted, next.reason?.message); game = next.state; }
  const view = getPrivateApplianceView(game), item = view.orders[0], before = canonicalStateHash(game); assert.ok(item.invoices.length > 8);
  const ui = retainedTrainingUi(game), parent = ui.render('studio-appliance-desk', 'PrivateApplianceContent', 'appliance');
  assert.equal((child(parent, 'ApplianceOrder').props.item as typeof item).order.id, item.order.id);
  const render = () => ui.renderElement('order', child(parent, 'ApplianceOrder'));
  let body = render(); let pages = ui.renderElement('pages', child(body, 'AppliancePages'));
  invoke(tabs(pages, 'Private appliance views').props.onChange, 'invoices'); pages = ui.renderElement('pages', child(render(), 'AppliancePages'));
  assert.equal(tabs(pages, 'Private appliance views').props.value, 'invoices');
  assert.equal(elements(body).filter(element => element.type === 'tbody').flatMap(element => elements(element).filter(node => node.type === 'tr')).length, 8);
  invoke(child(body, 'WorkspacePager').props.onChange, 1); body = render();
  const visible = elements(find(body, element => element.type === 'tbody')).filter(element => element.type === 'tr');
  assert.equal(visible.length, item.invoices.length - 8);
  const oldest = [...item.invoices].sort((a, b) => a.week - b.week)[0];
  assert.ok(elements(visible).some(element => element.type === 'th' && element.props.children === oldest.week));
  pages = ui.renderElement('pages', child(body, 'AppliancePages')); invoke(tabs(pages, 'Private appliance views').props.onChange, 'billing');
  pages = ui.renderElement('pages', child(render(), 'AppliancePages')); invoke(tabs(pages, 'Private appliance views').props.onChange, 'invoices'); body = render();
  assert.equal(child(body, 'WorkspacePager').props.page, 1); assert.equal(canonicalStateHash(game), before);
});
