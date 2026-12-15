'use client';
import { useMemo,useRef,useState,useEffect } from 'react';
import { Bell, ChevronRight } from 'lucide-react';
import { needsAttention } from '../modules/attention';
import type { GameState } from '../contracts/types';
import type { StudioPanelId } from '../core/studio-tasks';

export function AttentionPanel({game,disabled,onOpen}:{game:GameState;disabled:boolean;onOpen:(p:StudioPanelId,item:ReturnType<typeof needsAttention>[number])=>void}){
  const items=useMemo(()=>needsAttention(game),[game]);
  const [open,toggle]=useState(false);
  const host=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    const dismiss=(e:PointerEvent)=>{if(!host.current?.contains(e.target as Node)) toggle(false);};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();toggle(false);host.current?.querySelector('button')?.focus();}};
    document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',key);
    return ()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',key);};
  },[open]);
  return <div className="attention-control" ref={host}>
    <button type="button" disabled={disabled} aria-label={'Needs attention · '+items.length} aria-expanded={open&&!disabled} onClick={()=>toggle(!open)}>
      <Bell size={15}/>Attention <b data-urgent={items[0]?.priority===1}>{items.length}</b>
    </button>
    {open&&!disabled&&<aside className="attention-list" aria-label="Needs attention">
      <div className="op-heading"><h3>Needs attention</h3><span>Week {game.week}</span></div>
      {!items.length && <p>No current alerts. Service, cash, projects and renewals are being monitored.</p>}
      {items.map((item,i)=><button type="button" data-priority={item.priority} key={i} onClick={()=>{toggle(false);onOpen(item.panel,item);}}>
        <span><small>{['','Urgent','Decision','Watch','Market'][item.priority]}</small><strong>{item.title}</strong><small>{item.detail}</small></span><ChevronRight size={16}/></button>)}
    </aside>}
  </div>;
}
