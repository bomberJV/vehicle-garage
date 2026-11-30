// Frames drawn while a part is dragged.
//
// The camera holds still during a drag (render.js pins it), and the only thing that changes from
// one frame to the next is the dragged part's offset. A full frame would still rebuild and
// re-project every face of the vehicle and send every vertex to the GPU again (about 600,000 on
// the G500) for each pointer move. Instead the drag keeps the face list of its first frame: its
// world-space triangles stay on the GPU with the dragged part's triangles last
// (surface-materials.js, worldGeometry), and each frame sends only the held camera and the part's
// offset since that first frame. Picking and the parts' screen bounds are not kept current while
// the part moves: the renderer draws one full frame when the pointer lets go.
import {origin} from './exploded-layout.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Whether this frame can be drawn on the drag path. `key` describes everything the frame shows
// except the dragged part's position (render.js); a change to any of it starts a new drag scene.
export function canDragFast(r, key) {
  const gl = r.gl;
  return Boolean(key && r.drag?.move && r.drag.moved && r.drag.key && (r.drag.camera || r.lastCamera) &&
    gl && !gl.isContextLost?.() && r.checkedDepthContext === gl && r.depthBufferBits >= 24 &&
    r.canvas?.dataset?.renderer === 'webgl-depth' && !r.sectionPlane && !r.focusPan && !r.focusTransition &&
    !r.motion && !r.returnMotion);
}

// Whether the drag scene still describes this frame, so the face list need not be rebuilt.
export function dragSceneHolds(r, key) {
  const scene = r.dragScene;
  return Boolean(scene && scene.key === key && scene.part === r.drag?.key && scene.faces === r.faces);
}

// The held camera, exactly as the full frame holds it during a drag, and the dragged part's
// offset from where the scene's face list has it. x = (w/2 + right·p·scale - cx)·ratio + w/2 and
// y = (h·.65 + down·p·scale - cy)·ratio + top + usable/2, as the full frame's align().
export function dragFrame(r, {key, w, h, rect, right, down, near, scale}) {
  const part = r.drag.key;
  if (!dragSceneHolds(r, key)) {
    const hold = r.placementFrame;
    const keep = hold && r.partPositions?.size && hold.angle === r.angle && hold.elevation === r.elevation &&
      hold.zoom === r.zoom && hold.width === w && hold.height === h;
    if (hold && !keep) r.placementFrame = null;
    const pinned = keep ? hold.fit : (r.drag.camera ??= r.lastCamera);
    const top = r.canvas.clientWidth > 0 && rect.height >= 360 ? 68 : 13, bottom = 35, usable = Math.max(1, h - top - bottom);
    const k = scale * pinned.ratio;
    r.placementArea = {left: 6, right: w - 6, top: top + 2, bottom: h - bottom - 2};
    r.dragScene = {
      key, part, faces: r.faces, base: r.partPositions?.get(part) || origin, camera: pinned, pixelScale: k,
      transform: {
        X: right.map(v => v * k), X3: (w / 2 - pinned.cx) * pinned.ratio + w / 2,
        Y: down.map(v => v * k), Y3: (h * .65 - pinned.cy) * pinned.ratio + top + usable / 2,
        N: [near[0], near[1], near[2]]
      }
    };
  }
  const {transform, base, camera, pixelScale} = r.dragScene, {X, X3, Y, Y3, N} = transform;
  const now = r.partPositions?.get(part) || origin;
  r.dragMotion = {key: part, offset: now.map((v, i) => v - base[i])};
  r.lastCamera = camera; r.pixelScale = pixelScale; r.hitFacesStale = true;
  const project = p => ({x: dot(X, p) + X3, y: dot(Y, p) + Y3, depth: dot(N, p)});
  return {project, transform};
}
