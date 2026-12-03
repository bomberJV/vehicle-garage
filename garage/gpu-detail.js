// The garage's side of the site's graphics-card module (hub #523, spec #537).
//
// On the site, `studioCard` (public/gpu/card.js, a classic script loaded before this one) gives each
// surface its WebGL 2 context, the `?gpu=off` and `?garage=2d` switches and the weak-card pacer.
// Without it (the standalone repository, tests) every function here falls back to the garage's own
// earlier behavior: WebGL 1, no switches, nothing extra.
//
// Two things live here.
//
// 1. The card. `cardContext` opens the garage's WebGL 2 surface through `studioCard.context`. When
//    the module is there but returns null (the card is off, unavailable, or would run in software)
//    the garage draws on the processor, as it always could.
//
// 2. The full-detail rows. Each compromise the 2D drawing made for speed (spec #537) can be taken out
//    on the card, but each one changes the look, so each waits for Brandon's OK. Until then a row is
//    reachable only through a preview switch, remembered for the visit:
//
//      ?garage-full=elevations,pan,zoom,bulbs,light,textile,density     any of them, comma separated
//      ?garage-full=all                                                 every row
//      ?garage-full=off                                                 none (the default)
//
//    A row applies only while the garage's surface is on the card; the processor drawing keeps its
//    compromises.
//
//      elevations  factory elevations at the screen's own density (not the fixed 830 x 388 stretched)
//      pan         panning to a selection draws real frames instead of enlarging a captured image
//      zoom        zooming to a part draws the incoming view live instead of fading frozen images
//      bulbs       headlamp and fog-lamp bulbs, oil-pump sprockets and chain at their full counts
//      light       paint lit per pixel in the fragment shader instead of per corner
//      textile     the SL wind deflector's mesh drawn as a filtered weave instead of a flat tint
//      density     the surface at the device's own density instead of a cap of 2
export const FULL_ROWS = ['elevations', 'pan', 'zoom', 'bulbs', 'light', 'textile', 'density'];

export const SURFACE = 'garage';

export function studio() {
  return typeof studioCard !== 'undefined' ? studioCard : null;
}

// Opens a WebGL surface for the garage. `lost` and `restored` are the module's callbacks for a
// context the browser takes away and gives back. Returns {gl, webgl2}; gl is null when the garage
// should draw on the processor.
export function cardContext(canvas, {smooth = true, name = SURFACE, lost = null, restored = null} = {}) {
  const card = studio();
  if (card) {
    const gl = card.context(canvas, {name, smooth, options: {depth: true}, lost, restored});
    return {gl, webgl2: Boolean(gl)};
  }
  const gl = canvas.getContext('webgl', {alpha: true, depth: true, antialias: smooth, premultipliedAlpha: true});
  return {gl, webgl2: false};
}

// ---- the full-detail rows ----

let rows = null;
function read() {
  const found = new Set();
  try {
    const q = /[?&]garage-full=([^&#]*)/.exec(location.search);
    if (q) sessionStorage.setItem('garage-full', decodeURIComponent(q[1]));
    const raw = (sessionStorage.getItem('garage-full') || '').toLowerCase();
    for (const name of raw.split(',')) {
      if (name === 'all') FULL_ROWS.forEach(row => found.add(row));
      else if (FULL_ROWS.includes(name)) found.add(name);
    }
  } catch { /* no address or storage: the default is none */ }
  return found;
}
export function fullRows() { return rows ??= read(); }
// For tests and for a person trying rows from the console: setFullRows(['pan']) or setFullRows('all').
export function setFullRows(list) {
  rows = new Set(list === 'all' ? FULL_ROWS : list.filter(name => FULL_ROWS.includes(name)));
  return rows;
}

// Whether the garage's own surface is on the card right now (set by the renderer).
const card = {on: false};
export function setCardOn(on) { card.on = Boolean(on); }
export function cardOn() { return card.on; }

// A row is in force when it was asked for and the garage is on the card.
export function fullDetail(row) { return card.on && fullRows().has(row); }
