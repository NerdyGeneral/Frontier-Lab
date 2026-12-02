import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialState } from '../src/core/engine';
import { createStudioPlanDraft, previewStudioPlan } from '../src/core/studio-planning';
import { serializeState } from '../src/core/snapshot';
import { formatMoney } from '../src/core/math';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { StudioPlanPreview, StudioRequestView } from '../src/contracts/wave25-studio';
import { StudioPlanner, StudioPlannerReview, StudioPlannerReports, selectPlannerInputView, plannerComputeReason, type StudioPlannerReportTab } from '../src/ui/studio-planner';

const noAction = () => assert.fail('Reading the resource plan must not apply any changes');
const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const applyButton = (html: string) => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
  .find(match => /Apply plan for Week|Plan queued/.test(text(match[2])));

function healthyPreview(): StudioPlanPreview {
  const game = createInitialState(), draft = createStudioPlanDraft(game);
  draft.hires.data = 1;
  const preview = previewStudioPlan(game, draft);
  assert.ok(preview.valid, preview.reason ?? '');
  return structuredClone(preview);
}

function request(overrides: Partial<StudioRequestView> = {}): StudioRequestView {
  return { id: 'test-request', taskId: 'test-task', label: 'Model service', category: 'serving',
    requestedWork: U, grantedWork: U, physicalWork: U, requestedMemory: U, grantedMemory: U,
    poolId: 'general-cloud', poolName: 'General cloud', largestCompatibleMemory: 8 * U,
    staff: [], reason: '', liveServing: true, ...overrides };
}

function render(preview: StudioPlanPreview, props: Partial<Parameters<typeof StudioPlannerReview>[0]> = {}) {
  return renderToStaticMarkup(<StudioPlannerReview preview={preview} canAct paused onApply={noAction} {...props} />);
}

test('resource editor uses a direct heading and keeps form inspection free of changes', () => {
  const game = createInitialState(), before = serializeState(game);
  const html = renderToStaticMarkup(<StudioPlanner game={game} canAct paused onApplyPlan={noAction} />);
  assert.match(html, /<h2>Plan resources<\/h2>/);
  assert.doesNotMatch(html, /Put your resources to work|PLAN THE NEXT WEEK/);
  assert.match(html, /id="studio-plan-cloud"/);
  assert.equal([...html.matchAll(/type="range"/g)].length, 3, 'Compute is adjustable with a slider in the combined planner too');
  assert.doesNotMatch(html, /<button[^>]*>[^<]*Preview Week|>Preview Week /);
  assert.match(text(html), /update automatically/);
  assert.doesNotMatch(html, /<details\b|<summary\b/);
  assert.match(html, /aria-label="People planning view"/);
  assert.match(text(html), /Current team.*Hiring/);
  assert.match(html, /aria-label="Resource controls"/);
  assert.match(html.match(/<section[^>]*id="studio-plan-people-editor"[^>]*>/)![0], /hidden=""/);
  assert.doesNotMatch(html.match(/<section[^>]*id="studio-plan-compute-editor"[^>]*>/)![0], /hidden=""/);
  assert.match(html, /aria-label="Live resource forecast"/);
  assert.equal(serializeState(game), before);
});

test('switching Compute and People preserves pending hires, exact allocations and incomplete input', () => {
  const form = { hires: { data: '2', ml: '1', research: '0', infrastructure: '0', commercial: '0', hardware: '0' },
    cloud: '8', allocation: { serving: '1.25', development: '2.', research: '' } };
  const signature = JSON.stringify(form);
  const compute = { inputView: 'compute' as const, form };
  const people = selectPlannerInputView(compute, 'people');
  assert.equal(people.inputView, 'people');
  assert.equal(people.form, form, 'Switching editors retains the original draft owner');
  const returned = selectPlannerInputView(people, 'compute');
  assert.equal(returned.inputView, 'compute');
  assert.equal(returned.form, form);
  assert.equal(JSON.stringify(returned.form), signature, 'A view change cannot alter the quoted draft or normalize an unfinished entry');
  assert.equal(selectPlannerInputView(returned, 'compute'), returned, 'Selecting the current editor is a no-op');
});

