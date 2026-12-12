import type { GameState } from '../contracts/types';
import { advanceWeek } from '../core/engine';
import { rememberFor } from '../core/canonical';

export type Admissions = Record<string,{ total:number; segments:Record<string,number> }>;
/** Replay all queued actions, conversions, capacity and overflow once for the entire portfolio. */
export function nextAdmissions(game:GameState):Admissions {
  return rememberFor(game,'next-admissions',()=>{
    const result=advanceWeek(game,undefined,undefined,{recover:false});
    if(!result.accepted) throw new Error(result.reason?.message ?? 'Forecast unavailable');
    const rows:Admissions={};
    for (const p of Object.values(result.state.slices.products.offers)) {
      if (p.companyId===game.playerCompanyId) rows[p.id]={total:0,segments:{}};
    }
    for(const t of result.state.slices.markets.trials){
      if(t.createdWeek!==result.state.week || !rows[t.productId]) continue;
      const r=rows[t.productId], key=t.segmentId??'regular';
      r.total+=t.count; r.segments[key]=(r.segments[key]??0)+t.count;
    }
    return rows;
  });
}
