'use client';

import { useEffect, useRef, useState } from 'react';
import type { SlotId } from '../content/slots';
import { SLOT_DEFINITIONS } from '../content/slots';
import { CONTENT } from '../content/catalog';
import { SYSTEM_RULES } from '../content/wave4-research';
import type { SystemRolloutKind } from '../contracts/wave4-research';
import type { GameState, StaffRole } from '../contracts/types';
import { formatMoney } from '../core/index';
import { getStaffingComparison, type StaffingComparisonRow } from '../modules/ai-staff';
import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';
import { ActionControl } from './components';
import { ModelSlotCard } from './model-slot-card';
import { humanizeDesignRequirement } from './model-design-insights';
import type { PanelProps } from './panels';
import { RolloutStatus } from './product-efficiency-controls';
import { screenPanel } from './screen-tabs';
import { afterNavigation } from './scroll-after-navigation';
import { useStudioFleetSelection } from './studio-interaction-context';

/** One line of the comparison: a hire or an AI staff option, in the same units. */
export interface StaffOptionLine {
  role: StaffRole;
  kind: 'human' | 'ai';
  name: string;
  /** Work points (RESOURCE_SCALE) per week. */
  outputPerWeek: number;
  costPerWeekCents: number;
  costPerUnitCents: number;
  /** What limits this option right now, in plain words. */
  limiter: string;
  assigned: boolean;
}

const pct = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';

/** The installed system an AI staff slot needs before a model can work in it, if any. */
export function aiStaffInstall(slotId: SlotId): SystemRolloutKind | null {
  return SLOT_DEFINITIONS[slotId].requires.installStep;
}

const researched = (game: GameState, id: string) => (game.slices.research.completedByCompany[game.playerCompanyId] ?? []).includes(id);
const researchName = (id: string) => CONTENT.research.find(item => item.id === id)?.name ?? 'required';

function rolloutOf(game: GameState, method: SystemRolloutKind) {
  return Object.values(game.slices.research.systemRollouts ?? {}).find(rollout => rollout.companyId === game.playerCompanyId && rollout.method === method);
}

/** Hires and AI staff side by side for every role a model can fill: output per
 * week, cost per week and the one thing limiting each. The AI line is the
 * assigned model, or the cheapest eligible one. */
export function getAiStaffLines(rows: readonly StaffingComparisonRow[]): StaffOptionLine[] {
  return rows.flatMap(row => {
    if (!row.ai) return [];
    const human: StaffOptionLine = { role: row.role, kind: 'human', name: 'Hire a ' + row.human.name.toLowerCase(), outputPerWeek: row.human.outputPerWeek,
      costPerWeekCents: row.human.weeklyCents, costPerUnitCents: row.human.costPerUnitCents, assigned: false,
      limiter: `${formatMoney(row.human.hireCents)} to hire · ${row.human.onboardingWeeks} ${row.human.onboardingWeeks === 1 ? 'week' : 'weeks'} onboarding` };
    const assigned = row.ai.models.find(model => model.modelId === row.ai!.assignedModelId);
    const pick = assigned ?? row.ai.models.find(model => !model.blocker) ?? row.ai.models[0];
    const capLimit = `Adds up to ${pct(row.ai.capOfHumanBps)} of the human effort on each job`;
    const ai: StaffOptionLine = pick
      ? { role: row.role, kind: 'ai', name: row.ai.name + ': ' + pick.name, outputPerWeek: pick.outputPerWeek, costPerWeekCents: pick.computeCentsPerWeek + pick.oversightCentsPerWeek,
        costPerUnitCents: pick.costPerUnitCents, assigned: !!assigned, limiter: row.ai.missing[0] ?? pick.blocker ?? capLimit }
      : { role: row.role, kind: 'ai', name: row.ai.name, outputPerWeek: 0, costPerWeekCents: 0, costPerUnitCents: 0, assigned: false,
        limiter: row.ai.missing[0] ?? 'Evaluate a model with a held-out capability report.' };
    return [human, ai];
  });
}

/** AI staff, a tab of Team: each role a model can fill, compared with hiring, with
 * its setup and the model assignment in place. `active` is whether its tab is open. */