test('forecast keeps its decision visible and renders one flat report without disclosures', () => {
  const preview = healthyPreview(), html = render(preview), button = applyButton(html)!;
  assert.ok(button);
  assert.doesNotMatch(button[1], /disabled/);
  assert.equal([...html.matchAll(/>Apply plan for Week /g)].length, 1);
  for (const label of ['Upfront cost', 'Weekly cost change', 'Cash after next week', 'Constrained jobs', 'Live service capacity']) {
    assert.ok(text(html).includes(label), label);
  }
  assert.ok(text(html).includes(formatMoney(preview.proposed!.cashCents)));
  assert.match(text(html), /Constrained jobs 0 of 0 scheduled requests/);
  assert.match(text(html), /Live service capacity None active/);
  assert.doesNotMatch(html, /<details\b|<summary\b/);
  assert.equal([...html.matchAll(/role="tab"/g)].length, 4);
  assert.equal([...html.matchAll(/role="tabpanel"/g)].length, 1);
  assert.ok(html.indexOf('aria-label="Plan impact"') < html.indexOf('Apply plan for Week'));
  assert.ok(html.indexOf('aria-label="Planned changes"') < html.indexOf('Apply plan for Week'));
  assert.ok(html.indexOf('Apply plan for Week') < html.indexOf('role="tablist"'));
  assert.ok(preview.changes.every(change => text(html).includes(change)), 'All queued changes stay visible without opening a report');
  assert.match(html, /<caption>Next-week finances<\/caption>/);
  assert.doesNotMatch(html, /<caption>Week .* workforce<\/caption>|<caption>Next-week hardware capacity<\/caption>/);
});

test('each forecast tab exposes its required evidence and only one labelled report panel', () => {
  const preview = healthyPreview();
  preview.proposed!.requests = [request()];
  preview.proposed!.commitments.assured = 1;
  const labels: Record<StudioPlannerReportTab, string> = { costs: 'Next-week finances', team: 'workforce', jobs: 'Work and memory by job', pools: 'Next-week hardware capacity' };
  for (const tab of ['costs', 'team', 'jobs', 'pools'] as const) {
    const html = renderToStaticMarkup(<StudioPlannerReports baseline={preview.baseline!} proposed={preview.proposed!} tab={tab} onTabChange={noAction} />);
    assert.doesNotMatch(html, /<details\b|<summary\b/);
    assert.equal([...html.matchAll(/role="tabpanel"/g)].length, 1, tab);
    assert.equal([...html.matchAll(/aria-selected="true"/g)].length, 1, tab);
    assert.equal([...html.matchAll(/<caption>/g)].length, 1, tab);
    assert.ok(text(html).includes(labels[tab]), tab);
    const selectedId = html.match(/role="tab" id="([^"]+)" aria-selected="true"/)?.[1];
    const panelLabel = html.match(/role="tabpanel" aria-labelledby="([^"]+)"/)?.[1];
    assert.ok(selectedId);
    assert.equal(panelLabel, selectedId, 'The visible report is labelled by its selected tab');
    if (tab === 'jobs') {
      assert.match(text(html), /1 signed contract/);
      assert.match(text(html), /Model service.*Live service/);
      assert.match(text(html), /General cloud/);
    }
    if (tab === 'pools') assert.match(text(html), /Separate pools cannot combine their memory/);
  }
});

test('the retained report choice stays selected while a forecast is stale or refreshed', () => {
  const preview = healthyPreview();
  preview.proposed!.requests = [request()];
  for (const props of [{}, { stale: true, previewing: true }, { companyChanged: true, stale: true }]) {
    const html = render(preview, { ...props, reportTab: 'jobs', onReportTabChange: noAction });
    assert.match(html, /<caption>Work and memory by job<\/caption>/);
    assert.doesNotMatch(html, /<caption>Next-week finances<\/caption>/);
    assert.equal([...html.matchAll(/aria-selected="true"/g)].length, 1);
    if ('stale' in props) assert.match(applyButton(html)![1], /disabled=""/);
  }
});

