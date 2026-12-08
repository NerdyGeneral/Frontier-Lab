'use client';

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { MODEL_CUSTOMIZATION_OPTIONS } from '../content/model-customization';
import { CHARTER_RULES } from '../content/training-studio-character';
import { TRAINING_WORKSPACES } from '../content/model-designs';

/* The Develop page: one scrolling form with five headed sections beside one
 * always-visible forecast. Nothing here owns a draft or a command; these are
 * presentation pieces shared by the custom design and the standard recipes. */

export type DevelopSection = 'learning' | 'architecture' | 'system' | 'mix' | 'budget';
export const DEVELOP_SECTIONS: readonly { id: DevelopSection; label: string }[] = [
  { id: 'learning', label: 'Learning' }, { id: 'architecture', label: 'Architecture' },
  { id: 'system', label: 'AI system' }, { id: 'mix', label: 'Data mix' }, { id: 'budget', label: 'Budget' },
];
/** The id of a section's anchor inside one form (several forms can share a page in tests). */
export const developSectionId = (formId: string, section: DevelopSection) => `${formId}-section-${section}`;

/** Which section a research link should land on: the part of the form its unlock changes. */
export function designResearchSection(researchId: string): DevelopSection {
  if (/^A([1-9]|1[0-2])$/.test(researchId)) return 'system';
  for (const key of ['attention', 'contextWindow', 'precision', 'objective', 'behavior'] as const) {
    if (MODEL_CUSTOMIZATION_OPTIONS[key].some(option => option.requiredResearch === researchId)) return key === 'objective' || key === 'behavior' ? 'learning' : 'architecture';
  }
  if (Object.values(TRAINING_WORKSPACES).some(workspace => workspace.researchId === researchId)) return 'budget';
  if (researchId === 'T1' || researchId === 'T14' || researchId === CHARTER_RULES.researchId) return 'learning';
  if (['T5', 'T6', 'T13', 'T16'].includes(researchId)) return 'architecture';
  return 'learning';
}

/** A request to bring one section into view; `requestId` changes on every request. */
export interface DevelopFocus { section: DevelopSection; requestId: number }

/** Scroll a section into view and move keyboard focus to its heading when a new request arrives. */
export function useSectionFocus(formId: string, focus: DevelopFocus | null | undefined) {
  const handled = useRef<number | null>(null);
  useEffect(() => {
    if (!focus || handled.current === focus.requestId) return;
    handled.current = focus.requestId;
    const element = typeof document === 'undefined' ? null : document.getElementById(developSectionId(formId, focus.section));
    if (!element) return;
    element.scrollIntoView?.({ block: 'start', behavior: 'auto' });
    element.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
  }, [formId, focus]);
}

/** Anchors to the five sections. Everything stays on the page; these only scroll. */
export function DevelopJumpList({ formId, children }: { formId: string; children?: ReactNode }) {
  return <nav className="develop-jump" aria-label="Jump to a section">
    <ul>{DEVELOP_SECTIONS.map(section => <li key={section.id}><a href={'#' + developSectionId(formId, section.id)} onClick={event => {
      const target = document.getElementById(developSectionId(formId, section.id));
      if (!target) return;
      // The page hash stays the panel route; the anchor only scrolls.
      event.preventDefault(); target.scrollIntoView({ block: 'start', behavior: 'smooth' });
      target.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
    }}>{section.label}</a></li>)}</ul>
    {children}
  </nav>;
}

/** One headed section of the form. */
export function DevelopFormSection({ formId, section, note, children }: { formId: string; section: DevelopSection; note?: ReactNode; children: ReactNode }) {
  const label = DEVELOP_SECTIONS.find(item => item.id === section)!.label;
  return <section className="develop-form-section" id={developSectionId(formId, section)} data-section={section} aria-labelledby={developSectionId(formId, section) + '-title'}>
    <header><h3 id={developSectionId(formId, section) + '-title'} tabIndex={-1}>{label}</h3>{note && <span>{note}</span>}</header>
    {children}
  </section>;
}

/** The single Simple/Advanced switch. Advanced reveals extra rows inside each section. */
export function DetailLevelSwitch({ advanced, onChange }: { advanced: boolean; onChange: (advanced: boolean) => void }) {
  return <label className="develop-detail-switch"><input type="checkbox" role="switch" checked={advanced} onChange={event => onChange(event.target.checked)} /><span>Show advanced settings</span></label>;
}

const OpenAllContext = createContext(false);
/** Renders every expandable row inside it open, for a full printout or a check of every explanation. */
export function AllDisclosuresOpen({ children }: { children: ReactNode }) {
  return <OpenAllContext.Provider value>{children}</OpenAllContext.Provider>;
}

/** An expandable row. `children` is a function so costly explanations are worked
 * out only once the player opens them (and again while they stay open). */
export function Disclosure({ title, hint, defaultOpen = false, className = '', children }: {
  title: ReactNode; hint?: ReactNode; defaultOpen?: boolean; className?: string; children: () => ReactNode;
}) {
  const openAll = useContext(OpenAllContext);
  const [toggled, setOpen] = useState(defaultOpen);
  const open = toggled || openAll;
  return <details className={'develop-disclosure ' + className} open={defaultOpen || openAll || undefined} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><span>{title}</span>{hint && <small>{hint}</small>}</summary>
    {open && <div className="develop-disclosure-body">{children()}</div>}
  </details>;
}

/** One group of the forecast: a heading, a one-line reading, and its expandable detail. */
export function SummaryGroup({ title, line, children }: { title: string; line?: ReactNode; children?: ReactNode }) {
  const id = useId();
  return <section className="develop-summary-group" aria-labelledby={id}>
    <h4 id={id}>{title}</h4>
    {line && <p className="develop-summary-line">{line}</p>}
    {children}
  </section>;
}

/** The form beside the forecast. On a wide screen the forecast stays in view; on a
 * narrow one it is a bar pinned to the bottom of the screen that expands in place. */
export function DevelopLayout({ form, summary, bar, summaryLabel = 'Forecast', stale = false }: {
  form: ReactNode; summary: ReactNode; bar: ReactNode; summaryLabel?: string; stale?: boolean;
}) {
  const id = useId(), [open, setOpen] = useState(false), aside = useRef<HTMLElement>(null);
  // The page scrolls inside the workspace, not the window. The forecast stays in view by
  // fitting the visible height of whichever box scrolls it.
  useEffect(() => {
    const element = aside.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    let scroller = element.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    if (!scroller) return;
    const box = scroller;
    const update = () => element.style.setProperty('--develop-scroll-height', box.clientHeight + 'px');
    const observer = new ResizeObserver(update);
    observer.observe(box); update();
    return () => observer.disconnect();
  }, []);
  return <div className="develop-layout">
    <div className="develop-form">{form}</div>
    <aside ref={aside} className="develop-summary" aria-label={summaryLabel} data-open={open || undefined} data-stale={stale || undefined}>
      <button type="button" className="develop-summary-bar" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
        <span className="develop-summary-bar-reading">{bar}</span><span className="develop-summary-bar-action">{open ? 'Hide forecast' : 'Show forecast'}</span>
      </button>
      <div id={id} className="develop-summary-body">{summary}</div>
    </aside>
  </div>;
}
