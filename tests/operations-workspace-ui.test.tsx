import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameState } from '../src/contracts/types';
import { advanceWeek, getGameView, submitCommand } from '../src/core/index';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { createStudioPlanDraft, previewStudioPlan } from '../src/core/studio-planning';
import { formatMoney } from '../src/core/math';
import { getHardwarePurchasePreview } from '../src/modules/hardware-purchase-preview';
import { getInfrastructureView } from '../src/modules/infrastructure';
import { createPlayerOnlyState } from './fixtures/player-only';
import { StaffRosterPage, StudioStaffingForm, createStaffingDraft } from '../src/ui/studio-staffing';
import { InfrastructurePanel, RackInventoryPage } from '../src/ui/infrastructure-panel';
import { HardwarePurchasePreview } from '../src/ui/hardware-purchase-preview';
import { StudioPlannerReview, StudioPlannerReports } from '../src/ui/studio-planner';

const noAction = () => assert.fail('Reading and browsing must not change company state');
const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const props = (game: GameState, canAct = true) => ({ game, view: getGameView(game), canAct, onQueue: noAction });
let fixture: GameState | undefined;
function grownCompany(): GameState {
  if (!fixture) {
    const loaded = deserializeState(readFileSync(new URL('./fixtures/wave16-snapshot.json', import.meta.url), 'utf8'));
    if (!loaded.ok) throw Error(loaded.error);
    const settled = advanceWeek(loaded.state);
    assert.ok(settled.accepted, settled.reason?.message);
    fixture = settled.state;
  }
  return structuredClone(fixture);
}
const staff = (game: GameState) => Object.values(game.slices.company.staff).filter(item => item.companyId === game.playerCompanyId)
  .sort((a, b) => a.role.localeCompare(b.role) || a.id.localeCompare(b.id));
function element(html: string, marker: string) {
  const first = [...html.matchAll(/<([a-z][a-z0-9-]*)\b[^>]*>/g)].find(match => match[0].includes(marker));
  assert.ok(first, 'Missing element ' + marker);
  const tags = new RegExp('<\\/?' + first[1] + '\\b[^>]*>', 'g'); tags.lastIndex = first.index!;
  let depth = 0;
  for (let token = tags.exec(html); token; token = tags.exec(html)) {
    depth += token[0].startsWith('</') ? -1 : 1;
    if (!depth) return html.slice(first.index, tags.lastIndex);
  }
  assert.fail('Unclosed element ' + marker);
}
const commandButton = (html: string, kind: string) => [...html.matchAll(/<button\b[^>]*>/g)].find(match => match[0].includes('data-studio-review="' + kind + '"'))?.[0];

test('Hire contains only hiring; Team keeps the exact selected person and exposes capacity without a disclosure', () => {
  const game = grownCompany(), before = serializeState(game), members = staff(game), draft = createStaffingDraft();
  draft.hireRole = 'data'; draft.target = members[8].id;
  const hire = renderToStaticMarkup(<StudioStaffingForm {...props(game)} draft={draft} onChange={noAction} />);
  assert.match(hire, /data-hire-output="data"/);
  assert.doesNotMatch(hire, /aria-label="Team weekly output"|Team capacity by category|data-selected-staff-output=/);
  const team = renderToStaticMarkup(<StudioStaffingForm {...props(game)} draft={{ ...draft, mode: 'assign' }} onChange={noAction} />);
  assert.match(team, new RegExp('data-selected-staff-output="' + members[8].id + '"'));
  const roster = element(team, 'aria-label="Team weekly output"');
  assert.equal((roster.match(/data-staff-output=/g) ?? []).length, 6);
  assert.ok(roster.includes('data-staff-output="' + members[8].id + '"'), 'An explicit employee intent opens that person’s roster page');
  assert.match(team, /<h4>Team capacity by category<\/h4>/);
  assert.doesNotMatch(team, /<summary>Team capacity by category/);
  assert.equal(serializeState(game), before);
  assert.equal(draft.hireRole, 'data'); assert.equal(draft.target, members[8].id);
});

