'use client';

import { useState } from 'react';
import { formatWorkPoints } from '../modules/workforce-points';
import type { AdapterBankGroupView } from '../contracts/wave7-adapters';
import { ADAPTER_BANK_RULES } from '../content/wave7-adapters';
import { SYSTEM_RULES } from '../content/wave4-research';
import { formatUnits } from '../core/math';
import { getAdapterBankView } from '../modules/adapter-bank';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

export interface AdapterBankSelection {
  view: 'setup' | 'models' | 'memory';
  baseId: string | null;
  adapterIds: Record<string, string>;
  pages: Record<string, number>;
  productPages: Record<string, number>;
}
export const initialAdapterBankSelection = (): AdapterBankSelection => ({ view: 'setup', baseId: null, adapterIds: {}, pages: {}, productPages: {} });

export function AdapterRecords({ group, selection, update }: { group: AdapterBankGroupView; selection: AdapterBankSelection; update: (patch: Partial<AdapterBankSelection>) => void }) {
  const modelId = selection.adapterIds[group.baseModelId] ?? group.adapters[0]?.id, model = group.adapters.find(item => item.id === modelId), size = 3;
  const page = Math.min(selection.pages[group.baseModelId] ?? 0, Math.max(0, Math.ceil(group.adapters.length / size) - 1));
  const productPage = model ? Math.min(selection.productPages[model.id] ?? 0, Math.max(0, Math.ceil(model.activeProducts.length / size) - 1)) : 0;
  return <div className="applied-record-layout"><div className="applied-record-browser"><div role="group" aria-label="Choose one adapter" className="applied-record-list">{group.adapters.slice(page * size, (page + 1) * size).map(item => <button type="button" key={item.id} data-adapter-choice={item.id} aria-pressed={item.id === modelId} onClick={() => update({ adapterIds: { ...selection.adapterIds, [group.baseModelId]: item.id } })}><strong>{item.name}</strong><span>{item.evaluated ? 'Evaluated' : 'Evaluation required'}</span></button>)}</div><WorkspacePager label="Adapters" page={page} count={group.adapters.length} size={size} onChange={next => update({ pages: { ...selection.pages, [group.baseModelId]: next } })} /></div>
              <article className="applied-record-detail" data-selected-adapter={model?.id}>{model ? <><h4>{model.name}</h4><Metrics><Metric label="Test results">{model.evaluated ? 'Evaluated' : 'Evaluation required'}</Metric><Metric label="Hosted use">{model.hosted ? 'Allowed' : 'Restricted'}</Metric><Metric label="Weight distribution">{model.weights ? 'Allowed' : 'Restricted'}</Metric></Metrics><h4>Active public products</h4>{model.activeProducts.length ? <><ul>{model.activeProducts.slice(productPage * size, (productPage + 1) * size).map((name, index) => <li key={name + index}>{name}</li>)}</ul><WorkspacePager label="Adapter products" page={productPage} count={model.activeProducts.length} size={size} onChange={next => update({ productPages: { ...selection.productPages, [model.id]: next } })} /></> : <p>None in this bank.</p>}</> : <p role="status">The selected adapter is unavailable. Choose another.</p>}</article>
            </div>;
}

