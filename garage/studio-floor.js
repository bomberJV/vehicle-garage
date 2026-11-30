// The studio floor under a vehicle overview: a 16 m grid and the contact shadow, drawn on the 2D
// canvas behind the vehicle in every path (the full frame, the orbit path and the software depth
// renderer all receive the same `project`).
import {drawStudioContactShadow} from './studio-finish.js';
import {studioTheme} from './studio-theme.js';

// The camera is orthographic: the eye sits at infinity along the unit vector `near` (toward the
// viewer), so near[2] = sin(elevation) alone says which side of the floor plane it looks from.
// Zoom, the framing pan and the floor's height move the picture, not the eye's side, and with no
// perspective divide every grid point projects to a finite pixel: no segment can pass behind
// the camera. Toward eye level the 17 + 17 lines crowd into a band and at eye level collapse onto
// one over-bright line; below it the floor is in front of the vehicle, so a grid drawn behind it
// contradicts the occlusion and the shadow lies on the side facing away. The floor fades out
// over the last FLOOR_FADE of near[2] (about 5.7 degrees) and is not drawn from below. Every
// preset view (side at 0.12 rad is the lowest) sits above the fade.
export const FLOOR_FADE = .1;
export function floorVisibility(near) {
  const t = Math.max(0, Math.min(1, near[2] / FLOOR_FADE));
  return t * t * (3 - 2 * t);
}

// contact: the studio-finish footprint shadow applies; otherwise a soft ellipse.
export function drawStudioFloor(ctx, project, {near, floor, vehicle, length, blueprint, contact}) {
  ctx.strokeStyle = studioTheme()[blueprint ? 'blueprintGrid' : 'grid']; ctx.lineWidth = 1;
  const visible = floorVisibility(near);
  if (!(visible > 0)) return;
  const alpha = ctx.globalAlpha;
  if (visible < 1) ctx.globalAlpha = alpha * visible;
  for (let n = -8; n <= 8; n++) {
    for (const line of [[[n, -8, floor], [n, 8, floor]], [[-8, n, floor], [8, n, floor]]]) {
      const [a, b] = line.map(project); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
  if (contact) {
    drawStudioContactShadow(ctx, project, floor, vehicle);
  } else {
    const center = project([0, 0, floor]), edge = project([1, 0, floor]), radius = Math.max(1, Math.hypot(edge.x - center.x, edge.y - center.y) * length * .46);
    ctx.save(); ctx.translate(center.x, center.y); ctx.scale(1, .23);
    const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius); shadow.addColorStop(0, '#0008'); shadow.addColorStop(1, '#0000');
    ctx.fillStyle = shadow; ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  if (visible < 1) ctx.globalAlpha = alpha;
}
