import { distance, type Point } from '../../../shared/geometry';
import type {
  ApproachMode, Dive, ReferenceProbe, ThrustRecord, TurbReading,
} from '../../../shared/document';
import { waterAt } from '../../terrain';
import {
  assessBackground, depositPlumes, DEPLOY_FLOOR, evolve, modeLabel, PROBE_SETTLE, verdictLabel, wakeAt,
} from './wake';

/** 当前点相对背景流的航行态势：heading 与流向夹角，>70° 视为背流（逆流接近） */
export function flowState(dive: Dive) {
  const flow = waterAt(dive.vehicle.position, dive.time).flow;
  const speed = Math.hypot(flow.x, flow.y);
  const dot = (Math.cos(dive.vehicle.heading) * flow.x + Math.sin(dive.vehicle.heading) * flow.y) / Math.max(speed, 0.001);
  const angle = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
  return { flow, speed, angle, upstream: angle > 70 };
}

export function lastThrust(dive: Dive): ThrustRecord | null {
  return dive.thrusts.at(-1) ?? null;
}

/** 推进步提交：记录推力、沉积云团、推进时间，并让全部云团演化到新时刻 */
export function applyManeuver(
  dive: Dive, from: Point, to: Point, time: number, throttle: number,
): { dive: Dive; thrust: ThrustRecord } {
  const heading = Math.atan2(to.y - from.y, to.x - from.x);
  const thrust: ThrustRecord = {
    id: dive.thrusts.length + 1,
    time,
    position: { ...to },
    throttle,
    heading,
    power: 1.55 + 0.55 * throttle,
    deposit: 0,
  };
  const fresh = depositPlumes(thrust, from, to);
  thrust.deposit = fresh.reduce((sum, p) => sum + p.strength, 0);
  const plumes = evolve([...dive.plumes, ...fresh], time);
  return {
    dive: { ...dive, time, plumes, thrusts: [...dive.thrusts, thrust] },
    thrust,
  };
}

/** 投放无推进器参考探头：要求投放点当前尾迹低于检测限，之后需静置校准 */
export function deployProbe(dive: Dive): { dive: Dive; probe: ReferenceProbe | null; reason: string } {
  const point = dive.vehicle.position;
  const { wake } = wakeAt(dive.plumes, point, dive.time);
  if (wake >= DEPLOY_FLOOR) {
    return { dive, probe: null, reason: `当前位置尾迹浑浊 ${wake.toFixed(3)} 高于 ${DEPLOY_FLOOR.toFixed(2)} 布放门槛，探头无法标定自然底值` };
  }
  if (dive.probe) {
    return { dive, probe: null, reason: '参考探头已在位；需先回收旧探头才能重新布放' };
  }
  const probe: ReferenceProbe = {
    id: 1,
    position: { ...point },
    deployedAt: dive.time,
    readyAt: dive.time + PROBE_SETTLE,
    baseline: null,
  };
  return { dive: { ...dive, probe }, probe, reason: '' };
}

/** 时间推进后刷新探头校准状态；就绪后记录该点自然浑浊基线 */
export function refreshProbe(dive: Dive): Dive {
  const probe = dive.probe;
  if (!probe || probe.baseline !== null || dive.time < probe.readyAt) return dive;
  const baseline = waterAt(probe.position, dive.time).turbidity;
  return { ...dive, probe: { ...probe, baseline } };
}

/** 推进后检查探头：校准期间若本地尾迹超过检测限，本次校准作废、重新静置 */
export function disturbProbe(dive: Dive): { dive: Dive; reset: boolean } {
  const probe = dive.probe;
  if (!probe || probe.baseline !== null) return { dive, reset: false };
  const { wake } = wakeAt(dive.plumes, probe.position, dive.time);
  if (wake <= 0.02) return { dive, reset: false };
  return {
    dive: { ...dive, probe: { ...probe, deployedAt: dive.time, readyAt: dive.time + PROBE_SETTLE } },
    reset: true,
  };
}