test('employee pagination bounds every page to six and never substitutes another selected person', () => {
  const game = grownCompany(), members = staff(game), selectedId = members[1].id;
  for (const page of [0, 1, 99]) {
    const html = renderToStaticMarkup(<StaffRosterPage members={members} week={game.week} selectedId={selectedId} page={page} onPageChange={noAction} onSelect={noAction} />);
    assert.equal((html.match(/data-staff-output=/g) ?? []).length, 6);
    assert.match(html, /aria-label="Team pages"/);
    if (page === 0) assert.match(html, /<button[^>]*disabled=""[^>]*>Previous employees<\/button>/);
    else {
      assert.ok(!html.includes('data-staff-output="' + selectedId + '"'));
      assert.doesNotMatch(html, /data-selected="true"/);
      assert.match(html, /<button[^>]*disabled=""[^>]*>Next employees<\/button>/);
    }
  }
});

test('rack inventory paginates six rows while one selected rack exposes its action and current engine quote', () => {
  const game = grownCompany(), before = serializeState(game);
  const html = renderToStaticMarkup(<InfrastructurePanel {...props(game)} />);
  const selected = element(html, 'id="selected-rack-controls"');
  assert.equal((html.match(/id="selected-rack-controls"/g) ?? []).length, 1);
  assert.equal((html.match(/data-rack-id=/g) ?? []).length, 6);
  assert.doesNotMatch(element(html, 'id="infrastructure-racks"').match(/^<section[^>]*>/)![0], /hidden/);
  assert.match(element(html, 'id="infrastructure-purchase"').match(/^<section[^>]*>/)![0], /hidden=""/);
  assert.doesNotMatch(html, /aria-label="Purchase preview"/);
  assert.ok(selected.indexOf('data-studio-review="set_rack_parked"') < selected.indexOf('<details'), 'Parking is outside the optional relocation disclosure');
  assert.doesNotMatch(commandButton(selected, 'set_rack_parked')!, /disabled/);
  assert.match(text(html), /1–6 of 8 racks/);
  const racks = getInfrastructureView(game).racks;
  const finalPage = renderToStaticMarkup(<RackInventoryPage racks={racks} selectedId={racks[0].id} page={99} relocatingIds={new Set()} onSelect={noAction} onPageChange={noAction} />);
  assert.equal((finalPage.match(/data-rack-id=/g) ?? []).length, 2);
  assert.match(text(finalPage), /7–8 of 8 racks/);
  assert.doesNotMatch(finalPage, /aria-pressed="true"/, 'Paging does not silently choose a different rack');
  assert.equal(serializeState(game), before);
});

test('fresh infrastructure opens purchase directly and queued or observer rack changes stay disabled', () => {
  const fresh = createPlayerOnlyState(), empty = renderToStaticMarkup(<InfrastructurePanel {...props(fresh)} />);
  assert.doesNotMatch(element(empty, 'id="infrastructure-purchase"').match(/^<section[^>]*>/)![0], /hidden/);
  assert.match(element(empty, 'id="infrastructure-purchase"'), /aria-label="Purchase preview"/);
  assert.doesNotMatch(empty, /<details\b|<summary\b/);
  const game = grownCompany(), rack = getInfrastructureView(game).racks[0];
  const queued = submitCommand(game, { kind: 'set_rack_parked', rackId: rack.id, parked: true });
  assert.ok(queued.accepted, queued.reason?.message);
  const pending = renderToStaticMarkup(<InfrastructurePanel {...props(queued.state)} />);
  assert.match(commandButton(pending, 'set_rack_parked')!, /disabled=""/);
  assert.match(text(pending), new RegExp('Scheduled for Week ' + (game.week + 1)));
  const observer = renderToStaticMarkup(<InfrastructurePanel {...props(game, false)} />);
  assert.match(commandButton(observer, 'set_rack_parked')!, /disabled=""/);
  assert.match(observer, /aria-label="GPU rack inventory"/);
});

