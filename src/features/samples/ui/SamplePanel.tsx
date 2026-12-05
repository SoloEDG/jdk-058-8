import { FlaskConical } from 'lucide-react';
import type { Dive } from '../../../shared/document';
import { location } from '../../../shared/format';
import { bottleCount, trustReason, trustText } from '../model/bottles';
import { modeLabel } from '../../wake/lib/wake';

export function SamplePanel({dive,sample,focusThrust}:{dive:Dive;sample:()=>void;focusThrust:(id:number|null)=>void}) {
  return <section className="panel bottles"><header className="panel-head"><div><FlaskConical size={17}/><h2>样本采集与验收</h2></div><span className="instrument">{dive.samples.length} / {bottleCount} 已封存</span></header>
    <div className="panel-body">
      <div className="bottle-grid">{Array.from({length:bottleCount},(_,i)=>{
        const item=dive.samples[i];
        return <div className={item?`sealed trust-${item.trust}`:''} key={i}>
          <span>S0{i+1}{item?.mode?` · ${modeLabel[item.mode]}`:''}</span>
          <strong>{item?.verdict??'空瓶'}</strong>
          <small>{item?item.temperature.toFixed(1)+' °C · '+item.chemical.toFixed(2)+' a.u.':'等待采样'}</small>
          {item&&<small>浑浊 {item.turbidity.toFixed(3)} · 尾迹 {item.wake.toFixed(3)}</small>}
          {item&&<small className={`trust-${item.trust}`}>{trustText[item.trust]}</small>}
          {item&&<small>{location(item.position.x,item.position.y)}</small>}
          {item&&<small>{trustReason(item)}
            {item.thrustId&&<button className="link" onClick={()=>focusThrust(item.thrustId)}>回看 T{String(item.thrustId).padStart(2,'0')}</button>}
          </small>}
        </div>;
      })}</div>
      <p className="accept-hint">验收规则：同一末端位置、不同驶入历史各测一次；参考探头覆盖且尾迹低于检测限方可通过，覆盖不足按“存疑”封存，污染读数将标记拒收并归因到具体推进。</p>
      <button className="action full" onClick={sample} disabled={dive.outcome!=='active'||dive.samples.length>=bottleCount||dive.vehicle.charge<=2}>封存当前位置样本 <span>−2% 电量</span></button>
    </div>
  </section>;
}
