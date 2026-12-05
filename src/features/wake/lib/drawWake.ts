import type { Dive } from '../../../shared/document';
import { WORLD } from '../../../shared/geometry';
import { mapClassification } from '../lib/protocols';
import { PROBE_REACH, verdictLabel } from '../lib/wake';

const GRID = 48;
const fill: Record<string, string> = {
  clean: 'rgba(126, 226, 190, 0.10)',
  ambiguous: 'rgba(230, 190, 110, 0.10)',
  contaminated: 'rgba(232, 120, 96, 0.14)',
};
const hatch: Record<string, string> = {
  clean: 'rgba(126, 226, 190, 0.32)',
  ambiguous: 'rgba(230, 190, 110, 0.40)',
  contaminated: 'rgba(232, 120, 96, 0.45)',
};

export function paintWake(ctx: CanvasRenderingContext2D, dive: Dive, focusedThrust: number | null) {
  const classes = mapClassification(dive);
  for (const { cell, cls } of classes) {
    const col = cell % Math.ceil(WORLD.width / GRID);
    const row = Math.floor(cell / Math.ceil(WORLD.width / GRID));
    const x = col * GRID, y = row * GRID;
    ctx.fillStyle = fill[cls];
    ctx.fillRect(x, y, GRID, GRID);
    if (cls !== 'clean') {
      ctx.strokeStyle = hatch[cls];
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let s = -GRID; s < GRID * 2; s += 12) {
        ctx.moveTo(x + s, y + GRID);
        ctx.lineTo(x + s + GRID, y);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, GRID, GRID);
      ctx.clip();
      ctx.stroke();
      ctx.restore();
    }
  }

  // 沉积物云团：随时间扩散的暖色雾斑
  for (const p of dive.plumes) {
    const age = dive.time - p.born;
    const radius = 13 + 1.15 * age;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
    const alpha = Math.min(0.34, p.strength * 1.15);
    g.addColorStop(0, `rgba(214, 158, 96, ${alpha})`);
    g.addColorStop(1, 'rgba(214, 158, 96, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // 参考探头与其覆盖半径
  const probe = dive.probe;
  if (probe) {
    const online = probe.baseline !== null;
    ctx.beginPath();
    ctx.arc(probe.position.x, probe.position.y, PROBE_REACH, 0, Math.PI * 2);
    ctx.strokeStyle = online ? 'rgba(140, 240, 208, 0.55)' : 'rgba(140, 200, 208, 0.35)';
    ctx.setLineDash([8, 7]);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(probe.position.x, probe.position.y, online ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = online ? '#8ef0d0' : '#8fc4cc';
    ctx.fill();
    ctx.strokeStyle = '#0d202a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = '11px monospace';
    ctx.fillStyle = online ? '#bff5e2' : '#9fc8cc';
    ctx.fillText(online ? 'P01 在线' : 'P01 校准', probe.position.x + 10, probe.position.y - 9);
  }

  // 浑浊测点，按验收判定着色
  for (const r of dive.turbidity) {
    const color = r.verdict === 'clean' ? '#8ef0d0' : r.verdict === 'contaminated' ? '#f09077' : '#ecc98a';
    ctx.beginPath();
    ctx.arc(r.position.x, r.position.y, 5, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // 推力编号；被日志回看选中的那次高亮
  ctx.font = 'bold 10px monospace';
  for (const t of dive.thrusts) {
    const focused = t.id === focusedThrust;
    if (focused) {
      ctx.beginPath();
      ctx.arc(t.position.x, t.position.y, 13, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffd28a';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = focused ? '#ffd28a' : 'rgba(226, 190, 140, 0.75)';
    ctx.fillText(`T${String(t.id).padStart(2, '0')}`, t.position.x + 7, t.position.y - 7);
  }
}

export function wakeLegend() {
  return [
    { cls: 'trust-clean', text: verdictLabel.clean },
    { cls: 'trust-ambiguous', text: verdictLabel.ambiguous },
    { cls: 'trust-contaminated', text: verdictLabel.contaminated },
  ];
}
