'use client';

import type { GameState } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { getModelServingCost } from '../modules/model-serving-costs';
import { manualModelOffline } from '../modules/world-model-availability';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';

export function ModelPowerControl({ game, modelId, canAct, onQueue, taskAction }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  modelId: string; taskAction?: string;
}) {
  const offline = manualModelOffline(game, modelId);
  return <ActionControl game={game} canAct={canAct} onQueue={onQueue} taskAction={taskAction}
    payload={{ kind: 'set_model_offline', modelId, offline: !offline }} label={offline ? 'Bring model online' : 'Take model offline'} />;
}

export function ModelServingCostDetails({ game, modelId }: { game: GameState; modelId: string }) {
  const cost = getModelServingCost(game, modelId);
  return <section className="model-serving-costs" aria-label="Model serving cost">
    <h3>Serving cost</h3>
    {cost ? <>
      <Metrics>
        <Metric label={'Attributed total · Week ' + cost.week}>{formatMoney(cost.totalCents)}</Metric>
        <Metric label="Serving compute">{formatUnits(cost.physicalCUw)} CUw</Metric>
        <Metric label="Cloud allocation used">{formatMoney(cost.cloudCents)}</Metric>
        <Metric label="Owned compute work">{formatMoney(cost.ownedWorkCents)}</Metric>
        <Metric label="Electricity for serving">{formatMoney(cost.electricityCents)}</Metric>
      </Metrics>
      <p className="small-note">These are the charges attributed to this version’s serving work. Company-wide expenses are listed in the ledger.</p>
      {cost.workloads.length > 0 && <details>
        <summary>Serving workloads</summary>
        <ul className="model-serving-cost-lines">{cost.workloads.map(row => <li key={`${row.kind}:${row.sourceId}`}>
          <span>{row.label}</span><span>{formatUnits(row.physicalCUw)} CUw · {formatMoney(row.totalCents)}</span>
        </li>)}</ul>
      </details>}
      {cost.sharedWorkloads.length > 0 && <details>
        <summary>Shared serving charges · {formatMoney(cost.sharedWorkloads.reduce((total, row) => total + row.totalCents, 0))}</summary>
        <p className="small-note">Each shared run has one measured charge for all its models.</p>
        <ul className="model-serving-cost-lines">{cost.sharedWorkloads.map(row => <li key={`${row.kind}:${row.sourceId}`}>
          <span>{row.label}</span><span>{formatMoney(row.totalCents)} across {row.modelIds.length} models</span>
        </li>)}</ul>
      </details>}
    </> : <p className="small-note">Advance one week to record this model’s serving cost.</p>}
  </section>;
}
