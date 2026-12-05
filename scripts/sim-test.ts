import assert from 'node:assert';
import { initialDive } from '../src/features/mission/model/events';
import { maneuver } from '../src/features/pilot/lib/helm';
import { applyManeuver, deployProbe, disturbProbe, mapClassification, measureTurbidity, protocolCheck, refreshProbe } from '../src/features/wake/lib/protocols';
import { settle, wakeAt, assessBackground, PROBE_SETTLE } from '../src/features/wake/lib/wake';
import { collect, trustText } from '../src/features/samples/model/bottles';
import { blocked } from '../src/features/terrain';
import type { Dive, Point } from '../src/shared/document';

let dive = initialDive();

// 找到一条不撞岩的直航方向
function freePoint(from: Point, dx: number, dy: number): Point {
  const target = { x: from.x + dx, y: from.y + dy };
  for (let k = 1; k <= 8; k++) {
    if (blocked({ x: from.x + (target.x - from.x) * k / 8, y: from.y + (target.y - from.y) * k / 8 })) {
      return { x: from.x - dx, y: from.y - dy };
    }
  }
  return target;
}

function thrust(d: Dive, dx: number, dy: number, throttle: number): Dive {
  const from = d.vehicle.position;
  const target = freePoint(from, dx, dy);
  const r = maneuver(d.vehicle, target, d.time, throttle, true);
  const applied = applyManeuver({ ...d, vehicle: r.vehicle }, from, r.vehicle.position, r.time, throttle);
  return refreshProbe({ ...applied.dive, vehicle: r.vehicle, trail: [...d.trail, r.vehicle.position] });
}

// 1. 初始状态干净：无云团、无探头、三协议因缺少推进历史而被拒
assert.equal(dive.plumes.length, 0);
assert.ok(protocolCheck(dive, 'wait') !== null, '无推进历史时等待协议应被拒');
assert.ok(protocolCheck(dive, 'sprint') !== null, '无推进历史时冲刺协议应被拒');

// 2. 推进产生云团，原地立即测量应为“覆盖不足多解”
dive = thrust(dive, 120, 40, 4);
assert.ok(dive.plumes.length > 0, '高推力推进应沉积沉积物云团');
assert.equal(dive.thrusts[0].throttle, 4);
const freshWake = wakeAt(dive.plumes, dive.vehicle.position, dive.time).wake;
assert.ok(freshWake > 0.02, `刚推进完的取水口应有可测尾迹，实际 ${freshWake}`);
let m = measureTurbidity(dive, 'sprint');
assert.ok(m.reading, '高推力 6s 窗口内冲刺测量应可执行');
assert.equal(m.reading!.verdict, 'ambiguous', '无探头覆盖时只能给出多解判定');
dive = m.dive;

// 3. 尾迹未散时探头布放应被拒
let rejected = deployProbe(dive);
assert.equal(rejected.probe, null, '尾迹高于检测限时探头布放必须被拒');

// 4. 静置后尾迹衰减，可布放探头；再静置完成校准（18 s 校准期会跨过一次回流峰）
dive = settle(dive, 22);
const decayed = wakeAt(dive.plumes, dive.vehicle.position, dive.time).wake;
assert.ok(decayed < freshWake, '云团应随时间扩散衰减');
const placed = deployProbe(dive);
assert.ok(placed.probe, '尾迹回落后应允许布放探头');
dive = placed.dive;
assert.equal(dive.probe!.baseline, null, '探头需要静置校准');

// 4b. 校准期间再次推进，若尾迹扫过探头，校准必须作废重来
const before = dive.probe!.readyAt;
dive = thrust(dive, 70, 20, 4);
const disturbed = disturbProbe(dive);
dive = disturbed.dive;
if (disturbed.reset) assert.ok(dive.probe!.readyAt > before, '校准被尾迹打断后应重新计时');
dive = refreshProbe(settle(dive, PROBE_SETTLE + 1));
assert.ok(dive.probe!.baseline !== null, '静置期满后探头应给出自然基线');

// 5. 探头覆盖区内、尾迹散尽 → 背景可辨
dive = settle(dive, 55);
const clean = assessBackground(dive, dive.vehicle.position, dive.time);
assert.equal(clean.verdict, 'clean', '探头覆盖且尾迹低于检测限应判背景可辨');
assert.equal(clean.covered, true);

// 6. 同一末端位置，高推力再次驶入 → 污染判定且能归因到那次推进
const target = { ...dive.vehicle.position };
dive = thrust(dive, 90, -30, 4);
dive = thrust(dive, target.x - dive.vehicle.position.x, target.y - dive.vehicle.position.y, 4);
const polluted = assessBackground(dive, target, dive.time);
assert.equal(polluted.verdict, 'contaminated', '探头覆盖下尾迹显著应判污染');
assert.ok(polluted.thrustId !== null, '污染读数必须能归因到具体推进编号');
assert.ok(polluted.wake >= polluted.natural * 0.1 || polluted.wake >= 0.02);

// 7. 三种协议在同一点的验收：冲刺污染、等待恢复
const sprint = measureTurbidity(dive, 'sprint');
assert.ok(sprint.reading && sprint.reading.verdict === 'contaminated');
dive = sprint.dive;
dive = refreshProbe(settle(dive, 60));
const wait = measureTurbidity(dive, 'wait');
assert.ok(wait.reading, '等待协议在有推进历史后应可执行');
assert.notEqual(wait.reading!.verdict, 'contaminated', '充分静置后尾迹应降到检测限以下');
dive = wait.dive;

// 8. 封存样本带验收标记与归因
const bottle = collect(dive);
assert.ok(['clean', 'ambiguous', 'contaminated'].includes(bottle.trust));
assert.ok(trustText[bottle.trust].length > 0);
assert.equal(bottle.turbidity > 0, true);

// 9. 海图三态分类：覆盖半径外一定存在多解网格，覆盖内存在可辨网格
const cells = mapClassification(dive);
const kinds = new Set(cells.map(c => c.cls));
assert.ok(kinds.has('ambiguous'), '探头覆盖范围外的网格应标记为覆盖不足多解');
assert.ok(kinds.has('clean'), '探头覆盖且无尾迹的网格应标记为背景可辨');

// 10. 长航次云团数量有上限，保证渲染与判定性能
for (let i = 0; i < 60; i++) dive = thrust(dive, i % 2 ? 60 : -60, 30, 3);
assert.ok(dive.plumes.length <= 240, `云团应受上限约束，实际 ${dive.plumes.length}`);

console.log('sim-test: 10 项断言全部通过');
console.log(`  推进 ${dive.thrusts.length} 次 · 在册云团 ${dive.plumes.length} · 浑浊测量 ${dive.turbidity.length} 次 · 样本 ${dive.samples.length} 瓶`);
console.log(`  探头基线 ${dive.probe?.baseline?.toFixed(3) ?? '未校准'} · 海图网格 ${cells.length} 个（${[...kinds].join(' / ')}）`);
