'use client';

import { Children, createContext, isValidElement, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { MODEL_CUSTOMIZATION_OPTIONS } from '../content/model-customization';
import { CHARTER_RULES } from '../content/training-studio-character';
import { TRAINING_WORKSPACES } from '../content/model-designs';

/* The Develop page: a form in six tabs beside a forecast in three. One tab row on
 * each side and no views nested inside a tab, so every setting is one click away and
 * no tab needs a long scroll. Nothing here owns a draft or a command; these are
 * presentation pieces shared by the custom design and the standard recipes. */

export type DevelopSection = 'plan' | 'learning' | 'architecture' | 'system' | 'mix' | 'budget';
export const DEVELOP_SECTIONS: readonly { id: DevelopSection; label: string }[] = [
  { id: 'plan', label: 'Plan' }, { id: 'learning', label: 'Learning' }, { id: 'architecture', label: 'Architecture' },
  { id: 'system', label: 'AI system' }, { id: 'mix', label: 'Data mix' }, { id: 'budget', label: 'Budget' },
];
/** The id of a section's panel inside one form (several forms can share a page in tests). */
export const developSectionId = (formId: string, section: DevelopSection) => `${formId}-section-${section}`;
const developTabId = (formId: string, section: DevelopSection) => `${formId}-tab-${section}`;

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

/** A request to open one section; `requestId` changes on every request. */
export interface DevelopFocus { section: DevelopSection; requestId: number }

/** The open section of one form. A new focus request opens its section and moves keyboard focus to its tab. */
export function useDevelopSection(formId: string, focus: DevelopFocus | null | undefined): [DevelopSection, (section: DevelopSection) => void] {
  const [section, setSection] = useState<DevelopSection>(focus?.section ?? 'plan');
  const handled = useRef<number | null>(focus?.requestId ?? null);
  useEffect(() => {
    if (!focus || handled.current === focus.requestId) return;
    handled.current = focus.requestId;
    setSection(focus.section);
    if (typeof document !== 'undefined') document.getElementById(developTabId(formId, focus.section))?.focus({ preventScroll: true });
  }, [formId, focus]);
  return [section, setSection];
}

/** A row of tabs with automatic keyboard activation: arrows, Home and End move and select. */
export function DevelopTabs<T extends string>({ label, tabs, value, onChange, tabId, panelId, className = '', children }: {
  label: string; tabs: readonly { id: T; label: ReactNode; note?: string }[]; value: T; onChange: (value: T) => void;
  tabId: (id: T) => string; panelId: (id: T) => string; className?: string; children?: ReactNode;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length
      : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
    if (next === null) return;
    event.preventDefault(); onChange(tabs[next].id);
    document.getElementById(tabId(tabs[next].id))?.focus();
  };
  // On a narrow screen the row scrolls sideways: keep the open tab in sight when a link or task opens it.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listRef.current, tab = list?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!list || !tab || list.scrollWidth <= list.clientWidth) return;
    const row = list.getBoundingClientRect(), open = tab.getBoundingClientRect();
    if (open.left < row.left) list.scrollLeft -= row.left - open.left + 8;
    else if (open.right > row.right) list.scrollLeft += open.right - row.right + 8;
  }, [value]);
  return <div className={'develop-tabs ' + className}>
    <div className="develop-tablist" role="tablist" aria-label={label} ref={listRef}>
      {tabs.map((tab, index) => <button key={tab.id} type="button" role="tab" id={tabId(tab.id)} aria-selected={tab.id === value} aria-controls={panelId(tab.id)}
        tabIndex={tab.id === value ? 0 : -1} title={tab.note} onClick={() => onChange(tab.id)} onKeyDown={event => onKeyDown(event, index)}>{tab.label}</button>)}
    </div>
    {children}
  </div>;
}

/** The six tabs of the form. Every section stays mounted; these choose which one shows. */
export function DevelopSectionTabs({ formId, value, onChange, notes, children }: {
  formId: string; value: DevelopSection; onChange: (section: DevelopSection) => void; notes?: Partial<Record<DevelopSection, string>>; children?: ReactNode;
}) {
  return <DevelopTabs label="Model settings" className="develop-section-tabs" value={value} onChange={onChange}
    tabs={DEVELOP_SECTIONS.map(section => ({ ...section, note: notes?.[section.id] }))}
    tabId={section => developTabId(formId, section)} panelId={section => developSectionId(formId, section)}>{children}</DevelopTabs>;
}

/** One tab of the form. It stays mounted while another tab shows, so no draft, undo step or open row is lost. */
export function DevelopFormSection({ formId, section, active, note, children }: { formId: string; section: DevelopSection; active: boolean; note?: ReactNode; children: ReactNode }) {
  return <section className="develop-form-section" id={developSectionId(formId, section)} data-section={section} role="tabpanel"
    aria-labelledby={developTabId(formId, section)} hidden={!active}>
    {note && <p className="develop-form-section-note">{note}</p>}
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
    <summary title={typeof hint === 'string' ? hint : undefined}><span>{title}</span>{hint && <small>{hint}</small>}</summary>
    {open && <div className="develop-disclosure-body">{children()}</div>}
  </details>;
}

interface SummaryGroupProps { title: string; line?: ReactNode; children?: ReactNode; tabbed?: boolean }
/** One group of the forecast: a one-line reading and its detail. Inside `SummaryTabs` it is one tab. */
export function SummaryGroup({ title, line, children, tabbed = false }: SummaryGroupProps) {
  const id = useId();
  return <section className="develop-summary-group" aria-labelledby={tabbed ? undefined : id}>
    {!tabbed && <h4 id={id}>{title}</h4>}
    {line && <p className="develop-summary-line">{line}</p>}
    {children}
  </section>;
}

/** The forecast's groups as one row of tabs. Every group stays mounted, so an open row stays open. */
export function SummaryTabs({ label, children }: { label: string; children: ReactNode }) {
  const id = useId(), [active, setActive] = useState(0);
  const groups = Children.toArray(children).filter((child): child is ReactElement<SummaryGroupProps> => isValidElement<SummaryGroupProps>(child) && typeof child.props.title === 'string');
  const current = String(Math.min(active, groups.length - 1));
  const tabId = (index: string) => `${id}-tab-${index}`, panelId = (index: string) => `${id}-panel-${index}`;
  return <div className="develop-summary-tabs">
    <DevelopTabs label={label} className="develop-forecast-tabs" tabs={groups.map((group, index) => ({ id: String(index), label: group.props.title }))}
      value={current} onChange={index => setActive(Number(index))} tabId={tabId} panelId={panelId} />
    {groups.map((group, index) => <div key={index} className="develop-summary-panel" role="tabpanel" id={panelId(String(index))} aria-labelledby={tabId(String(index))} hidden={String(index) !== current}>
      <SummaryGroup {...group.props} tabbed />
    </div>)}
  </div>;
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
