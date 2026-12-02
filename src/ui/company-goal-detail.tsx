'use client';

import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

export interface CompanyGoalCriterion {
  id: string;
  label: string;
  met: boolean;
  current?: string;
  target?: string;
  detail?: string;
  links?: readonly { href: string; label: string }[];
}

/** One decision stays visible beside a bounded page of its exact requirements. */
export function CompanyGoalDetail({ goalId, name, description, status, streak, weeks, criteria, nextRequirement, reward, rules, action, requirementLabel = 'Requirements' }: {
  goalId: string; name: string; description: string; status: string; streak: number; weeks: number;
  criteria: readonly CompanyGoalCriterion[]; nextRequirement?: string; reward?: ReactNode; rules: ReactNode; action?: ReactNode; requirementLabel?: string;
}) {
  const id = useId();
  const [view, setView] = useState<'requirements' | 'rules'>('requirements');
  const [pages, setPages] = useState<Record<string, number>>({});
  const size = criteria.some(criterion => criterion.detail) ? 2 : 3;
  const page = Math.min(pages[goalId] ?? 0, Math.max(0, Math.ceil(criteria.length / size) - 1));
  const met = criteria.filter(criterion => criterion.met).length;
  return <article className="company-goal-detail" data-goal-id={goalId} aria-label={name + ' goal'}>
    <div className="company-goal-summary">
      <div className="project-heading"><h3>{name}</h3><span>{status}</span></div>
      <progress value={streak} max={weeks} aria-label={name + ' consecutive qualifying weeks'} />
      <p className="small-note">{description}</p>
      {nextRequirement && <p className="company-goal-next"><strong>Next requirement</strong><span>{nextRequirement}</span></p>}
      {reward && <div className="company-goal-reward">{reward}</div>}
      {action && <div className="company-goal-action">{action}</div>}
    </div>
    <div className="company-goal-inspection">
      <WorkspaceTabs id={id} label="Selected goal details" items={[{ id: 'requirements', label: requirementLabel + ' · ' + met + '/' + criteria.length }, { id: 'rules', label: 'Progress rules' }]} value={view} onChange={setView} />
      <section id={id + '-panel-requirements'} role="tabpanel" aria-labelledby={id + '-tab-requirements'} tabIndex={0} hidden={view !== 'requirements'}>
        <h4>{requirementLabel}</h4>
        <ul className="campaign-criteria company-goal-criteria">{criteria.slice(page * size, (page + 1) * size).map(criterion => <li key={criterion.id} data-criterion-id={criterion.id}>
          <div className="criterion-heading"><span><span aria-hidden="true">{criterion.met ? '✓' : '·'}</span><span className="visually-hidden">{criterion.met ? 'Met: ' : 'Still needed: '}</span> {criterion.label}</span>{criterion.current !== undefined && <span>{criterion.current} / {criterion.target}</span>}</div>
          {criterion.detail && <p className="small-note">{criterion.detail}</p>}
          {!criterion.met && !!criterion.links?.length && <p className="guide-actions">{criterion.links.map(link => <a key={link.href} href={link.href}>{link.label}</a>)}</p>}
        </li>)}</ul>
        <WorkspacePager label={name + ' requirements'} page={page} count={criteria.length} size={size} onChange={next => setPages(current => ({ ...current, [goalId]: next }))} />
      </section>
      <section id={id + '-panel-rules'} role="tabpanel" aria-labelledby={id + '-tab-rules'} tabIndex={0} hidden={view !== 'rules'}><h4>Progress rules</h4>{rules}</section>
    </div>
  </article>;
}
