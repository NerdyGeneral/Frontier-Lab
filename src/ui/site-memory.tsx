'use client';

import { useId, useMemo } from 'react';
import { RESOURCE_SCALE } from '../contracts/types';
import type { GameState } from '../contracts/types';
import { formatUnits } from '../core/math';
import { getSiteMemory } from '../modules/site-memory';

const memory = (units: number | null) => units === null ? 'Unavailable'
  : units > 0 && units < RESOURCE_SCALE / 10_000 ? '<0.0001 MU' : `${formatUnits(units)} MU`;

export function SiteMemory({ game, siteId }: { game: GameState; siteId: string }) {
  const headingId = useId();
  const view = useMemo(() => getSiteMemory(game, siteId), [game, siteId]);
  if (!view) return null;
  return <section aria-labelledby={headingId}>
    <h4 id={headingId}>Site memory</h4>
    {view.largestFreeMU !== null && <p><strong>Most free in one pool</strong> {memory(view.largestFreeMU)}</p>}
    {view.issue && <p className="small-note" role="status">{view.issue}</p>}
    {view.rows.length > 0 && <>
      <p className="small-note">{view.week !== null && `Current reservations · Week ${view.week}. `}{view.rows.some(row => row.linkedMU > 0)
        ? 'Pools behind fast fabric are linked: training, evaluation and research can borrow free memory from your other linked pools. Serving must fit in one pool.'
        : 'Each workload must fit in one compatible pool. Memory from separate pools cannot be combined.'}</p>
      <div className="table-scroll"><table className="compact-table" aria-label="Memory by connected GPU pool">
        <thead><tr><th scope="col">Connected pool</th><th scope="col">In use</th><th scope="col">Free</th><th scope="col">Total usable</th></tr></thead>
        <tbody>{view.rows.map(row => <tr key={row.id}>
          <th scope="row">{row.name}{row.note && <div className="small-note">{row.note}</div>}</th>
          <td>{memory(row.usedMU)}</td><td>{memory(row.freeMU)}</td><td>{memory(row.totalMU)}{row.linkedMU > 0 && <div className="small-note">+{memory(row.linkedMU)} linked</div>}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}
