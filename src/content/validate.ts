import { DESIGN_RESEARCH_IDS } from './model-designs';
import { CUSTOMIZATION_RESEARCH_IDS } from './model-customization-research';
import { AI_SYSTEM_RESEARCH_IDS } from './ai-systems';
import { validateResearchEraContent } from './research-era-validation';
import { INDUSTRY_SITE_LIMITS } from './industry/world-regions';
import { validateIndustryContent } from './industry/validate';
import { validateSupplyContent } from './supply/validate';
import { STUDIO_RESEARCH_IDS } from './training-studio-research';
import { INCIDENT_TYPE_IDS, INCIDENT_TYPES } from './incidents';
import { AUTOMATIONS, AUTOMATION_IDS, DIMENSION_RULES, OUTPUT_CURVE, SLOT_DEFINITIONS, SLOT_DIMENSIONS, SLOT_IDS } from './slots';
import { isGovernanceSlot } from '../contracts/fleet';
import { EVALUATION_SUITES } from './wave2-lab';
import { SYSTEM_RULES } from './wave4-research';
import type { GameContent } from '../contracts/types';

type RecordValue = Record<string, unknown>;
const RESOURCE_SCALE = 1_000_000_000;
// What the engine names directly, so content must keep it. Content may add to each list:
// a new role, hardware kind, research program or applied branch is accepted when it is
// well-formed and consistent with the rest of the catalog.
const REQUIRED_ROLES = ['research', 'ml', 'data', 'infrastructure', 'commercial', 'hardware'];
const REQUIRED_HARDWARE_IDS = ['general'];
const CORE_IDS = Array.from({ length: 16 }, (_, index) => `R${index + 1}`);
const REQUIRED_PARENTS: Readonly<Record<string, string>> = {
  R1A: 'R1', R1B: 'R1', R2A: 'R2', R3B: 'R3', R4B: 'R4', R4C: 'R4', R5A: 'R5', R6A: 'R6',
  R7A: 'R7', R8A: 'R8', R8B: 'R8', R9A: 'R9', R10A: 'R10', R11A: 'R11', R12A: 'R12',
};
const REQUIRED_ROOTS = [...CORE_IDS, 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', ...DESIGN_RESEARCH_IDS, ...CUSTOMIZATION_RESEARCH_IDS, ...AI_SYSTEM_RESEARCH_IDS, ...STUDIO_RESEARCH_IDS];
/** Hard bounds on authored lists; not balance numbers. */
const MAX_FACILITY_STAGES = 16, MAX_CLOCK_SPEEDS = 8, MAX_CLOCK_SPEED = 100;
const MODEL_FAMILIES = ['edge', 'compact', 'medium', 'large', 'frontier'], MODEL_ARCHITECTURES = ['dense', 'sparse'], MODEL_STATUSES = ['checkpoint', 'evaluated', 'released'];

/**
 * Validates authored content before it can initialize a company.
 * It is deliberately independent of the engine and tolerates malformed runtime
 * input: errors are ordinary readable strings, never partial economic changes.
 */
export function validateContent(content: GameContent): string[] {
  const errors: string[] = [];
  const fail = (path: string, message: string) => errors.push(`${path}: ${message}`);
  const object = (value: unknown, path: string): RecordValue => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      fail(path, 'must be an object');
      return {};
    }
    return value as RecordValue;
  };
  const array = (value: unknown, path: string): unknown[] => {
    if (!Array.isArray(value)) {
      fail(path, 'must be an array');
      return [];
    }
    return value;
  };
  const text = (value: unknown, path: string, maximum = 2_000): value is string => {
    if (typeof value !== 'string' || value.trim().length === 0 || value.length > maximum) {
      fail(path, `must be nonempty text of at most ${maximum} characters`);
      return false;
    }
    return true;
  };
  const id = (value: unknown, path: string): value is string => {
    if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(value)) {
      fail(path, 'must be a stable identifier with letters, digits, underscores, or hyphens');
      return false;
    }
    return true;
  };
  const integer = (value: unknown, path: string, minimum = 0): value is number => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) {
      fail(path, `must be a safe integer of at least ${minimum}`);
      return false;
    }
    return true;
  };
  const coefficient = (value: unknown, path: string): value is number => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0
      || !Number.isSafeInteger(value * RESOURCE_SCALE)) {
      fail(path, 'must be a positive finite coefficient representable in fixed-point units');
      return false;
    }
    return true;
  };
  const score = (value: unknown, path: string): value is number => {
    if (!integer(value, path)) return false;
    if (value > 10_000) {
      fail(path, 'must be in the basis-point range 0–10000');
      return false;
    }
    return true;
  };
  const scores = (value: unknown, path: string) => {
    const entries = object(value, path);
    for (const domain of ['conversation', 'documents', 'coding', 'tools']) {
      score(entries[domain], `${path}.${domain}`);
    }
    return entries;
  };
  const enumValue = (value: unknown, choices: readonly string[], path: string) => {
    if (typeof value !== 'string' || !choices.includes(value)) {
      fail(path, `must be one of ${choices.join(', ')}`);
    }
  };
  const includesAll = (actual: readonly string[], required: readonly string[], path: string) => {
    const actualSet = new Set(actual);
    for (const requiredId of required) {
      if (!actualSet.has(requiredId)) fail(path, `missing ${requiredId}`);
    }
  };
  const registeredIds = new Map<string, string>();
  const register = (value: unknown, path: string): value is string => {
    if (!id(value, path)) return false;
    const existingPath = registeredIds.get(value);
    if (existingPath) fail(path, `duplicate identifier ${value}, already used at ${existingPath}`);
    else registeredIds.set(value, path);
    return true;
  };

  const root = object(content, 'content');
  for (const key of ['version', 'buildVersion']) {
    if (text(root[key], key, 80) && !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(root[key] as string)) {
      fail(key, 'must be a semantic version');
    }
  }
  text(root.title, 'title', 80);

  const opening = object(root.opening, 'opening');
  register(opening.companyId, 'opening.companyId');
  text(opening.companyName, 'opening.companyName', 60);
  text(opening.seed, 'opening.seed', 128);
  for (const key of ['cashCents', 'cloudCU', 'memoryMU', 'rentCentsPerCUWeek', 'overheadCentsPerWeek']) {
    integer(opening[key], `opening.${key}`, 1);
  }
  integer(opening.waitlist, 'opening.waitlist');
  const allocation = object(opening.allocation, 'opening.allocation');
  let remaining = typeof opening.cloudCU === 'number' && Number.isSafeInteger(opening.cloudCU)
    ? opening.cloudCU : 0;
  for (const category of ['serving', 'development', 'research']) {
    if (integer(allocation[category], `opening.allocation.${category}`)) {
      remaining -= allocation[category] as number;
      if (remaining < 0) {
        fail('opening.allocation', 'total allocation exceeds rented cloud capacity');
        break;
      }
    }
  }

  const clock = object(root.clock, 'clock');
  integer(clock.secondsPerWeek, 'clock.secondsPerWeek', 1);
  const speeds = array(clock.speeds, 'clock.speeds');
  if (speeds.length < 1 || speeds.length > MAX_CLOCK_SPEEDS || speeds.some((speed, index) => typeof speed !== 'number' || !Number.isSafeInteger(speed)
    || speed < 1 || speed > MAX_CLOCK_SPEED || (index > 0 && speed <= (speeds[index - 1] as number)))) {
    fail('clock.speeds', `must be 1 to ${MAX_CLOCK_SPEEDS} ascending whole-number speeds from 1 to ${MAX_CLOCK_SPEED}`);
  }

  const model = object(root.seedModel, 'seedModel');
  register(model.id, 'seedModel.id');
  text(model.name, 'seedModel.name', 80);
  id(model.companyId, 'seedModel.companyId');
  if (model.companyId !== opening.companyId) fail('seedModel.companyId', 'must reference the opening company');
  enumValue(model.family, MODEL_FAMILIES, 'seedModel.family');
  enumValue(model.architecture, MODEL_ARCHITECTURES, 'seedModel.architecture');
  enumValue(model.status, MODEL_STATUSES, 'seedModel.status');
  const capabilities = scores(model.capabilityBps, 'seedModel.capabilityBps');
  score(model.reliabilityBps, 'seedModel.reliabilityBps');
  if (integer(model.residentMU, 'seedModel.residentMU', 1)
    && typeof opening.memoryMU === 'number' && model.residentMU > opening.memoryMU) {
    fail('seedModel.residentMU', 'cannot exceed opening fleet memory');
  }
  text(model.source, 'seedModel.source');

  const data = object(root.starterData, 'starterData');
  register(data.id, 'starterData.id');
  text(data.name, 'starterData.name', 80);
  const rawValid = integer(data.rawUnits, 'starterData.rawUnits', 1);
  const readyValid = integer(data.readyUnits, 'starterData.readyUnits');
  if (rawValid && readyValid && (data.readyUnits as number) > (data.rawUnits as number)) {
    fail('starterData.readyUnits', 'cannot exceed raw data units');
  }
  score(data.qualityBps, 'starterData.qualityBps');
  scores(data.coverageBps, 'starterData.coverageBps');
  const rights = object(data.rights, 'starterData.rights');
  for (const right of ['hosted', 'weights', 'feedback']) {
    if (typeof rights[right] !== 'boolean') fail(`starterData.rights.${right}`, 'must be a boolean');
  }
  if (data.prepared !== false || data.readyUnits !== 0) {
    fail('starterData', 'Wave 0 starter data must be unprepared with zero ready units');
  }

  const preparation = object(root.preparation, 'preparation');
  integer(preparation.feeCents, 'preparation.feeCents', 1);
  coefficient(preparation.staffWeeks, 'preparation.staffWeeks');
  const training = object(root.firstTraining, 'firstTraining');
  register(training.id, 'firstTraining.id');
  text(training.name, 'firstTraining.name', 80);
  integer(training.workCUw, 'firstTraining.workCUw', 1);
  integer(training.relevantUnits, 'firstTraining.relevantUnits', 1);
  score(training.conversationTargetBps, 'firstTraining.conversationTargetBps');
  score(training.reliabilityAnchorBps, 'firstTraining.reliabilityAnchorBps');
  score(training.reliabilityTargetBps, 'firstTraining.reliabilityTargetBps');
  if (typeof training.conversationTargetBps === 'number' && typeof capabilities.conversation === 'number'
    && training.conversationTargetBps < capabilities.conversation) {
    fail('firstTraining.conversationTargetBps', 'must not be below the starting conversation score');
  }
  if (training.reliabilityAnchorBps !== model.reliabilityBps) {
    fail('firstTraining.reliabilityAnchorBps', 'must match the starting checkpoint reliability');
  }
  if (typeof training.reliabilityTargetBps === 'number' && typeof training.reliabilityAnchorBps === 'number'
    && training.reliabilityTargetBps < training.reliabilityAnchorBps) {
    fail('firstTraining.reliabilityTargetBps', 'must not be below the reliability anchor');
  }
  if (typeof training.relevantUnits === 'number' && typeof data.rawUnits === 'number'
    && training.relevantUnits > data.rawUnits) {
    fail('firstTraining.relevantUnits', 'cannot exceed available starter raw units');
  }
  const evaluation = object(root.evaluation, 'evaluation');
  integer(evaluation.workCUw, 'evaluation.workCUw', 1);
  coefficient(evaluation.researchStaffWeeks, 'evaluation.researchStaffWeeks');
  integer(evaluation.cases, 'evaluation.cases', 1);

  const sale = object(root.firstSale, 'firstSale');
  for (const key of ['minConversationBps', 'minReliabilityBps', 'shoppingBps', 'conversionBps', 'churnBps', 'servingHeadroomBps']) score(sale[key], `firstSale.${key}`);
  for (const key of ['defaultPriceCents', 'defaultAllowance', 'population', 'weeklyReach', 'reachPerCommercialFte', 'trialWork', 'exchangeWork', 'sessionMemory', 'deploymentStaff', 'trainingMemory', 'trainingWorkPerMl', 'minPriceCents', 'maxPriceCents', 'minAllowance', 'maxAllowance', 'maxCloudCU']) integer(sale[key], `firstSale.${key}`, 1);
  scores(sale.trainingTargetsBps, 'firstSale.trainingTargetsBps');
  for (const [minimum, value, maximum] of [['minPriceCents', 'defaultPriceCents', 'maxPriceCents'], ['minAllowance', 'defaultAllowance', 'maxAllowance']]) {
    if (typeof sale[minimum] === 'number' && typeof sale[value] === 'number' && typeof sale[maximum] === 'number'
      && ((sale[minimum] as number) > (sale[value] as number) || (sale[value] as number) > (sale[maximum] as number))) fail(`firstSale.${value}`, 'must fit within the declared limits');
  }

  const staff = array(root.staff, 'staff').map((value, index) => object(value, `staff[${index}]`));
  const staffIds: string[] = [];
  for (const [index, role] of staff.entries()) {
    const path = `staff[${index}]`;
    if (register(role.id, `${path}.id`)) staffIds.push(role.id);
    text(role.name, `${path}.name`, 80);
    const salaryValid = integer(role.weeklyCents, `${path}.weeklyCents`, 1);
    const recruitmentValid = integer(role.recruitmentCents, `${path}.recruitmentCents`, 1);
    integer(role.onboardingWeeks, `${path}.onboardingWeeks`, 1);
    if (salaryValid && recruitmentValid && (role.recruitmentCents as number) < (role.weeklyCents as number)) {
      fail(`${path}.recruitmentCents`, 'must be at least one week of salary');
    }
    // Any role may be research-gated; the gate must name a known program (checked below).
    if (role.availableOnResearchEntry !== undefined) id(role.availableOnResearchEntry, `${path}.availableOnResearchEntry`);
  }
  includesAll(staffIds, REQUIRED_ROLES, 'staff');

  const hardware = array(root.hardware, 'hardware').map((value, index) => object(value, `hardware[${index}]`));
  const hardwareIds: string[] = [];
  for (const [index, item] of hardware.entries()) {
    const path = `hardware[${index}]`;
    if (register(item.id, `${path}.id`)) hardwareIds.push(item.id);
    text(item.name, `${path}.name`, 80);
    for (const key of ['purchaseCentsPerCU', 'cloudCentsPerCUWeek', 'variableCentsPerCUw', 'memoryMUPerCU']) {
      integer(item[key], `${path}.${key}`, 1);
    }
    for (const key of ['trainingMultiplier', 'servingMultiplier', 'powerPerCU']) coefficient(item[key], `${path}.${key}`);
  }
  includesAll(hardwareIds, REQUIRED_HARDWARE_IDS, 'hardware');
  const generalHardware = hardware.find(item => item.id === 'general');
  if (generalHardware) {
    if (opening.rentCentsPerCUWeek !== generalHardware.cloudCentsPerCUWeek) {
      fail('opening.rentCentsPerCUWeek', 'must match general-purpose cloud hardware pricing');
    }
    if ([opening.cloudCU, opening.memoryMU, generalHardware.memoryMUPerCU]
      .every(value => typeof value === 'number' && Number.isSafeInteger(value) && value > 0)) {
      const suppliedMemory = BigInt(opening.cloudCU as number) * BigInt(generalHardware.memoryMUPerCU as number);
      if (suppliedMemory !== BigInt(opening.memoryMU as number) * BigInt(RESOURCE_SCALE)) {
        fail('opening.memoryMU', 'must match the rented general-purpose fleet memory');
      }
    }
  }

  const infrastructure = object(root.infrastructure, 'infrastructure');
  const boundedInfrastructureInteger = (value: unknown, path: string, maximum: number): value is number => {
    if (!integer(value, path, 1)) return false;
    if (value > maximum) { fail(path, `exceeds the supported maximum of ${maximum}`); return false; }
    return true;
  };
  const rackValid = boundedInfrastructureInteger(infrastructure.rackCU, 'infrastructure.rackCU', 8 * RESOURCE_SCALE);
  boundedInfrastructureInteger(infrastructure.deliveryWeeks, 'infrastructure.deliveryWeeks', 104);
  boundedInfrastructureInteger(infrastructure.installationStaffWeeks, 'infrastructure.installationStaffWeeks', 16 * RESOURCE_SCALE);
  const rackLimitValid = boundedInfrastructureInteger(infrastructure.maxRacksPerCompany, 'infrastructure.maxRacksPerCompany', INDUSTRY_SITE_LIMITS.maxRacksPerCompany);
  boundedInfrastructureInteger(infrastructure.maxFacilitiesPerCompany, 'infrastructure.maxFacilitiesPerCompany', INDUSTRY_SITE_LIMITS.maxFacilitiesPerCompany);
  for (const key of ['colocationCentsPerRackWeek', 'ownedMaintenanceCentsPerCUWeek', 'siteFixedCentsPerWeek']) {
    boundedInfrastructureInteger(infrastructure[key], `infrastructure.${key}`, 100_000_000);
  }
  for (const key of ['colocationStaffPerRack', 'siteBaseStaff', 'siteStaffPer16CU']) {
    boundedInfrastructureInteger(infrastructure[key], `infrastructure.${key}`, 4 * RESOURCE_SCALE);
  }
  const slotsValid = boundedInfrastructureInteger(infrastructure.siteSlotsCU, 'infrastructure.siteSlotsCU', 64 * RESOURCE_SCALE);
  if (slotsValid && rackValid && (infrastructure.siteSlotsCU as number) % (infrastructure.rackCU as number) !== 0) {
    fail('infrastructure.siteSlotsCU', 'must hold a whole number of racks');
  }
  for (const key of ['sitePowerUnits', 'siteCoolingUnits']) boundedInfrastructureInteger(infrastructure[key], `infrastructure.${key}`, 256 * RESOURCE_SCALE);
  const fabricValid = boundedInfrastructureInteger(infrastructure.crossRackTrainingBps, 'infrastructure.crossRackTrainingBps', 10_000);
  // A standard facility is built in one or more sequential stages, each with its own id.
  const stages = array(infrastructure.stages, 'infrastructure.stages');
  if (stages.length < 1 || stages.length > MAX_FACILITY_STAGES) fail('infrastructure.stages', `must contain 1 to ${MAX_FACILITY_STAGES} sequential standard-facility stages`);
  const stageIds = new Set<string>();
  for (const [index, value] of stages.entries()) {
    const path = `infrastructure.stages[${index}]`, stage = object(value, path);
    if (id(stage.id, `${path}.id`)) {
      if (stageIds.has(stage.id)) fail(`${path}.id`, `duplicate stage ${stage.id}`);
      stageIds.add(stage.id);
    }
    text(stage.name, `${path}.name`, 80);
    boundedInfrastructureInteger(stage.costCents, `${path}.costCents`, 100_000_000);
    boundedInfrastructureInteger(stage.elapsedWeeks, `${path}.elapsedWeeks`, 104);
    boundedInfrastructureInteger(stage.staffWeeks, `${path}.staffWeeks`, 16 * RESOURCE_SCALE);
  }
  // Runtime hardware throughput is represented in basis points; reject content
  // that would silently round to zero or overflow an owned rack/fleet quote.
  for (const [index, item] of hardware.entries()) {
    for (const key of ['trainingMultiplier', 'servingMultiplier']) {
      const value = item[key];
      if (typeof value === 'number' && Number.isFinite(value) && value > 0
        && (!Number.isSafeInteger(value * 10_000) || value > 100)) fail(`hardware[${index}].${key}`, 'must fit positive basis-point precision and be at most 100');
    }
    if (fabricValid && typeof item.trainingMultiplier === 'number' && Number.isFinite(item.trainingMultiplier)
      && item.trainingMultiplier > 0 && item.trainingMultiplier * (infrastructure.crossRackTrainingBps as number) < 1) {
      fail(`hardware[${index}].trainingMultiplier`, 'combined hardware and cross-rack throughput must remain at least one basis point');
    }
    if (rackValid && typeof item.purchaseCentsPerCU === 'number' && Number.isSafeInteger(item.purchaseCentsPerCU) && item.purchaseCentsPerCU > 0
      && BigInt(infrastructure.rackCU as number) * BigInt(item.purchaseCentsPerCU) / BigInt(RESOURCE_SCALE) > BigInt(Number.MAX_SAFE_INTEGER)) {
      fail(`hardware[${index}].purchaseCentsPerCU`, 'a rack purchase exceeds safe money precision');
    }
    if (rackValid && rackLimitValid && typeof item.memoryMUPerCU === 'number' && Number.isSafeInteger(item.memoryMUPerCU) && item.memoryMUPerCU > 0
      && BigInt(infrastructure.rackCU as number) * BigInt(infrastructure.maxRacksPerCompany as number) * BigInt(item.memoryMUPerCU) / BigInt(RESOURCE_SCALE) > BigInt(Number.MAX_SAFE_INTEGER)) {
      fail(`hardware[${index}].memoryMUPerCU`, 'the maximum owned fleet exceeds safe memory precision');
    }
  }

  const research = array(root.research, 'research').map((value, index) => object(value, `research[${index}]`));
  const researchIds: string[] = [];
  const researchMap = new Map<string, RecordValue>();
  const prerequisites = new Map<string, string[]>();
  const roots: string[] = [];
  const children: string[] = [];
  for (const [index, item] of research.entries()) {
    const path = `research[${index}]`;
    const validId = register(item.id, `${path}.id`);
    if (validId) {
      researchIds.push(item.id as string);
      researchMap.set(item.id as string, item);
      (item.parentId === undefined ? roots : children).push(item.id as string);
    }
    text(item.name, `${path}.name`, 80);
    text(item.description, `${path}.description`);
    integer(item.feeCents, `${path}.feeCents`, 1);
    integer(item.workCUw, `${path}.workCUw`, 1);
    coefficient(item.staffWeeks, `${path}.staffWeeks`);
    enumValue(item.role, staffIds, `${path}.role`);
    if (typeof item.implemented !== 'boolean') fail(`${path}.implemented`, 'must be a boolean');
    const requires = array(item.requires, `${path}.requires`);
    const validRequires: string[] = [];
    for (const [requireIndex, requirement] of requires.entries()) {
      if (id(requirement, `${path}.requires[${requireIndex}]`)) validRequires.push(requirement);
    }
    if (new Set(validRequires).size !== validRequires.length) fail(`${path}.requires`, 'cannot repeat a prerequisite');
    if (validId) prerequisites.set(item.id as string, validRequires);
    if (item.parentId !== undefined) id(item.parentId, `${path}.parentId`);
  }
  // The programs the engine names must be present in their place; any others may be added.
  includesAll(roots, REQUIRED_ROOTS, 'research.core');
  includesAll(children, Object.keys(REQUIRED_PARENTS), 'research.prioritized');
  for (const [researchId, item] of researchMap) {
    const requires = prerequisites.get(researchId) ?? [];
    for (const prerequisite of requires) {
      if (!researchMap.has(prerequisite)) fail(`research.${researchId}.requires`, `unknown prerequisite ${prerequisite}`);
      if (prerequisite === researchId) fail(`research.${researchId}.requires`, 'cannot depend on itself');
    }
    if (item.parentId !== undefined) {
      const parent = item.parentId;
      // An applied branch hangs off a top-level program and requires it.
      if (typeof parent !== 'string' || !researchMap.has(parent) || researchMap.get(parent)!.parentId !== undefined) {
        fail(`research.${researchId}.parentId`, 'must reference an existing core research program');
      } else if (!requires.includes(parent)) {
        fail(`research.${researchId}.requires`, 'must include its parent program');
      }
      if (Object.hasOwn(REQUIRED_PARENTS, researchId) && REQUIRED_PARENTS[researchId] !== parent) {
        fail(`research.${researchId}.parentId`, 'does not match the prioritized applied-research catalog');
      }
    }
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (researchId: string, trail: string[]): void => {
    if (visiting.has(researchId)) {
      fail('research', `dependency cycle: ${[...trail, researchId].join(' -> ')}`);
      return;
    }
    if (visited.has(researchId)) return;
    visiting.add(researchId);
    for (const prerequisite of prerequisites.get(researchId) ?? []) {
      if (researchMap.has(prerequisite)) visit(prerequisite, [...trail, researchId]);
    }
    visiting.delete(researchId);
    visited.add(researchId);
  };
  for (const researchId of researchIds) visit(researchId, []);
  errors.push(...validateResearchEraContent(researchMap, prerequisites));
  const registeredResearchIds = new Set(researchMap.keys());
  errors.push(...validateIndustryContent(registeredResearchIds, infrastructure.rackCU), ...validateSupplyContent(registeredResearchIds));

  // Hiring on research ENTRY breaks the intentional R16/hardware dependency:
  // entering an eligible program exposes its role before that program finishes.
  const availableRoles = new Set(staff.filter(role => role.availableOnResearchEntry === undefined)
    .map(role => role.id).filter((role): role is string => typeof role === 'string'));
  for (const role of staff) {
    if (typeof role.availableOnResearchEntry === 'string' && !researchMap.has(role.availableOnResearchEntry)) {
      fail(`staff.${String(role.id)}.availableOnResearchEntry`, 'must reference a known research program');
    }
  }
  const reachable = new Set<string>();
  let madeProgress = true;
  while (madeProgress) {
    madeProgress = false;
    for (const [researchId, item] of researchMap) {
      if (reachable.has(researchId) || !(prerequisites.get(researchId) ?? []).every(required => reachable.has(required))) continue;
      for (const role of staff) {
        if (role.availableOnResearchEntry === researchId && typeof role.id === 'string') {
          availableRoles.add(role.id);
        }
      }
      if (typeof item.role === 'string' && availableRoles.has(item.role)) {
        reachable.add(researchId);
        madeProgress = true;
      }
    }
  }
  const unreachable = researchIds.filter(researchId => !reachable.has(researchId));
  if (unreachable.length) fail('research', `unreachable prerequisites or role unlocks: ${unreachable.join(', ')}`);

  const suiteIds = EVALUATION_SUITES.map(suite => suite.id);
  for (const dimension of SLOT_DIMENSIONS) {
    const rule = DIMENSION_RULES[dimension], path = `slotDimensions.${dimension}`;
    text(rule.label, `${path}.label`, 80);
    score(rule.unprovenCapBps, `${path}.unprovenCapBps`);
    if (rule.evidenceSuite !== null) enumValue(rule.evidenceSuite, ['capability', ...suiteIds], `${path}.evidenceSuite`);
  }
  includesAll(Object.keys(SLOT_DEFINITIONS), SLOT_IDS, 'slots');
  for (const [key, slot] of Object.entries(SLOT_DEFINITIONS)) {
    const path = `slots.${key}`;
    enumValue(slot.id, SLOT_IDS, `${path}.id`);
    if (slot.id !== key) fail(`${path}.id`, 'must match its catalog key');
    text(slot.name, `${path}.name`, 80);
    text(slot.description, `${path}.description`);
    enumValue(slot.scope, ['company', 'fab', 'site', 'region-commodity'], `${path}.scope`);
    if (typeof slot.operating !== 'boolean') fail(`${path}.operating`, 'must be a boolean');
    enumValue(slot.unit, ['research-staff', 'data-staff', 'accounts', 'exchanges', 'effect', 'civic', 'mitigation', 'standing', 'intel'], `${path}.unit`);
    enumValue(slot.baselineRole, staffIds, `${path}.baselineRole`);
    enumValue(slot.oversightRole, staffIds, `${path}.oversightRole`);
    const weights = Object.entries(slot.weights);
    for (const [dimension, weight] of weights) {
      enumValue(dimension, SLOT_DIMENSIONS, `${path}.weights.${dimension}`);
      integer(weight, `${path}.weights.${dimension}`, 1);
    }
    if (weights.reduce((total, [, weight]) => total + weight, 0) !== 100) fail(`${path}.weights`, 'must total 100');
    for (const researchId of slot.requires.research) {
      if (!researchMap.has(researchId)) fail(`${path}.requires.research`, `unknown research ${researchId}`);
    }
    if (slot.requires.installStep !== null) {
      enumValue(slot.requires.installStep, Object.keys(SYSTEM_RULES), `${path}.requires.installStep`);
    }
    for (const [index, gate] of slot.requires.evidence.entries()) {
      const gatePath = `${path}.requires.evidence[${index}]`;
      enumValue(gate.kind, ['suite', 'sandbox', 'certification'], `${gatePath}.kind`);
      if (gate.kind === 'suite') enumValue(gate.suiteId, suiteIds, `${gatePath}.suiteId`);
      if (gate.kind === 'sandbox') id(gate.environmentId, `${gatePath}.environmentId`);
      if (gate.kind === 'certification') integer(gate.minimumLevel, `${gatePath}.minimumLevel`, 1);
    }
    score(slot.safetySensitivityBps, `${path}.safetySensitivityBps`);
    // Staff slots may let AI work exceed the human effort it extends (AI_STAFF_RULES); other slots cap at their whole demand.
    if (integer(slot.demandCapBps, `${path}.demandCapBps`, 1) && slot.demandCapBps > (slot.unit === 'research-staff' || slot.unit === 'data-staff' ? 100_000 : 10_000)) {
      fail(`${path}.demandCapBps`, 'is above the allowed share of demand');
    }
    if (integer(slot.parityUnitsPerCUw, `${path}.parityUnitsPerCUw`, 1) && !isGovernanceSlot(slot.id)
      && slot.parityUnitsPerCUw * OUTPUT_CURVE[0][1] < 10000) {
      fail(`${path}.parityUnitsPerCUw`, 'the lowest fit must produce at least one unit per CU-week');
    }
    integer(slot.priority, `${path}.priority`);
    const { minCU, defaultCU, maxCU, stepCU } = slot.scale;
    for (const [scaleKey, value] of Object.entries(slot.scale)) integer(value, `${path}.scale.${scaleKey}`, 1);
    if (!(minCU <= defaultCU && defaultCU <= maxCU) || (defaultCU - minCU) % stepCU || (maxCU - minCU) % stepCU) {
      fail(`${path}.scale`, 'default and maximum must follow the step size starting at the minimum');
    }
    enumValue(slot.riskOutcome, ['fault', 'incident'], `${path}.riskOutcome`);
    integer(slot.faultsPerCUwAtFullRiskMicro, `${path}.faultsPerCUwAtFullRiskMicro`, slot.riskOutcome === 'fault' ? 1 : 0);
    enumValue(slot.logs.domain, ['conversation', 'documents', 'coding', 'tools'], `${path}.logs.domain`);
    integer(slot.logs.unitsPerCUw, `${path}.logs.unitsPerCUw`, 1);
    if (new Set(slot.automates).size !== slot.automates.length) fail(`${path}.automates`, 'cannot repeat an automation');
    for (const automation of slot.automates) {
      if (AUTOMATIONS[automation]?.slotId !== slot.id) fail(`${path}.automates`, `invalid automation ${automation} for this slot`);
    }
  }
  includesAll(Object.keys(AUTOMATIONS), AUTOMATION_IDS, 'slotAutomations');
  for (const [key, automation] of Object.entries(AUTOMATIONS)) {
    const path = `slotAutomations.${key}`;
    if (automation.id !== key || !SLOT_DEFINITIONS[automation.slotId]?.automates.includes(automation.id)) {
      fail(path, 'must have a matching catalog key and a slot that lists this automation');
    }
    score(automation.minPlanningBps, `${path}.minPlanningBps`);
    if (typeof automation.allowedInCrisis !== 'boolean') fail(`${path}.allowedInCrisis`, 'must be a boolean');
  }
  if (OUTPUT_CURVE[0]?.[0] !== 0 || OUTPUT_CURVE.at(-1)?.[0] !== 10000) {
    fail('slotOutputCurve', 'must cover fit from 0 to 10000');
  }
  for (const [index, [fit, output]] of OUTPUT_CURVE.entries()) {
    score(fit, `slotOutputCurve[${index}].fit`);
    integer(output, `slotOutputCurve[${index}].output`, 1);
    const previous = OUTPUT_CURVE[index - 1];
    if (previous && (fit <= previous[0] || output < previous[1])) fail(`slotOutputCurve[${index}]`, 'fit must increase and output cannot fall');
  }

  includesAll(Object.keys(INCIDENT_TYPES), INCIDENT_TYPE_IDS, 'incidentTypes');
  for (const [key, definition] of Object.entries(INCIDENT_TYPES)) {
    const path = `incidentTypes.${key}`;
    if (definition.id !== key) fail(path, 'must have a matching catalog key');
    text(definition.name, `${path}.name`);
    score(definition.thresholdBps, `${path}.thresholdBps`);
    integer(definition.numerator, `${path}.numerator`);
    integer(definition.denominator, `${path}.denominator`, 1);
    score(definition.trustLossBps, `${path}.trustLossBps`);
    integer(definition.responseCostCents, `${path}.responseCostCents`, key === 'integrity' ? 0 : 1);
    integer(definition.caseUnits, `${path}.caseUnits`, 1);
  }

  // The roadmap lists consecutive waves from 0; the last is current and the others complete.
  const roadmap = array(root.roadmap, 'roadmap');
  const waves = new Set<number>(), latest = roadmap.length - 1;
  for (const [index, value] of roadmap.entries()) {
    const item = object(value, `roadmap[${index}]`);
    const path = `roadmap[${index}]`;
    if (integer(item.wave, `${path}.wave`)) {
      if (waves.has(item.wave)) fail(`${path}.wave`, 'duplicate roadmap wave');
      waves.add(item.wave);
      if (item.wave > latest) fail(`${path}.wave`, `The roadmap contains waves 0 through ${latest}`);
    }
    text(item.title, `${path}.title`, 80);
    text(item.description, `${path}.description`);
    enumValue(item.status, item.wave === latest ? ['current'] : ['complete'], `${path}.status`);
  }
  if (roadmap.length < 1 || waves.size !== roadmap.length) {
    fail('roadmap', `must include each wave from 0 through ${Math.max(0, latest)} exactly once`);
  }
  return errors;
}
