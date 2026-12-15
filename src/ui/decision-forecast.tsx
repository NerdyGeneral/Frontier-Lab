'use client';
import { useState, useEffect, useRef } from 'react';
import { RESOURCE_SCALE as U, type GameState, type CommandPayload } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { SimulationClient } from '../persistence/simulation-client';
import { compareOfferChange, type Forecast } from '../modules/offer-comparison';
import { ActionControl } from './components';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { projectQueuedCompute } from '../modules/compute-allocation-fit';

type Control = Pick<StudioSectionScreenProps, 'game' | 'canAct' | 'onQueue'>;
type Result = { game: GameState; key: string; text?: string; forecast?: Forecast };
export function DecisionForecast({
  game,
  change,
  offerId,
  label,
  apply,
  additional,
}: {
  game: GameState;
  change: CommandPayload;
  offerId: string;
  label: string;
  apply?: Control;
  additional?: CommandPayload[];
}) {
  const key = JSON.stringify([change, offerId, additional]);
  const [out, set] = useState<Result>();
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [game, key]
  );
  async function forecast() {
    pending.current?.abort();
    const abort = (pending.current = new AbortController()),
      client = new SimulationClient();
    abort.signal.addEventListener('abort', () => client.close(), { once: true });
    set({ game, key, text: 'Comparing 13 weeks…' });
    try {
      const forecast = await compareOfferChange(game, offerId, change, abort.signal, client, 13, additional);
      if (!abort.signal.aborted) set({ game, key, forecast });
    } catch (e) {
      if (!abort.signal.aborted) set({ game, key, text: e instanceof Error ? e.message : 'Comparison unavailable.' });
    } finally {
      client.close();
      if (pending.current === abort) pending.current = null;
    }
  }
  const visible = out?.game === game && out.key === key ? out : null;
  const f = visible?.forecast;
  const fields = (r: Forecast['current']) => [
    formatMoney(r.cash),
    r.accounts.toLocaleString('en-US'),
    r.evaluations,
    formatUnits(r.trainingWork),
    r.minPaidService == null ? '—' : (r.minPaidService / 100).toFixed(1) + '%',
    r.regionalAccounts.toLocaleString('en-US'),
    r.regionalMisses.toLocaleString('en-US'),
    formatMoney(r.regionalNet),
  ];
  const baseline=f&&fields(f.current), proposal=f&&fields(f.alternative);
  return (
    <div className="forecast-decision">
      <button type="button" onClick={forecast} disabled={!!visible && !!pending.current} className="studio-surface-button">
        {label}
      </button>
      <span role="status">{visible?.text}</span>
      {f && (
        <>
          <table className="compact-table">
            <thead>
              <tr>
                <th>13 weeks</th>
                <th>Current</th>
                <th>Proposed</th>
              </tr>
            </thead>
            <tbody>
              {[
                'Lab cash change',
                'Public accounts at end¹',
                'Evaluations finished',
                'Development CU-weeks',
                'Lowest paid service¹',
                'Regional accounts',
                'Requests missed²',
                'Service margin²',
              ].map((k, i) => (
                <tr key={k}>
                  <th scope="row">{k}</th>
                  <td>{baseline?.[i]}</td>
                  <td>{proposal?.[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            <strong>{formatMoney(f.alternative.cash - f.current.cash)} difference in cash</strong>
          </p>
          <small>
            ¹ {game.slices.products.offers[offerId]?.name ?? 'No active public offer'} · ² All regions, before shared costs,
            leases and investment. Current rules continue.
          </small>
          {apply && <ActionControl compact {...apply} payload={change} label="Queue this allocation" />}
        </>
      )}
    </div>
  );
}
export function EvaluationRecovery(props: Control) {
  const { game: s } = props,
    id = s.playerCompanyId;
  const jobs = Object.values(s.slices.models.evaluationRuns).filter(
    (e) => e.companyId === id && e.status === 'running' && !e.lastProgress && /development capacity/i.test(e.lastBottleneck)
  );
  if (!jobs.length) return null;
  const queued = projectQueuedCompute(s, id),
    { serving, research, development } = queued.allocation;
  const spare = queued.cloudCU + s.slices.compute.fleets[id].ownedCU - serving - development - research;
  const offerId = Object.values(s.slices.products.offers).find((p) => p.companyId === id && p.status === 'active')?.id ?? '';
  const allocate = { kind: 'allocate_compute' as const, serving, development: development + U, research };
  const move = Math.max(0, U - spare);
  return (
    <section className="evaluation-recovery">
      <strong>{jobs.length} stalled evaluations · compare recovery options</strong>
      <p>
        Both plans keep research in place. Changes remain until you adjust them. Temporary assistance is optional in
        Automation.
      </p>
      <div className="op-columns">
        {serving >= move && (
          <DecisionForecast
            game={s}
            offerId={offerId}
            change={{ kind: 'apply_studio_plan', commands: [{ ...allocate, serving: serving - move }] }}
            label={move ? 'Move 1 CU to development' : 'Use 1 idle CU'}
            apply={props}
          />
        )}
        <DecisionForecast
          game={s}
          offerId={offerId}
          change={{
            kind: 'apply_studio_plan',
            commands: [{ kind: 'set_cloud_capacity', cu: queued.cloudCU + U }, allocate],
          }}
          label="Rent 1 development CU"
          apply={props}
        />
      </div>
    </section>
  );
}