test('service, staffing and memory constraints remain visible without changing the selected report', () => {
  const preview = healthyPreview();
  preview.proposed!.requests = [request({ grantedWork: U / 2, staff: [{ role: 'commercial', requested: U, granted: 0 }], reason: 'Not enough business points.' }), request({ id: 'large', label: 'Large model training', category: 'development', liveServing: false, requestedMemory: 10 * U, grantedMemory: 0, grantedWork: 0 })];
  preview.proposed!.workforce.granted.commercial = 0;
  preview.proposed!.commitments.assured = 1;
  const html = render(preview);
  assert.match(text(html), /Constrained jobs 2 of 2 scheduled requests/);
  assert.match(text(html), /Live service capacity 0 \/ 1 covered/);
  assert.match(text(html), /Not enough business points/);
  assert.match(text(html), /Large model training needs 10 MU together; the largest compatible pool has 8 MU/);
  assert.match(text(html), /Separate pools cannot combine their memory/);
  assert.ok(html.indexOf('aria-label="Plan constraints and warnings"') < html.indexOf('role="tablist"'));
  assert.match(html, /<caption>Next-week finances<\/caption>/, 'Constraints do not automatically switch the player to another report');
  assert.doesNotMatch(html, /<caption>Work and memory by job<\/caption>/);
});

test('unpaid bills stay visible outside reports and job pagination cannot hide a critical warning', () => {
  const preview = healthyPreview();
  preview.proposed!.arrearsCents = 12345;
  preview.proposed!.requests = Array.from({ length: 13 }, (_, index) => request({ id: 'job-' + index, label: 'Job ' + index, ...(index === 12 ? { grantedWork: 0, reason: 'Critical service shortage.' } : {}) }));
  const html = render(preview);
  assert.ok(text(html).includes(formatMoney(12345) + ' unpaid bills'));
  assert.match(text(html), /Job 12: Critical service shortage/);
  assert.ok(html.indexOf('Critical service shortage') < html.indexOf('role="tablist"'));
  const jobs = renderToStaticMarkup(<StudioPlannerReports baseline={preview.baseline!} proposed={preview.proposed!} tab="jobs" onTabChange={noAction} />);
  assert.match(text(jobs), /1–6 of 13 jobs/);
  assert.match(jobs, />Job 5</);
  assert.doesNotMatch(jobs, />Job 6<|>Job 12</);
  assert.match(jobs, /aria-label="Next jobs"/);
});

test('generated staff warnings appear once while compute, memory and service-reduction reasons survive', () => {
  const preview = healthyPreview();
  const blocked = request({ label: 'Customer acquisition', grantedWork: 0, grantedMemory: 0,
    staff: [{ role: 'commercial', requested: 2 * U, granted: U }],
    reason: 'Memory full: this request needs 1 MU in one compatible pool. Business: 20 of 40 points allocated.' });
  preview.proposed!.requests = [blocked];
  preview.warnings = [`${blocked.label}: ${blocked.reason}`, 'Live service receives less work; this plan reduces live service.'];
  const html = render(preview), visible = text(html);
  assert.equal((visible.match(/Customer acquisition is short of Business points/g) ?? []).length, 1);
  assert.equal((visible.match(/Memory full: this request needs 1 MU/g) ?? []).length, 1);
  assert.doesNotMatch(visible, /Business: 20 of 40 points allocated/);
  assert.match(visible, /this plan reduces live service/);
  assert.equal(plannerComputeReason(blocked), 'Memory full: this request needs 1 MU in one compatible pool.');
  const independent = { ...blocked, reason: 'Business: 10 of 40 points allocated. Waiting for a compatible pool.' };
  assert.equal(plannerComputeReason(independent), independent.reason, 'Only the exact generated sentence is redundant; different evidence must survive');
  assert.match(applyButton(render(preview, { stale: true }))![1], /disabled=""/);
});

test('stale, blocked, running, busy, observer and already-applied reviews cannot use the apply action', () => {
  const preview = healthyPreview();
  for (const props of [{ stale: true }, { stale: true, companyChanged: true }, { paused: false }, { previewing: true }, { canAct: false }, { applied: true }]) {
    assert.match(applyButton(render(preview, props))![1], /disabled=""/, JSON.stringify(props));
  }
  assert.match(text(render(preview, { stale: true })), /Your inputs changed. Updating the forecast automatically/);
  assert.match(text(render(preview, { stale: true, companyChanged: true })), /The company changed. The forecast updates automatically/);
  const blocked = { ...preview, valid: false, reason: 'The resource plan is no longer affordable.', proposed: null };
  const html = render(blocked);
  assert.match(applyButton(html)![1], /disabled=""/);
  assert.match(text(html), /Cash after next week Unavailable/);
  assert.match(text(html), /The resource plan is no longer affordable/);
});