/** The parent may retain navigation when the bank's work area is not mounted. */
export function AdapterBankPanel({ game, canAct, onQueue, selection: controlled, onSelection }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  selection?: AdapterBankSelection; onSelection?: (selection: AdapterBankSelection) => void;
}) {
  const bank = getAdapterBankView(game), rule = SYSTEM_RULES['adapter-bank'];
  const [local, setLocal] = useState(initialAdapterBankSelection);
  const selection = controlled ?? local, update = (patch: Partial<AdapterBankSelection>) => (onSelection ?? setLocal)({ ...selection, ...patch });
  if (!bank.researched && !bank.rollout && !bank.groups.length) return <section id="adapter-bank" className="adapter-workspace"><p>Research Adapter bank (R4B) before installing the system.</p><a className="applied-text-link" href="#research">Open research</a></section>;
  const status = bank.available ? 'Installed' : bank.rollout?.status === 'ready' ? 'Available next week' : bank.rollout ? 'Installing' : 'Ready to install';
  const group = selection.baseId === null ? bank.groups[0] : bank.groups.find(item => item.baseModelId === selection.baseId);
  const options = [{ id: 'setup' as const, label: 'Setup' }, { id: 'models' as const, label: 'Adapters (' + bank.groups.reduce((sum, item) => sum + item.adapters.length, 0) + ')' }, { id: 'memory' as const, label: 'Shared memory' }];
  return <section className="adapter-workspace" id="adapter-bank" aria-label="Adapter bank">
    <div className="applied-workspace-heading"><h3>Adapter bank</h3><span>{status}</span></div>
    <WorkspaceTabs id="adapter-workspace" label="Adapter bank view" items={options} value={selection.view} onChange={view => update({ view })} />
    {options.map(option => <div key={option.id} id={'adapter-workspace-panel-' + option.id} role="tabpanel" aria-labelledby={'adapter-workspace-tab-' + option.id} hidden={selection.view !== option.id}>{selection.view === option.id && (option.id === 'setup' ? <div className="applied-form-layout"><div>
      <p>Train specialist adapters from one unchanged dense model. Public products on one GPU pool can share the base, with {formatUnits(ADAPTER_BANK_RULES.adapterMemoryMU)} MU extra per adapter.</p>
      <p>In the <a href="#lab-projects">Lab</a>, choose a dense adaptation recipe and enable “Train as an adapter.” Test each finished model before release; base-model and data licenses still apply.</p>
      <p>Build from an original dense model. One adapter cannot become the base for another.</p>
    </div><aside className="applied-action-rail">{!bank.rollout ? <>
      <Metrics><Metric label="Design installation effort">{formatWorkPoints(rule.staff)} points</Metric><Metric label="Development installation work">{formatUnits(rule.work)} CUw</Metric></Metrics>
      <ActionControl game={game} payload={{ kind: 'start_system_rollout', method: 'adapter-bank' }} label="Install adapter bank" canAct={canAct} onQueue={onQueue} />
    </> : bank.rollout.status !== 'active' ? <>
      <Metrics><Metric label="Design installation effort">{formatWorkPoints(bank.rollout.completedStaff)} / {formatWorkPoints(bank.rollout.requiredStaff)} points</Metric><Metric label="Development installation work">{formatUnits(bank.rollout.completedWork)} / {formatUnits(bank.rollout.requiredWork)} CUw</Metric>{bank.rollout.readyWeek !== null && <Metric label="Available from">Week {bank.rollout.readyWeek}</Metric>}</Metrics>
      {bank.rollout.lastBottleneck && <p className="bottleneck">{bank.rollout.lastBottleneck}</p>}
    </> : <><p>The bank is installed. Saved adapters use memory only while a product or job uses them.</p><a className="applied-text-link" href="#lab-projects">Train an adapter</a></>}</aside></div>
      : <>
        <label className="line-control wide-select" htmlFor="adapter-base-group">Frozen base<select id="adapter-base-group" value={selection.baseId ?? group?.baseModelId ?? ''} onChange={event => update({ baseId: event.target.value })}><option value="">Choose a base model</option>{selection.baseId && !group && <option value={selection.baseId}>Selected base is no longer available</option>}{bank.groups.map(item => <option value={item.baseModelId} key={item.baseModelId}>{item.baseName} · {item.adapters.length} adapters</option>)}</select></label>
        {!group ? <p role="status">{selection.baseId ? 'The selected base group is unavailable. Choose another group.' : 'No adapters finished yet. Train and evaluate a dense adaptation first.'}</p>
          : option.id === 'memory' ? <div className="applied-form-layout"><div><Metrics><Metric label="Frozen base memory">{formatUnits(group.baseMemoryMU)} MU</Metric><Metric label="Memory per adapter">{formatUnits(ADAPTER_BANK_RULES.adapterMemoryMU)} MU</Metric><Metric label="Active public products">{group.activeProducts}</Metric><Metric label="Active adapter models">{group.activeModels}</Metric>{group.activeProducts > 0 && <><Metric label="Separate product weight copies">{formatUnits(group.independentMemoryMU)} MU</Metric><Metric label="Weights if these products share one pool">{formatUnits(group.sharedMemoryMU)} MU</Metric></>}</Metrics></div><aside className="applied-action-rail"><p>A second GPU pool needs its own base copy. Requests, spare capacity, conversation memory, caches and document indexes still use their usual resources.</p><p>Training and testing need a full workspace. Private deployments, alternate formats, and routed model pairs each need their own model memory.</p><a className="applied-text-link" href="#compute">Inspect memory after placement</a></aside></div>
            : <AdapterRecords group={group} selection={selection} update={update} />}
      </>)}</div>)}
  </section>;
}
