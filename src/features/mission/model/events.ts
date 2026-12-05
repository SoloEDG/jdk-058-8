import type { Dive, Event, EventType } from '../../../shared/document';
import { DOCK } from '../../../shared/geometry';

export function event(dive:Dive,type:EventType,text:string,thrustId?:number):Dive {
  const entry: Event={time:dive.time,type,text,position:{...dive.vehicle.position}};
  if(thrustId!==undefined) entry.thrustId=thrustId;
  return { ...dive, events:[entry,...dive.events] };
}
export function initialDive():Dive {
  return event({
    vehicle:{position:DOCK,charge:100,hull:100,heading:-.16,speed:0},
    time:0,readings:[],samples:[],events:[],trail:[DOCK],route:null,outcome:'active',
    plumes:[],thrusts:[],probe:null,turbidity:[],lastMode:null,
  },'dive','潜航器在母船锚点待命');
}
export function downloadDive(dive:Dive) {
  const blob=new Blob([JSON.stringify(dive,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a'); a.href=url; a.download='tide-mark-mission.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