test('purchase forecast shows connected capacity and a paid workload that fills its exact shortfall', () => {
  const released = deserializeState(readFileSync(new URL('./fixtures/wave16-snapshot.json', import.meta.url), 'utf8'));
  assert.ok(released.ok);
  const game = released.state, before = serializeState(game);
  const payload = { kind: 'order_rack', hardwareId: 'training', location: 'colocation' } as const;
  const preview = getHardwarePurchasePreview(game, payload);
  const job = preview.workloads.find(row => row.label === 'Archive tagging');
  assert.ok(job && job.beforeCUw < job.requestedCUw && job.afterCUw === job.requestedCUw);
  assert.ok(preview.destinationPool);
  const html = renderToStaticMarkup(<HardwarePurchasePreview game={game} payload={payload} />);
  assert.match(html, /Connected pool after installation/);
  assert.ok(html.includes(preview.destinationPool.name));
  assert.match(html, /Archive tagging/);
  assert.match(html, /Current demand fully granted/);
  assert.match(html, /Earliest installed/);
  assert.match(html, /Earliest usable/);
  assert.doesNotMatch(html, /data-studio-review=/);
  assert.equal(serializeState(game), before);
});

test('an unaffordable valid order retains its quote and a rejected site renders the exact blocker', () => {
  const game = createPlayerOnlyState();
  game.slices.company.companies[game.playerCompanyId].cashCents = 0;
  const payload = { kind: 'order_rack', hardwareId: 'general', location: 'colocation' } as const;
  const priced = getHardwarePurchasePreview(game, payload);
  assert.equal(priced.reason?.code, 'INSUFFICIENT_FUNDS');
  const html = renderToStaticMarkup(<HardwarePurchasePreview game={game} payload={payload} />);
  assert.ok(text(html).includes(priced.reason!.message));
  assert.ok(text(html).includes(formatMoney(priced.upfrontCostCents)));
  assert.match(html, /Capacity in this order/);
  const invalid = { ...payload, location: 'missing-site' };
  const unavailable = getHardwarePurchasePreview(game, invalid);
  const blocked = renderToStaticMarkup(<HardwarePurchasePreview game={game} payload={invalid} />);
  assert.ok(text(blocked).includes(unavailable.reason!.message));
  assert.doesNotMatch(blocked, /\$0\.00|Earliest installed|Capacity in this order/);
});

test('a real forecast names acquisition and retrieval work and keeps identifiers out of warning and job labels', () => {
  const game = grownCompany(), before = serializeState(game), preview = previewStudioPlan(game, createStudioPlanDraft(game));
  assert.ok(preview.proposed, preview.reason ?? '');
  const acquisition = preview.proposed.requests.find(item => item.id.startsWith('acquire-company:'));
  const retrieval = preview.proposed.requests.find(item => item.taskId.startsWith('retrieval:'));
  assert.equal(acquisition?.label, 'Customer acquisition');
  assert.equal(retrieval?.label, 'Maintain retrieval index · Business Documents');
  assert.equal(acquisition?.taskId, game.playerCompanyId, 'Only presentation labels change; identity stays intact');
  const review = renderToStaticMarkup(<StudioPlannerReview preview={preview} canAct paused onApply={noAction} />);
  assert.doesNotMatch(text(review), /company-player|retrieval:/);
  assert.equal((text(review).match(/Customer acquisition is short of Business points/g) ?? []).length, 1);
  assert.doesNotMatch(text(review), /Business: 45 of 50 points allocated/);
  const jobs = renderToStaticMarkup(<StudioPlannerReports baseline={preview.baseline!} proposed={{ ...preview.proposed, requests: [acquisition!, retrieval!] }} tab="jobs" onTabChange={noAction} />);
  assert.doesNotMatch(text(jobs), /company-player|retrieval:/);
  assert.match(text(jobs), /No compute required/);
  assert.equal(serializeState(game), before);
});