export function probeRemaining(dive: Dive): number {
  const probe = dive.probe;
  if (!probe || probe.baseline !== null) return 0;
  return Math.max(0, probe.readyAt - dive.time);
}

const modeCost: Record<ApproachMode, number> = { wait: 1, upstream: 2, sprint: 2 };

/** 三种测量协议的前置校验，note 会写进读数与日志，保留“覆盖不够的多种解释” */
export function protocolCheck(dive: Dive, mode: ApproachMode): string | null {
  if (mode === 'wait') {
    const t = lastThrust(dive);
    if (!t) return '本航次尚无推进记录，等待协议缺少对照基线';
    return null;
  }
  if (mode === 'upstream') {
    const t = lastThrust(dive);
    if (!t) return '本航次尚无推进记录，无法核对背流接近的驶入历史';
    if (!flowState(dive).upstream) return '当前航向未与背景流构成背流（逆流夹角需 >70°），该协议条件不成立';
    return null;
  }
  const t = lastThrust(dive);
  if (!t) return '本航次尚无推进记录，冲刺协议缺少驶入历史';
  if (t.throttle < 4) return `最近一次推进 T${String(t.id).padStart(2, '0')} 推力仅 ${t.throttle * 25}%，不满足高推力（100%）要求`;
  if (dive.time - t.time > 6) return '最近一次高推力推进已超出 6 秒冲刺窗口，尾迹正在消散';
  return null;
}

export function measureTurbidity(dive: Dive, mode: ApproachMode): { dive: Dive; reading: TurbReading | null; reason: string } {
  const blockedReason = protocolCheck(dive, mode);
  if (blockedReason) return { dive, reading: null, reason: blockedReason };
  if (dive.vehicle.charge <= modeCost[mode]) {
    return { dive, reading: null, reason: '电量不足以完成该测量协议' };
  }
  const point = { ...dive.vehicle.position };
  const assessment = assessBackground(dive, point, dive.time);
  const reading: TurbReading = {
    id: dive.turbidity.length + 1,
    position: point,
    time: dive.time,
    mode,
    observed: assessment.observed,
    natural: assessment.natural,
    wake: assessment.wake,
    ambiguity: assessment.ambiguity,
    covered: assessment.covered,
    verdict: assessment.verdict,
    probeId: assessment.probeId,
    thrustId: assessment.thrustId,
    note: assessment.covered
      ? `${verdictLabel[assessment.verdict]} · 参照探头 P01 基线对照`
      : `无探头覆盖 · 自然底值与尾迹贡献不可分离（多解区间 ±${(assessment.ambiguity * 100).toFixed(0)}%）`,
  };
  const next: Dive = {
    ...dive,
    turbidity: [...dive.turbidity, reading],
    lastMode: mode,
    vehicle: { ...dive.vehicle, charge: Math.max(0, dive.vehicle.charge - modeCost[mode]) },
  };
  return { dive: next, reading, reason: '' };
}

/** 同一末端位置、不同驶入历史的采样验收：以最近一次浑浊测量为封存依据 */
export function acceptanceAt(dive: Dive, point: Point) {
  const nearby = [...dive.turbidity]
    .filter(r => distance(r.position, point) < 12)
    .sort((a, b) => b.time - a.time);
  const reference = nearby[0] ?? null;
  const live = assessBackground(dive, point, dive.time);
  return { reference, ...live };
}

export type CellClass = 'clean' | 'ambiguous' | 'contaminated';

/** 海图三态：可辨自然背景 / 覆盖不足多解 / 尾迹污染（按 48m 网格预计算） */
export function mapClassification(dive: Dive): { cell: number; cls: CellClass; wake: number }[] {
  const out: { cell: number; cls: CellClass; wake: number }[] = [];
  const grid = 48;
  let cell = 0;
  for (let y = grid / 2; y < 560; y += grid) {
    for (let x = grid / 2; x < 960; x += grid, cell++) {
      const point = { x, y };
      const a = assessBackground(dive, point, dive.time);
      out.push({ cell, cls: a.verdict, wake: a.wake });
    }
  }
  return out;
}

export { modeLabel };
