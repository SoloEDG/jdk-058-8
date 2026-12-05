import type { Dive, Sample } from '../../../shared/document';
import { waterAt } from '../../terrain';
import { assay } from '../lib/assay';
import { acceptanceAt } from '../../wake/lib/protocols';
import { verdictLabel } from '../../wake/lib/wake';

export const bottleCount=4;
export function collect(dive: Dive): Sample {
  const position=dive.vehicle.position;
  const water=waterAt(position,dive.time);
  const acceptance=acceptanceAt(dive,position);
  const reference=acceptance.reference;
  return {
    position,time:dive.time,id:dive.samples.length+1,
    temperature:water.temperature,chemical:water.chemical,
    turbidity:water.turbidity,wake:acceptance.wake,ambiguity:acceptance.ambiguity,
    covered:acceptance.covered,verdict:assay(water),trust:acceptance.verdict,
    probeId:acceptance.probeId,thrustId:acceptance.thrustId,
    mode:reference?.mode ?? null,
  };
}

export const trustText = {
  clean: '验收通过 · 背景可辨',
  ambiguous: '存疑封存 · 覆盖不足',
  contaminated: '拒收标记 · 尾迹污染',
} as const;

export function trustReason(sample: Sample): string {
  if (sample.trust === 'clean') return `${verdictLabel.clean} · 尾迹贡献 ${(sample.wake*100).toFixed(1)}% 低于检测限`;
  if (sample.trust === 'contaminated') {
    const who = sample.thrustId ? `T${String(sample.thrustId).padStart(2,'0')}` : '未知推进';
    return `${verdictLabel.contaminated} · 主要归因 ${who} · 尾迹占读数 ${(sample.ambiguity*100).toFixed(0)}%`;
  }
  return `${verdictLabel.ambiguous} · 无参考探头覆盖 · 多解区间 ±${(sample.ambiguity*100).toFixed(0)}%`;
}
