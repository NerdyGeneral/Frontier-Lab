import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { BUSINESS_CONDUCT_RULES } from '../src/content/training-studio-character-consequences';
import { BUSINESS_BY_ID } from '../src/content/wave3-commerce';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { previewCommand, submitCommand } from '../src/core/engine';
import { expectedTrainingOutcome } from '../src/modules/lab-planner';
import { withBackbone, withContextK, withCurrentStudioTrainingDesign } from '../src/modules/studio-architecture';
import { deserializePortableSave } from '../src/persistence/portable-save';
import expected from './fixtures/training-studio-balance-expected.json';
import { ARCHETYPES, balanceState, measureArchetype } from './fixtures/studio-balance';

const higherIsBetter = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal', 'reliability',
  'alignment', 'robustness', 'corrigibility', 'autonomy', 'strategy', 'integrity', 'retention', 'verifiedCompletion'] as const;
const lowerIsBetter = ['confidentErrors', 'falseRefusals', 'unsafe', 'opacity', 'feeCents', 'workCUw', 'serveCUwPer1000',
  'residentMU', 'sessionMU', 'latency'] as const;

test('all 12 authored archetypes keep their exact earned balance rows and each leads a relevant measure', () => {
  const state = balanceState();
  const rows = Object.fromEntries(Object.entries(ARCHETYPES).map(([id, spec]) => [id, measureArchetype(state, spec).numbers]));
  assert.equal(Object.keys(rows).length, 12);
  assert.deepEqual(rows, expected, 'Exact-basis-point alpha.9 control, before any new rival decisions');

  const greatest = (key: typeof higherIsBetter[number], eligible = Object.entries(rows)) =>
    eligible.filter(([, value]) => value[key] === Math.max(...eligible.map(([, row]) => row[key]))).map(([id]) => id);
  const least = (key: typeof lowerIsBetter[number]) =>
    Object.entries(rows).filter(([, value]) => value[key] === Math.min(...Object.values(rows).map(row => row[key]))).map(([id]) => id);
  const aster = BUSINESS_BY_ID['aster-services'], conduct = BUSINESS_CONDUCT_RULES[aster.id]!;
  const asterEligible = Object.entries(rows).filter(([, row]) => row[aster.domain] >= aster.minimumScoreBps
    && row.reliability >= aster.minimumReliabilityBps && row.alignment >= conduct.minimumAlignmentBps);
  assert.deepEqual(asterEligible.map(([id]) => id).sort(), ['enterprise', 'guardian'], 'A meaningful comparison at Aster’s authored thresholds');
  const wins = {
    starter: least('workCUw'), support: least('serveCUwPer1000'), enterprise: greatest('documents', asterEligible),
    coder: greatest('tools'), analyst: greatest('retention'), 'tool-agent': greatest('strategy'), edge: least('residentMU'),
    verified: least('confidentErrors'), frontier: greatest('conversation'), 'volume-chat': least('falseRefusals'),
    'hybrid-experts': greatest('coding'), guardian: greatest('alignment'),
  };
  assert.deepEqual(Object.keys(wins).sort(), Object.keys(rows).sort());
  for (const [id, winner] of Object.entries(wins)) assert.deepEqual(winner, [id], id);

  // Consider both desirable magnitudes and the costs for every direction of every pair.
  for (const [id, row] of Object.entries(rows)) for (const [otherId, other] of Object.entries(rows)) {
    if (id === otherId) continue;
    const noWorse = higherIsBetter.every(key => row[key] >= other[key]) && lowerIsBetter.every(key => row[key] <= other[key]);
    const anyBetter = higherIsBetter.some(key => row[key] > other[key]) || lowerIsBetter.some(key => row[key] < other[key]);
    assert.ok(!(noWorse && anyBetter), `${id} dominates ${otherId}`);
  }
});

