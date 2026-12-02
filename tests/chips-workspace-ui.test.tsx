import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { advanceWeek, getGameView, submitCommand } from '../src/core/index';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { getChipView } from '../src/modules/chips';
import { ChipDesignList, ChipDesignWorkspace, ChipsPanel } from '../src/ui/chips-panel';

const noAction = () => assert.fail('Reading a chip workspace cannot order hardware or change a draft');
const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
function source() {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/wave27-appliance-published.json', import.meta.url), 'utf8'));
  if (!loaded.ok) throw Error(loaded.error);
  return loaded.state;
}
function element(html: string, marker: string) {
  const first = [...html.matchAll(/<([a-z][a-z0-9-]*)\b[^>]*>/g)].find(match => match[0].includes(marker));
  assert.ok(first, 'Missing ' + marker);
  const tags = new RegExp('<\\/?' + first[1] + '\\b[^>]*>', 'g'); tags.lastIndex = first.index!;
  let depth = 0;
  for (let token = tags.exec(html); token; token = tags.exec(html)) {
    depth += token[0].startsWith('</') ? -1 : 1;
    if (!depth) return html.slice(first.index, tags.lastIndex);
  }
  assert.fail('Unclosed ' + marker);
}

test('a qualified chip opens production directly with a separate foundry comparison view and no disclosure stack', () => {
  const game = source(), before = serializeState(game), chips = getChipView(game), design = chips.designs[0];
  const html = renderToStaticMarkup(<ChipsPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />);
  assert.doesNotMatch(html, /<details\b|<summary\b/);
  assert.match(html, /aria-label="Chip workspaces"/);
  const selected = element(html, 'id="chip-design-' + design.id + '"');
  assert.doesNotMatch(selected.match(/^<div[^>]*>/)![0], /hidden/);
  assert.match(selected, /aria-pressed="true">Production<\/button>/);
  assert.doesNotMatch(element(selected, 'aria-label="Production order"').match(/^<section[^>]*>/)![0], /hidden/);
  assert.match(element(selected, 'aria-label="Production payback estimate"').match(/^<section[^>]*>/)![0], /hidden=""/);
  assert.match(selected, /data-studio-review="order_chip_batch"/);
  assert.match(selected, /aria-label="Foundry comparison"/);
  assert.match(element(selected, 'id="' + design.id + '-order-panel-compare"').match(/^<div[^>]*>/)![0], /hidden=""/);
  assert.match(selected, /<caption>Production for 1 rack<\/caption>/);
  assert.equal(serializeState(game), before);
});

test('a second paid design keeps separate mounted production drafts and a single visible selected chip', () => {
  let game = source();
  const queued = submitCommand(game, { kind: 'start_chip_design', name: 'Training prototype', spec: { architecture: 'dense', target: 'training', memory: 'balanced' } });
  assert.ok(queued.accepted, queued.reason?.message);
  const started = advanceWeek(queued.state); assert.ok(started.accepted, started.reason?.message); game = started.state;
  const chips = getChipView(game); assert.equal(chips.designs.length, 2);
  const before = serializeState(game), html = renderToStaticMarkup(<ChipsPanel game={game} view={getGameView(game)} canAct onQueue={noAction} />);
  for (const [index, design] of chips.designs.entries()) {
    const retained = element(html, 'id="chip-design-' + design.id + '"');
    assert.equal(retained.match(/^<div[^>]*>/)![0].includes('hidden=""'), index !== 0);
    for (const field of ['batch-size', 'batch-location', 'foundry', 'utilization']) {
      assert.equal(html.split('id="' + design.id + '-' + field + '"').length - 1, 1, 'One retained ' + field + ' input per chip');
    }
  }
  const newDesign = chips.designs.find(design => design.name === 'Training prototype')!;
  const progress = renderToStaticMarkup(<ChipDesignWorkspace game={game} canAct onQueue={noAction} design={newDesign} chips={chips} />);
  assert.match(progress, /aria-pressed="true">Progress<\/button>/);
  assert.match(element(progress, 'aria-label="Production order"'), /data-studio-review="order_chip_batch"[^>]*disabled=""/);
  assert.equal(serializeState(game), before);
});

test('design pagination preserves selection identity and never renders more than three choices', () => {
  const design = getChipView(source()).designs[0];
  const designs = Array.from({ length: 13 }, (_, index) => ({ ...design, id: 'design-' + index, name: 'Design ' + index }));
  const first = renderToStaticMarkup(<ChipDesignList designs={designs} selectedId="design-1" page={0} onSelect={noAction} onPageChange={noAction} />);
  assert.equal((first.match(/aria-controls="chip-design-/g) ?? []).length, 3);
  assert.match(text(first), /1–3 of 13 designs/);
  const last = renderToStaticMarkup(<ChipDesignList designs={designs} selectedId="design-1" page={99} onSelect={noAction} onPageChange={noAction} />);
  assert.equal((last.match(/aria-controls="chip-design-/g) ?? []).length, 1);
  assert.match(text(last), /13–13 of 13 designs/);
  assert.doesNotMatch(last, /aria-pressed="true"/);
  assert.match(last, /<button[^>]*disabled=""[^>]*>Next designs<\/button>/);
});

test('observer production and design actions remain unavailable while specifications stay readable', () => {
  const game = source(), html = renderToStaticMarkup(<ChipsPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />);
  for (const kind of ['order_chip_batch', 'start_chip_design']) {
    const button = [...html.matchAll(/<button\b[^>]*>/g)].find(match => match[0].includes('data-studio-review="' + kind + '"'));
    assert.ok(button, kind); assert.match(button[0], /disabled=""/);
  }
  assert.match(html, /aria-label="Specifications and test results"/);
  assert.match(text(html), /Design fee paid/);
});
