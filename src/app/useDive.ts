import { useCallback, useEffect, useState } from 'react';
import { distance, DOCK, type Point } from '../shared/geometry';
import type { ApproachMode, Channel, Dive } from '../shared/document';
import { event, initialDive, planRoute } from '../features/mission';
import { maneuver } from '../features/pilot';
import { bottleCount, collect, trustText } from '../features/samples';
import { newReading, scanCost } from '../features/sensors';
import { blocked } from '../features/terrain';
import {
  applyManeuver, deployProbe, disturbProbe, flowState, measureTurbidity, modeLabel, probeRemaining,
  protocolCheck, refreshProbe,
} from '../features/wake/lib/protocols';
import { settle, verdictLabel, PROBE_SETTLE } from '../features/wake/lib/wake';

function advance(dive:Dive,destination:Point,throttle:number, holdCourse=false) {
  const from=dive.vehicle.position;
  const result=maneuver(dive.vehicle,destination,dive.time,throttle,holdCourse);
  if (result.vehicle===dive.vehicle) return dive;
  const position=result.vehicle.position;
  const moved=distance(from,position);
  let next:Dive={ ...dive, vehicle:result.vehicle, trail:[...dive.trail,position] };
  if (moved>0.5) {
    const applied=applyManeuver(next,from,position,result.time,throttle);
    next={ ...applied.dive, vehicle:result.vehicle };
    const disturbed=disturbProbe(next);
    next=refreshProbe(disturbed.dive);
    const t=applied.thrust;
    next=event(next,'thrust',
      `T${String(t.id).padStart(2,'0')} 推进 · 推力 ${throttle*25}% · 航距 ${moved.toFixed(0)} m · 沉积 ${t.deposit.toFixed(2)}${disturbed.reset?' · 探头校准被尾迹打断，重新静置':''}`,
      t.id);
  } else {
    next={ ...next, time:result.time };
  }
  if (!next.vehicle.charge || !next.vehicle.hull) return event({...next,outcome:'lost'},'lost','潜航任务中止');
  if (distance(position,DOCK)<24 && dive.trail.some(p=>distance(p,DOCK)>55)) {
    return event({...next,outcome:'returned',route:null},'dock',`已返回母船 · 带回 ${next.samples.length} 瓶`);
  }
  if (result.collision) return event(next,'dive','航道受阻 · 艇体受损');
  return next;
}

export function useDive() {
  const [dive,setDive]=useState(initialDive);
  const [throttle,setThrottle]=useState(3);
  const [channel,setChannel]=useState<Channel>('thermal');
  const [course,setCourse]=useState<Point[]>([]);
  const [focus,setFocus]=useState<number|null>(null);
  const active=dive.outcome==='active';

  useEffect(()=>{
    const destination=course[0];
    if(!active||!destination) return;
    const timer=setTimeout(()=>{
      const next=advance(dive,destination,throttle,true);
      setDive(next);
      if(next.events[0]!==dive.events[0] || next===dive) setCourse([]);
      else if(distance(next.vehicle.position,destination)<1.01) setCourse(course.slice(1));
    },145);
    return ()=>clearTimeout(timer);
  },[active,course,dive,throttle]);

  const move=useCallback((p:Point)=>{
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active') return d;
      const current=d.vehicle.position;
      return advance(d,{x:current.x+p.x*100,y:current.y+p.y*100},throttle);
    });
  },[throttle]);

  function navigate(p:Point) {
    if(active&&!blocked(p)) setCourse([p]);
  }
  function scan() {
    setCourse([]);
    setDive(d=>{
      const cost=scanCost(channel);
      if(d.outcome!=='active'||d.vehicle.charge<=cost) return d;
      const reading=newReading(d.vehicle.position,d.time,channel);
      return event({...d,readings:[...d.readings,reading],vehicle:{...d.vehicle,charge:d.vehicle.charge-cost}},'scan',
        `${channel==='thermal'?'温度':'化学'}扫描 · ${reading.temperature.toFixed(1)} °C / ${reading.chemical.toFixed(2)} a.u.`);
    });
  }
  function placeProbe() {
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active') return d;
      const {dive:next,probe,reason}=deployProbe(d);
      if(!probe) return event(next,'probe',`参考探头布放被拒 · ${reason}`);
      return event(next,'probe',`参考探头 P01 布放 · 静置 ${PROBE_SETTLE} 秒后校准自然浑浊基线`);
    });
  }
  function recoverProbe() {
    setCourse([]);
    setDive(d=>d.probe&&d.outcome==='active'?event({...d,probe:null},'probe','参考探头 P01 已回收'):d);
  }
  function measure(mode:ApproachMode) {
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active') return d;
      const guard=protocolCheck(d,mode);
      if(guard) return event(d,'verify',`${modeLabel[mode]}测量未执行 · ${guard}`);
      const waited=mode==='wait'?refreshProbe(settle(d,20)):d;
      const {dive:next,reading,reason}=measureTurbidity(waited,mode);
      if(!reading) return event(next,'verify',`${modeLabel[mode]}测量未执行 · ${reason}`);
      const source=reading.thrustId?` · 归因 T${String(reading.thrustId).padStart(2,'0')}`:'';
      const cover=reading.covered?'探头覆盖':'无探头覆盖';
      return event(next,'verify',
        `${modeLabel[mode]} · 浑浊 ${reading.observed.toFixed(3)}（自然 ${reading.natural.toFixed(3)} / 尾迹 ${reading.wake.toFixed(3)}）· ${cover} · ${verdictLabel[reading.verdict]}${source}`,
        reading.thrustId??undefined);
    });
  }
  function sample() {
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active'||d.samples.length>=bottleCount||d.vehicle.charge<=2) return d;
      const bottle=collect(d);
      const sealed=event({...d,route:null,samples:[...d.samples,bottle],vehicle:{...d.vehicle,charge:d.vehicle.charge-2}},
        'sample',`S0${bottle.id} 封存 · ${bottle.verdict} · ${trustText[bottle.trust]}`,bottle.thrustId??undefined);
      return sealed;
    });
  }
  function route() {
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active') return d;
      const route=planRoute(d.vehicle.position,d.samples,throttle);
      return event({...d,route},'route',route?(route.hasEvidence?'重绘返航线路 · 已纳入样本':'描绘初步返航线路'):'此处暂未找到连通路线');
    });
  }
  function follow() {
    if(active&&dive.route&&distance(dive.vehicle.position,DOCK)>24) {
      const current=planRoute(dive.vehicle.position,dive.samples,throttle);
      if(current) setCourse(current.points.slice(1));
    }
  }
  function reset() {
    setCourse([]); setChannel('thermal'); setFocus(null); setDive(initialDive());
  }
  return {
    dive,throttle,setThrottle,channel,setChannel,navigate,move,scan,sample,route,follow,reset,
    following:course.length>0,stop:()=>setCourse([]),
    placeProbe,recoverProbe,measure,focus,setFocus,
    flow:flowState(dive),probeCountdown:probeRemaining(dive),
  };
}