export function AiStaffPanel({ game, canAct, onQueue, active = true }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { active?: boolean }) {
  const rows = getStaffingComparison(game);
  const lines = getAiStaffLines(rows);
  const selection = useStudioFleetSelection();
  const sectionRefs = useRef(new Map<string, HTMLElement>());
  // A link to one role (Team opens this tab for it) scrolls to that role, also when it is followed again.
  const [focus, setFocus] = useState<{ slotId: string; request: number } | null>(null);
  if (selection?.kind === 'slot-application' && selection.intentId !== focus?.request) setFocus({ slotId: selection.slotId, request: selection.intentId });
  useEffect(() => {
    if (!focus) return;
    return afterNavigation(() => {
      const element = sectionRefs.current.get(focus.slotId);
      element?.scrollIntoView({ block: 'start', behavior: 'auto' });
      element?.focus({ preventScroll: true });
    });
  }, [focus]);
  const supervisor = rolloutOf(game, 'run-supervisor');
  const supervisorResearched = researched(game, SYSTEM_RULES['run-supervisor'].research);
  return <section className="team-part ai-staff" {...screenPanel('ai-staff', active)} tabIndex={-1}>
    <h3 className="visually-hidden">AI staff</h3>
    <p className="small-note">A model can do part of some roles. It is paid for in compute and oversight instead of salary, and can only add to the work your people are already doing.</p>
    <div className="ai-staff-table-scroll"><table className="ai-staff-table">
      <caption>Hiring compared with AI staff, per week</caption>
      <thead><tr><th scope="col">Role</th><th scope="col">Option</th><th scope="col">Output / week</th><th scope="col">Cost / week</th><th scope="col">Cost per point</th><th scope="col">Limited by</th></tr></thead>
      <tbody>{lines.map(line => <tr key={line.role + line.kind} data-staff-option={line.kind} data-assigned={line.assigned || undefined}>
        <th scope="row">{WORK_POINT_LABELS[line.role]}</th>
        <td>{line.name}{line.assigned && <span className="studio-tag">Assigned</span>}</td>
        <td>{line.outputPerWeek ? formatWorkPoints(line.outputPerWeek) + ' points' : '—'}</td>
        <td>{line.costPerWeekCents ? formatMoney(line.costPerWeekCents) : '—'}</td>
        <td>{line.costPerUnitCents ? formatMoney(line.costPerUnitCents) : '—'}</td>
        <td>{humanizeDesignRequirement(line.limiter)}</td>
      </tr>)}</tbody>
    </table></div>
    <div className="ai-staff-roles">{rows.filter(row => row.ai).map(row => {
      const ai = row.ai!, install = aiStaffInstall(ai.slotId), rollout = install ? rolloutOf(game, install) : undefined;
      return <section key={ai.slotId} className="ai-staff-role" aria-label={ai.name} tabIndex={-1} data-ai-staff={ai.slotId}
        ref={element => { if (element) sectionRefs.current.set(ai.slotId, element); else sectionRefs.current.delete(ai.slotId); }}>
        <h3>{ai.name}</h3>
        {install && rollout?.status !== 'active' && <div className="ai-staff-setup">
          <p>Step 1: install the {SYSTEM_RULES[install].name.toLowerCase()} system. Step 2: assign an evaluated model.</p>
          {rollout ? <RolloutStatus rollout={rollout} />
            : researched(game, SYSTEM_RULES[install].research) ? <ActionControl game={game} payload={{ kind: 'start_system_rollout', method: install }} label={'Install ' + SYSTEM_RULES[install].name.toLowerCase()} canAct={canAct} onQueue={onQueue} />
              : <p className="small-note">Research the <a href={'#technology/' + encodeURIComponent(SYSTEM_RULES[install].research)}>{researchName(SYSTEM_RULES[install].research)}</a> discovery first.</p>}
        </div>}
        <ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId={ai.slotId} />
      </section>;
    })}
    <section className="ai-staff-role" aria-label="Run supervisor">
      <h3>Run supervisor</h3>
      <p>Manages larger training runs with predictable staffing, using familiar methods and rack groups. Training still needs GPUs to do the work.</p>
      {supervisor?.status === 'active' ? <p role="status">Installed. Eligible training runs use it.</p>
        : supervisor ? <RolloutStatus rollout={supervisor} />
          : supervisorResearched ? <ActionControl game={game} payload={{ kind: 'start_system_rollout', method: 'run-supervisor' }} label="Install run supervisor" canAct={canAct} onQueue={onQueue} />
            : <p className="small-note">Research the <a href="#technology/R3B">Run supervisor</a> discovery to install it.</p>}
    </section></div>
  </section>;
}
