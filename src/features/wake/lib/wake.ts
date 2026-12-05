import { clamp, distance, type Point } from '../../../shared/geometry';
import type {
  Dive, ReferenceProbe, SedimentPlume, ThrustRecord, TrustVerdict, TurbReading,
} from '../../../shared/document';
import { blocked, waterAt } from '../../terrain';

/** 探头静置校准时长（秒） */
export const PROBE_SETTLE = 18;
/** 探头自然底值的有效覆盖半径（m） */
export const PROBE_REACH = 150;
/** 布放探头时允许的最大本地尾迹（布放门槛，宽于读数检测限；探头基线独立于含尾迹水体标定） */
export const DEPLOY_FLOOR = 0.08;
/** 可判为“无尾迹”的浑浊检测限 */
export const WAKE_FLOOR = 0.02;
/** 尾迹占比超过该值即判定为污染 */
export const WAKE_RATIO = 0.12;
/** 云团数量上限，超出后合并最弱者，保证长航次性能 */
const PLUME_CAP = 240;

const jitter = (seed: number) => {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** 一次推进沉积的沉积物云团：沿航迹分布，推力越大沉积越重 */
export function depositPlumes(thrust: ThrustRecord, from: Point, to: Point): SedimentPlume[] {
  const span = distance(from, to);
  const n = clamp(Math.round(span / 9), 1, 8);
  const list: SedimentPlume[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    if (blocked(p)) continue;
    const seed = thrust.id * 13 + i * 7;
    const spread = 4 + jitter(seed) * 5;
    list.push({
      born: thrust.time,
      x: p.x + (jitter(seed + 1) - 0.5) * spread,
      y: p.y + (jitter(seed + 2) - 0.5) * spread,
      strength: 0.042 + 0.034 * thrust.throttle + (jitter(seed + 3) - 0.5) * 0.02,
      sourceThrust: thrust.id,
    });
  }
  return list;
}

/** 云团随流场平流、扩散与衰减，返回推进到 time 时刻的云团集合 */
export function evolve(plumes: SedimentPlume[], time: number): SedimentPlume[] {
  const next: SedimentPlume[] = [];
  for (const p of plumes) {
    const age = time - p.born;
    if (age < 0 || age > 70) continue;
    const flow = waterAt({ x: p.x, y: p.y }, p.born + age * 0.5).flow;
    const strength = p.strength * Math.exp(-age / 24);
    if (strength < 0.004) continue;
    next.push({
      ...p,
      x: p.x + flow.x * age * 0.62,
      y: p.y + flow.y * age * 0.62,
      strength,
    });
  }
  if (next.length > PLUME_CAP) {
    next.sort((a, b) => b.strength - a.strength);
    next.length = PLUME_CAP;
  }
  return next;
}

const sigma = (age: number) => 13 + 1.15 * age;

/** 某点由推进尾迹贡献的浑浊增量；dominant 返回主要贡献来自哪次推进（回流归因） */
export function wakeAt(plumes: SedimentPlume[], point: Point, time: number, dominant = false) {
  let wake = 0;
  const byThrust = new Map<number, number>();
  for (const p of plumes) {
    const d2 = (point.x - p.x) ** 2 + (point.y - p.y) ** 2;
    const s = sigma(time - p.born);
    const hit = p.strength * Math.exp(-d2 / (2 * s * s));
    if (hit < 0.0008) continue;
    wake += hit;
    if (dominant) byThrust.set(p.sourceThrust, (byThrust.get(p.sourceThrust) ?? 0) + hit);
  }
  let thrustId: number | null = null;
  if (dominant) {
    let best = 0;
    for (const [id, v] of byThrust) if (v > best) { best = v; thrustId = id; }
  }
  return { wake: clamp(wake, 0, 0.9), thrustId };
}

/** 探头覆盖到该点时，用探头基线估计自然浑浊 */
export function coveringProbe(dive: Dive, point: Point): ReferenceProbe | null {
  const probe = dive.probe;
  if (!probe || probe.baseline === null || distance(probe.position, point) > PROBE_REACH) return null;
  return probe;
}

export type BackgroundVerdict = {
  natural: number; observed: number; wake: number; ambiguity: number;
  covered: boolean; verdict: TrustVerdict; probeId: number | null; thrustId: number | null;
};

/**
 * 浑浊读数的可解释性判定：
 * clean        探头覆盖且尾迹低于检测限——自然背景可辨
 * ambiguous    探头覆盖不足，观测值无法区分“自然浑浊”与“尾迹污染”
 * contaminated 有探头基线可对照，且尾迹贡献显著
 */
export function assessBackground(dive: Dive, point: Point, time: number): BackgroundVerdict {
  const { wake, thrustId } = wakeAt(dive.plumes, point, time, true);
  const probe = coveringProbe(dive, point);
  const natural = waterAt(point, time).turbidity;
  const observed = clamp(natural + wake, 0.08, 0.98);
  const covered = !!probe;
  let verdict: TrustVerdict;
  let ambiguity = 0;
  if (!covered) {
    verdict = 'ambiguous';
    ambiguity = clamp(wake / Math.max(observed, 0.08), 0, 1);
  } else if (wake < WAKE_FLOOR || wake < observed * WAKE_RATIO) {
    verdict = 'clean';
    ambiguity = clamp(wake / Math.max(observed, 0.08), 0, 1);
  } else {
    verdict = 'contaminated';
    ambiguity = clamp(wake / Math.max(observed, 0.08), 0, 1);
  }
  return {
    natural, observed, wake, ambiguity, covered, verdict,
    probeId: probe?.id ?? null, thrustId,
  };
}

export const verdictLabel: Record<TrustVerdict, string> = {
  clean: '背景可辨',
  ambiguous: '多解 · 覆盖不足',
  contaminated: '尾迹污染',
};

export const modeLabel: Record<TurbReading['mode'], string> = {
  wait: '原地等待',
  upstream: '背流接近',
  sprint: '高推力冲刺',
};

/** 推进后无动力静置 settle 秒：云团继续演化，用于“原地等待”协议 */
export function settle(dive: Dive, seconds: number): Dive {
  const time = dive.time + seconds;
  return { ...dive, time, plumes: evolve(dive.plumes, time) };
}
