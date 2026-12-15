'use client';
import {useEffect,useRef,useState} from 'react';
import {Rocket,X} from 'lucide-react';
import {RESOURCE_SCALE as U, type GameState,type CommandPayload} from '../contracts/types';
import {DEFAULT_FEATURES} from '../content/wave2-market';
import {formatMoney,formatUnits} from '../core/math';
import {getUiCommandPreview} from './command-preview';

export function LaunchReview({game,reportId,canAct,launch,advanced,improve,close}:{
  game:GameState;reportId:string;canAct:boolean;launch:(p:CommandPayload)=>void;
  advanced:()=>void;improve:()=>void;close:()=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const node=dialog.current;node?.showModal();return()=>node?.close();},[]);
  const [price,setPrice]=useState('12'),[allowance,setAllowance]=useState('100');
  const report=game.slices.models.reports[reportId], model=game.slices.models.versions[report.modelId];
  const f=game.slices.compute.fleets[game.playerCompanyId],a=f.allocation;
  const idle=Math.floor((f.cloudCU+f.ownedCU-a.serving-a.research-a.development)/U);
  const assign=Math.max(0,Math.min(2,idle,Math.ceil(2-a.serving/U)));
  const order:CommandPayload={kind:'deploy_product',productKind:'basic-chat',modelId:model.id,priceCents:Math.round(Number(price)*100),
    allowance:Number(allowance),features:{...DEFAULT_FEATURES},workload:'general',...(assign?{idleCU:assign}:{})};
  const quote=getUiCommandPreview(game,order);
  const problem=!assign&&!a.serving?'No idle CU. Review capacity before launching.':quote.reason?.message;
  return <dialog className="launch-review" ref={dialog} onCancel={close} aria-labelledby="release-title">
    <header><span><Rocket size={16}/> RELEASE REVIEW</span><button onClick={close} aria-label="Close release review"><X size={17}/></button></header>
    <h2 id="release-title">Launch Basic Chat</h2>
    <p>{model.name} · {report.passedCases} of {report.cases.length} cases passed · {report.reliabilityBps/100}% reliability</p>
    <div className="ceo-fields">
      <label>Weekly price ($)<input type="number" min="1" step=".01" value={price} onChange={e=>setPrice(e.target.value)}/></label>
      <label>Exchanges per week<input type="number" min="1" value={allowance} onChange={e=>setAllowance(e.target.value)}/></label>
    </div>
    <dl>{[['Serving compute',formatUnits(a.serving+assign*U)+' CU · '+assign+' from idle'],['Extra rent','$0 / week'],['Upfront charge',formatMoney(quote.upfrontCostCents)],['Earliest launch','Week '+(game.week+2)]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <p>Existing jobs keep their allocations. Deployment depends on available ML staff. Active offers share serving capacity.</p>
    {problem&&<p className="ceo-warn" role="alert">{problem}</p>}
    <footer><button onClick={advanced}>Advanced settings</button><button onClick={improve}>Improve model</button>
    <button className="ceo-primary" disabled={!canAct||!!problem||!quote.accepted} onClick={()=>launch(order)}>Launch Basic Chat</button></footer>
  </dialog>;
}
