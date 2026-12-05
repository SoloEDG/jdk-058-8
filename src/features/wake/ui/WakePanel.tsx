import { Anchor, Gauge, Hourglass, MapPin, Waves, Wind } from 'lucide-react';
import type { ApproachMode, Dive, TurbReading } from '../../../shared/document';
import { clock, location } from '../../../shared/format';
import { distance } from '../../../shared/geometry';
import { flowState, protocolCheck } from '../lib/protocols';
import { DEPLOY_FLOOR, modeLabel, PROBE_REACH, verdictLabel } from '../lib/wake';

const protocolMeta: { mode: ApproachMode; icon: typeof Hourglass; hint: string }[] = [
  { mode: 'wait', icon: Hourglass, hint: '停车静置 20 s，让尾迹随流扩散后再读' },
  { mode: 'upstream', icon: Wind, hint: '逆流（背流）驶入，避免尾迹回流过取水口' },
  { mode: 'sprint', icon: Gauge, hint: '100% 推力 6 s 内到位，观察强沉积的即时污染' },
];

const verdictClass: Record<TurbReading['verdict'], string> = {
  clean: 'trust-clean', ambiguous: 'trust-ambiguous', contaminated: 'trust-contaminated',
};

export function WakePanel(
  { dive, measure, placeProbe, recoverProbe, focusThrust }: {
    dive: Dive;
    measure: (mode: ApproachMode) => void;
    placeProbe: () => void;
    recoverProbe: () => void;
    focusThrust: (id: number | null) => void;
  },
) {
  const active = dive.outcome === 'active';
  const probe = dive.probe;
  const flow = flowState(dive);
  const ready = probe?.baseline !== null && probe !== null;
  const sameSpot = dive.turbidity.filter(r => distance(r.position, dive.vehicle.position) < 12);
  const grouped = new Map<string, TurbReading[]>();
  for (const r of dive.turbidity) {
    const key = `${Math.round(r.position.x / 12)}-${Math.round(r.position.y / 12)}`;
    grouped.set(key, [...(grouped.get(key) ?? []), r]);
  }
  const groups = [...grouped.values()].filter(list => list.length > 1).slice(-3);

  return <section className="panel side-panel wake-panel">
    <header className="panel-head">
      <div><Waves size={17}/><h2>尾迹污染比对</h2></div>
      <span className="instrument">{dive.thrusts.length} 次推进 · {dive.plumes.length} 云团</span>
    </header>
    <div className="panel-body">
      <div className="flow-line" title={`流向 ${Math.atan2(flow.flow.y, flow.flow.x).toFixed(2)} rad`}>
        <Wind size={14}/>
        <span>背景流 {flow.speed.toFixed(1)} m/s · 与航向夹角 {Math.round(flow.angle)}°</span>
        <strong className={flow.upstream ? 'trust-clean' : 'trust-ambiguous'}>{flow.upstream ? '背流' : '顺/横流'}</strong>
      </div>

      <div className="probe-box">
        <div className="probe-head">
          <span><MapPin size={14}/> 无推进器参考探头</span>
          {probe
            ? <button className="icon" disabled={!active} onClick={recoverProbe}>回收</button>
            : <button className="action" disabled={!active} onClick={placeProbe}><Anchor size={14}/> 布放</button>}
        </div>
        {!probe ? <small>布放点尾迹须低于 {DEPLOY_FLOOR.toFixed(2)} 布放门槛；就位后静置校准，覆盖半径 {PROBE_REACH} m</small> : ready ? (
          <small className="trust-clean">P01 在线 · 基线 {probe.baseline!.toFixed(3)} · {location(probe.position.x, probe.position.y)}</small>
        ) : (
          <small className="trust-ambiguous">P01 校准中 · 剩余 {Math.ceil(probe.readyAt - dive.time)} s（期间任何推进都会要求重新静置）</small>
        )}
      </div>

      <div className="protocol-grid">
        {protocolMeta.map(({ mode, icon: Icon, hint }) => {
          const reason = active ? protocolCheck(dive, mode) : null;
          return <button key={mode} className="protocol" disabled={!active || !!reason} onClick={() => measure(mode)}
            title={reason ?? hint}>
            <Icon size={16}/>
            <strong>{modeLabel[mode]}</strong>
            <small>{reason ?? hint}</small>
          </button>;
        })}
      </div>

      <div className="turb-table" role="table" aria-label="浑浊测量比对">
        <div className="turb-row turb-head" role="row">
          <span>协议</span><span>观测</span><span>自然/尾迹</span><span>判定</span>
        </div>
        {(sameSpot.length ? sameSpot : dive.turbidity.slice(-4)).map(r => (
          <div className="turb-row" role="row" key={r.id}>
            <span>{modeLabel[r.mode]}<small>{clock(r.time)}</small></span>
            <span className="mono">{r.observed.toFixed(3)}</span>
            <span className="mono">{r.natural.toFixed(3)} / <em>{r.wake.toFixed(3)}</em></span>
            <span className={verdictClass[r.verdict]}>
              {verdictLabel[r.verdict]}
              {r.thrustId && <button className="link" onClick={() => focusThrust(r.thrustId)} title="在日志中定位造成偏差的推进">
                T{String(r.thrustId).padStart(2, '0')}
              </button>}
            </span>
          </div>
        ))}
        {!dive.turbidity.length && <p className="empty-note">在同一末端位置依次执行三种协议，比较不同驶入历史的读数</p>}
      </div>

      {groups.length > 0 && <div className="accept-note">
        <strong>同点验收对照</strong>
        {groups.map(list => {
          const spot = list[0].position;
          const contaminated = list.some(r => r.verdict === 'contaminated');
          const clean = list.some(r => r.verdict === 'clean');
          return <small key={`${spot.x}-${spot.y}`}>
            {location(spot.x, spot.y)} · {list.map(r => modeLabel[r.mode]).join(' / ')}
            ：{clean && contaminated ? '历史差异显著——尾迹协议读数偏高，背景协议可验收'
              : contaminated ? '全部协议均受尾迹影响，需重新选点' : '各协议读数一致，自然背景稳定'}
          </small>;
        })}
      </div>}
    </div>
  </section>;
}
