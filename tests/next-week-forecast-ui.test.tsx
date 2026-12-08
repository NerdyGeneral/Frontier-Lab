import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialState } from '../src/core/engine';
import { createStudioPlanDraft, previewStudioPlan } from '../src/core/studio-planning';
import { formatMoney } from '../src/core/math';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { StudioPlanPreview, StudioRequestView } from '../src/contracts/wave25-studio';
import { NextWeekReports, nextWeekWarnings, plannerComputeReason, type NextWeekReportTab } from '../src/ui/next-week-forecast';

const noAction = () => assert.fail('Reading the forecast must not change the selected report');
const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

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

test('each forecast tab exposes its required evidence and only one labelled report panel', () => {
  const preview = healthyPreview();
  preview.proposed!.requests = [request()];
  preview.proposed!.commitments.assured = 1;
  const labels: Record<NextWeekReportTab, string> = { costs: 'Next-week finances', team: 'workforce', jobs: 'Work and memory by job', pools: 'Next-week hardware capacity' };
  for (const tab of ['costs', 'team', 'jobs', 'pools'] as const) {
    const html = renderToStaticMarkup(<NextWeekReports baseline={preview.baseline!} proposed={preview.proposed!} tab={tab} onTabChange={noAction} />);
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

test('service, staffing and memory constraints remain visible without changing the selected report', () => {
  const preview = healthyPreview();
  preview.proposed!.requests = [request({ grantedWork: U / 2, staff: [{ role: 'commercial', requested: U, granted: 0 }], reason: 'Not enough business points.' }), request({ id: 'large', label: 'Large model training', category: 'development', liveServing: false, requestedMemory: 10 * U, grantedMemory: 0, grantedWork: 0 })];
  preview.proposed!.workforce.granted.commercial = 0;
  preview.proposed!.commitments.assured = 1;
  const warnings = nextWeekWarnings(preview).join(' ');
  assert.match(warnings, /Not enough business points/);
  assert.match(warnings, /Large model training needs 10 MU together; the largest compatible pool has 8 MU/);
  assert.match(warnings, /Separate pools cannot combine their memory/);
  const html = renderToStaticMarkup(<NextWeekReports baseline={preview.baseline!} proposed={preview.proposed!} tab="costs" onTabChange={noAction} />);
  assert.match(html, /<caption>Next-week finances<\/caption>/, 'Constraints do not automatically switch the player to another report');
  assert.doesNotMatch(html, /<caption>Work and memory by job<\/caption>/);
});

test('unpaid bills stay visible outside reports and job pagination cannot hide a critical warning', () => {
  const preview = healthyPreview();
  preview.proposed!.arrearsCents = 12345;
  preview.proposed!.requests = Array.from({ length: 13 }, (_, index) => request({ id: 'job-' + index, label: 'Job ' + index, ...(index === 12 ? { grantedWork: 0, reason: 'Critical service shortage.' } : {}) }));
  const warnings = nextWeekWarnings(preview).join(' ');
  assert.ok(warnings.includes(formatMoney(12345) + ' in bills would remain unpaid'));
  assert.match(warnings, /Job 12: Critical service shortage/, 'pagination in the jobs report cannot hide a critical warning');
  const jobs = renderToStaticMarkup(<NextWeekReports baseline={preview.baseline!} proposed={preview.proposed!} tab="jobs" onTabChange={noAction} />);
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
  const visible = nextWeekWarnings(preview).join(' ');
  assert.equal((visible.match(/Customer acquisition is short of Business points/g) ?? []).length, 1);
  assert.equal((visible.match(/Memory full: this request needs 1 MU/g) ?? []).length, 1);
  assert.doesNotMatch(visible, /Business: 20 of 40 points allocated/);
  assert.match(visible, /this plan reduces live service/);
  assert.equal(plannerComputeReason(blocked), 'Memory full: this request needs 1 MU in one compatible pool.');
  const independent = { ...blocked, reason: 'Business: 10 of 40 points allocated. Waiting for a compatible pool.' };
  assert.equal(plannerComputeReason(independent), independent.reason, 'Only the exact generated sentence is redundant; different evidence must survive');
});

