import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialState } from '../src/core/engine';
import { getGameView } from '../src/core/selectors';
import { canonicalStateHash } from '../src/core/canonical';
import { CampaignPanel } from '../src/ui/campaign-panel';
import { AccreditationPanel } from '../src/ui/accreditation-panel';
import { StudioResearchTree } from '../src/ui/studio-research-tree';

test('company progression shows all business paths, world influence and permanent rewards without triggering actions', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<CampaignPanel game={game} view={getGameView(game)} canAct={true} onQueue={() => assert.fail('Rendering must not queue work')} />);
  for (const text of ['Efficient intelligence provider', 'Private AI supplier', 'Verified work company', 'Silicon supplier', 'Founding advantage', 'Applied research access', 'Pin this goal']) assert.ok(html.includes(text), text);
  assert.match(html, /Every chapter tracks your results in the background/);
  assert.doesNotMatch(html, /role="dialog"/);
  assert.equal(canonicalStateHash(game), before);
});

test('systems programs expose all choices and the paid work gate before any model is ready', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<AccreditationPanel game={game} canAct={true} onQueue={() => assert.fail('Rendering must not spend money')} />);
  for (const text of ['Efficient systems', 'Persistent systems', 'Verified systems', 'Pilot', 'Production', 'Fleet', 'Frontier', 'Entry fee', 'Research compute', 'Research work', 'Concurrent sessions']) assert.ok(html.includes(text), text);
  assert.match(html, /first trained, independently tested paying service/);
  assert.match(html, /Train and evaluate a model first/);
  assert.doesNotMatch(html, /role="dialog"/);
  assert.equal(canonicalStateHash(game), before);
});

test('every discovery collection keeps the repeatable architecture row without a second funding form', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const noAction = () => assert.fail('Browsing discoveries must not schedule or navigate');
  for (const researchId of ['R1', 'M1', 'A1']) {
    const html = renderToStaticMarkup(<StudioResearchTree game={game} canAct onQueue={noAction} onOpenPanel={noAction} selection={{ requestId: 1, researchId }} />);
    assert.match(html, new RegExp(`data-research-method="${researchId}"`));
    assert.match(html, /data-discovery="architecture:next"/);
    assert.doesNotMatch(html, /data-studio-review="start_model_research"/, 'The program is funded from its own row.');
    assert.doesNotMatch(html, /Systems experiments|aria-label="Systems research programs"/);
  }
  const accreditation = renderToStaticMarkup(<AccreditationPanel game={game} canAct onQueue={noAction} />);
  assert.match(accreditation, /id="accreditation"/);
  assert.match(accreditation, /Efficient systems/);
  assert.equal(canonicalStateHash(game), before);
});

test('a campaign awaiting its next week can inspect every accreditation without initializing or funding it', () => {
  const game = createInitialState();
  delete game.slices.campaign.progression;
  const before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<AccreditationPanel game={game} canAct onQueue={() => assert.fail('Inspecting pending programs must not advance or fund work')} />);
  for (const text of ['Efficient systems', 'Persistent systems', 'Verified systems', 'Program costs and eligibility will load after your next week']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /Fund experiment|Entry fee/);
  assert.equal(game.slices.campaign.progression, undefined);
  assert.equal(canonicalStateHash(game), before);
});
