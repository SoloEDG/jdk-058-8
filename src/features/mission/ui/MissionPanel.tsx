import { ClipboardList, Download, RotateCcw, Route as RouteIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Dive } from '../../../shared/document';
import { clock } from '../../../shared/format';
import { downloadDive } from '../model/events';

export function MissionPanel({dive,route,reset,focus,setFocus}:{
  dive:Dive;route:()=>void;reset:()=>void;focus:number|null;setFocus:(id:number|null)=>void;
}) {
  const listRef=useRef<HTMLOListElement>(null);
  useEffect(()=>{
    if(focus===null) return;
    const el=listRef.current?.querySelector(`[data-thrust="${focus}"]`);
    el?.scrollIntoView({block:'nearest',behavior:'smooth'});
  },[focus,dive.events.length]);
  return <section className="panel mission">
    <header className="panel-head"><div><ClipboardList size={17}/><h2>任务日志</h2></div><button className="icon" title="下载日志" aria-label="下载任务日志" onClick={()=>downloadDive(dive)}><Download size={16}/></button></header>
    <div className="panel-body">
      <div className="mission-actions"><button className="action" disabled={dive.outcome!=='active'} onClick={route}><RouteIcon size={16}/> 规划返航</button><button className="icon" aria-label="开始新任务" title="开始新任务" onClick={reset}><RotateCcw size={17}/></button></div>
      <p className="return-status" role="status">{dive.outcome==='returned'?'已安全返回':dive.outcome==='lost'?'任务中止 · 能源或艇体耗尽':dive.route?`${dive.route.hasEvidence?'已纳入样本风险':'仅依据地形'} · 预估 ${Math.ceil(dive.route.estimate)}% 电量${dive.route.estimate>dive.vehicle.charge?' · 电量不足':''}`:'寻找羽流，封存样本后规划返航。'}</p>
      <ol className="event-list" ref={listRef}>{dive.events.map((event,index)=>{
        const highlighted=event.thrustId!==undefined&&event.thrustId===focus;
        return <li key={dive.events.length-index} data-thrust={event.thrustId} className={highlighted?'thrust-focus':''}>
          <time>{clock(event.time)}</time><span>{event.text}</span>
          {highlighted&&<button className="link" onClick={()=>setFocus(null)}>取消定位</button>}
        </li>;
      })}</ol>
    </div>
  </section>;
}
