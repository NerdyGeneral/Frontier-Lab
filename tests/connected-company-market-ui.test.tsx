import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { canonicalStateHash, deserializeState, getGameView } from '../src/core/index';
import type { GameState, ProductKind } from '../src/contracts/types';
import { isCapabilitySuite } from '../src/modules/evaluation-classification';
import { getStudioSection } from '../src/core/studio-navigation';
import { OfferSettingsPart, OffersScreen } from '../src/ui/offers-screen';
import { BusinessCommitmentsPanel } from '../src/ui/business-panels';
import { SystemsBriefsPanel } from '../src/ui/systems-briefs-panel';
import { StudioLaunchSelectionProvider } from '../src/ui/studio-interaction-context';
import { PRODUCT_WORKLOADS } from '../src/content/product-workloads';

function published() {
  const decoded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(decoded.ok, decoded.ok ? undefined : decoded.error); return decoded.state;
}
const noAction = () => assert.fail('Rendering must not queue work or choose an offer.');
const props = (game: GameState) => ({ game, view: getGameView(game), canAct: true, onQueue: noAction });
const screenProps = (game: GameState, requestedPanel: 'developer-api' | null) => ({ ...props(game), paused: true, section: getStudioSection('offers'), requestedPanel, intent: null, requestId: 0, onOpenPanel: noAction });
const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
function visible(html: string, id: string) {
  const position = html.indexOf(`id="${id}"`); assert.ok(position >= 0, id);
  const ancestors: boolean[] = [];
  for (const match of html.slice(0, position).matchAll(/<(\/?)details\b([^>]*)>/g)) {
    if (match[1]) ancestors.pop(); else ancestors.push(/\bopen(?:=|\s|$)/.test(match[2]));
  }
  assert.ok(ancestors.every(Boolean), `${id} must be visible without opening technical menus.`);
}

test('offer choices and all customer workload choices are visible for every product kind', () => {
  const game = published(), before = canonicalStateHash(game);
  for (const kind of ['basic-chat', 'developer-api', 'business-docs'] as const) {
    const product = Object.values(game.slices.products.offers).find(product => product.companyId === game.playerCompanyId && product.kind === kind)!;
    const html = kind === 'business-docs' ? renderToStaticMarkup(<BusinessCommitmentsPanel {...props(game)} />)
      : renderToStaticMarkup(<OfferSettingsPart {...props(game)} offerId={product.id} onOpenPanel={noAction} />);
    if (kind === 'business-docs') { visible(html, kind + '-portfolio'); assert.match(plain(html), /share customers, commercial staff and compute/); }
    else assert.match(renderToStaticMarkup(<OffersScreen {...screenProps(game, null)} />), new RegExp('data-offer-row="' + product.id + '"'), 'every offer is a row of the Offers table');
    visible(html, product.id + '-workload'); visible(html, product.id + '-name');
    for (const workload of Object.values(PRODUCT_WORKLOADS)) assert.ok(plain(html).includes(workload.name), workload.name);
  }
  assert.equal(canonicalStateHash(game), before);
});

test('developer and business handoffs keep existing offers visible, preselect the exact replacement and reject an unrelated report', () => {
  const game = published();
  const model = Object.values(game.slices.models.versions).find(model => model.name === 'Case continuity model')!;
  const report = Object.values(game.slices.models.reports).find(report => report.companyId === game.playerCompanyId && report.modelId === model.id && isCapabilitySuite(report.suiteId))!;
  const unrelated = Object.values(game.slices.models.reports).find(report => report.modelId !== model.id && isCapabilitySuite(report.suiteId))!;
  // Developer API: the existing offer opens on its Model tab with this model chosen for comparison.
  const api = Object.values(game.slices.products.offers).find(product => product.companyId === game.playerCompanyId && product.kind === 'developer-api')!;
  const offers = (reportId: string) => renderToStaticMarkup(<StudioLaunchSelectionProvider value={{ intentId: 71, productKind: 'developer-api', modelId: model.id, reportId }}><OffersScreen {...screenProps(game, 'developer-api')} /></StudioLaunchSelectionProvider>);
  const html = offers(report.id);
  assert.match(html, new RegExp('data-selected-offer="' + api.id + '"'), 'An existing offer remains selected; creating another offer is an explicit player choice.');
  assert.match(html, /data-offer-part="model"/);
  assert.match(html, new RegExp('aria-pressed="true">' + model.name + '<'), 'The development result must select its own model, even when a newer model exists.');
  assert.match(html, new RegExp('data-offer-comparison="' + model.id + '"'));
  const rejected = offers(unrelated.id);
  assert.match(plain(rejected), /report does not belong to this tested model/);
  assert.doesNotMatch(rejected, /data-offer-comparison=/);
  // Business Documents keep their own replacement form on Customers & contracts.
  const business = Object.values(game.slices.products.offers).find(product => product.companyId === game.playerCompanyId && product.kind === 'business-docs')!;
  const render = (reportId: string) => renderToStaticMarkup(<StudioLaunchSelectionProvider value={{ intentId: 71, productKind: 'business-docs', modelId: model.id, reportId }}><BusinessCommitmentsPanel {...props(game)} /></StudioLaunchSelectionProvider>);
  const businessHtml = render(report.id); visible(businessHtml, business.id + '-replacement');
  assert.ok(businessHtml.includes(`data-offer-choice="${business.id}" aria-pressed="true"`), 'the existing offer stays the chosen button');
  assert.ok(businessHtml.includes(`value="${model.id}" selected=""`));
  assert.match(plain(render(unrelated.id)), /report.*(another model|exact model|this tested model)|report does not prove/i);
});

test('client progress shows earned demand access and the full repeat commitment before acceptance', () => {
  const game = published(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<SystemsBriefsPanel game={game} canAct onQueue={noAction} />);
  const relationships = renderToStaticMarkup(<SystemsBriefsPanel game={game} canAct onQueue={noAction} view="relationships" />);
  assert.match(relationships, /aria-label="Client relationships"/);
  assert.match(plain(relationships), /Repeat client/); assert.match(plain(relationships), /12% acquisition weight/);
  assert.match(plain(html), /3 consecutive delivery weeks/); assert.match(plain(html), /repeat commitment/);
  assert.equal(canonicalStateHash(game), before);
});