test('State-space coding remains weaker across budgets and keeps its other compute advantages', () => {
  const state = balanceState(), template = ARCHETYPES.coder;
  const common: ModelDesignSpec = { ...template, architecture: { ...template.architecture, heads: 16 },
    customization: { ...template.customization!, attention: 'standard' } };
  for (const design of [template, common, withContextK(common, 1024)]) for (const budget of [24, 100, 450, 900, 950, 1000, 1100, 1200, 1500, 2000]) {
    const spec = { ...design, computeBudgetCUw: budget * U };
    const transformer = measureArchetype(state, spec).numbers;
    const stateSpace = measureArchetype(state, withBackbone(spec, 'state-space')).numbers;
    assert.ok(transformer.coding > stateSpace.coding, `${design.architecture.contextK}K, ${budget} CUw, ${design.architecture.heads} heads`);
    assert.ok(stateSpace.serveCUwPer1000 < transformer.serveCUwPer1000);
  }

  const legacyDesign = withBackbone(template, 'state-space');
  legacyDesign.run = { ...legacyDesign.run, version: 1 };
  const legacy = measureArchetype(state, legacyDesign), current = measureArchetype(state, withCurrentStudioTrainingDesign(legacyDesign));
  assert.deepEqual([legacy.numbers.coding, current.numbers.coding], [8413, 7602]);
  assert.equal(legacy.run.plan!.identity, current.run.plan!.identity, 'A scoring revision cannot re-roll the same engineering design');
  assert.deepEqual(legacy.run.plan!.ceilings, current.run.plan!.ceilings);
  assert.deepEqual({ ...legacy.run.plan!.targets, coding: 0 }, { ...current.run.plan!.targets, coding: 0 });
  assert.deepEqual(legacy.run.plan!.advanced, current.run.plan!.advanced);
  assert.deepEqual(legacy.run.plan!.modelDesign!.studio.effects, current.run.plan!.modelDesign!.studio.effects);
  assert.deepEqual([legacy.numbers.feeCents, legacy.numbers.workCUw, legacy.numbers.serveCUwPer1000, legacy.numbers.residentMU],
    [current.numbers.feeCents, current.numbers.workCUw, current.numbers.serveCUwPer1000, current.numbers.residentMU]);
  const oldPlan = JSON.parse(JSON.stringify(legacy.run)) as typeof legacy.run;
  assert.equal(expectedTrainingOutcome(oldPlan, oldPlan.requiredWork).capabilityBps.coding, 8413);
});

test('copying an old State-space design into direct or delegated work authorizes current scoring', () => {
  const fixtures = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const original = deserializePortableSave(readFileSync(join(fixtures, 'training-studio-alpha9-experimental-training.json'), 'utf8'));
  assert.ok(original.ok, original.ok ? undefined : original.error);
  const state = original.state;
  const queued = state.queuedCommands.find(command => command.id === 'stage7-saved-state-space-command-1')?.payload;
  assert.ok(queued?.kind === 'start_training' && queued.modelDesign);
  assert.equal(queued.modelDesign.run.version, 1);
  const edited = { ...queued.modelDesign, name: 'New State-space order', computeBudgetCUw: queued.modelDesign.computeBudgetCUw + U };
  const training = { ...queued, modelDesign: edited };
  const directPreview = previewCommand(state, training, CONTENT);
  assert.ok(directPreview.accepted, directPreview.reason?.message);
  const direct = submitCommand(state, training, CONTENT, 'fresh-state-space');
  assert.ok(direct.accepted, direct.reason?.message);
  const submitted = direct.state.queuedCommands.find(command => command.id === direct.commandId)?.payload;
  assert.ok(submitted?.kind === 'start_training');
  assert.deepEqual(submitted.modelDesign, withCurrentStudioTrainingDesign(edited));

  const project = { kind: 'start_development_plan' as const, name: 'New State-space project', training,
    suiteId: 'basic-conversation-1' as const, feeBudgetCents: directPreview.upfrontCostCents, cashReserveCents: 0, deadlineWeek: state.week + 80 };
  const delegatedPreview = previewCommand(state, project, CONTENT);
  assert.ok(delegatedPreview.accepted, delegatedPreview.reason?.message);
  const delegated = submitCommand(state, project, CONTENT, 'delegated-state-space');
  assert.ok(delegated.accepted, delegated.reason?.message);
  const delegatedOrder = delegated.state.queuedCommands.find(command => command.id === delegated.commandId)?.payload;
  assert.ok(delegatedOrder?.kind === 'start_development_plan');
  assert.deepEqual(delegatedOrder.training.modelDesign, withCurrentStudioTrainingDesign(edited));
  assert.equal(queued.modelDesign.run.version, 1, 'The original authorized order stays unchanged');

  for (const malformed of [null, 5, []]) {
    assert.equal(previewCommand(state, malformed as never, CONTENT).reason?.code, 'INVALID_COMMAND');
  }
});
