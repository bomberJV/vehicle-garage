// Full screen: the view fills the screen edge to edge and the rest of the garage page moves into
// panels over it. A drawer at the side holds Inspector, Vehicles, Build, Parts and Saved; on a
// portrait screen (a phone) the same panels open as a bottom sheet from a tab bar. The view
// controls float in a toolbar at the bottom of the view, with the selection tools and motion
// controls above it.
//
// The page's own nodes are moved, not copied: every control keeps its listeners and state, and
// each node goes back to its exact place when full screen ends.
//
// The full-window layout does not depend on the Fullscreen API. Where the browser has the API,
// it also hides the browser's own bars. iPhone Safari has no Fullscreen API for page elements,
// so there the layout stands alone.

// The portrait layout (bottom sheet and tab bar). app.css uses the same media query.
export const SHEET_QUERY = '(max-aspect-ratio: 1/1) and (max-width: 1099px)';
// Screens big enough to open the side drawer by default.
const ROOMY_QUERY = '(min-width: 900px) and (min-height: 521px)';

export const FULL_PANELS = [
  ['inspector', 'Inspector'],
  ['vehicles', 'Vehicles'],
  ['build', 'Build'],
  ['parts', 'Parts'],
  ['saved', 'Saved'],
];

// Where each part of the page goes in full screen, in order: [selector, destination].
export const FULL_LAYOUT = [
  ['#selection-tools', 'dock'],
  ['#mechanism-controls', 'dock'],
  ['.studio-controls', 'toolbar'],
  ['#section-tools', 'toolbar'],
  ['.inspection-legend', 'notes'],
  ['.interaction-hint', 'notes'],
  ['.inspector', 'inspector'],
  ['.collection-picker', 'vehicles'],
  ['#exhibit-facts', 'vehicles'],
  ['.visual-references', 'vehicles'],
  ['details.scope', 'vehicles'],
  ['.appearance-section', 'build'],
  ['.build-plan-panel', 'build'],
  ['#parts-section', 'parts'],
  ['#saved-section', 'saved'],
];

// The sections that decide whether a panel is offered, by the `hidden` state the app sets.
export const PANEL_SOURCES = {
  build: ['.appearance-section', '.build-plan-panel'],
  parts: ['#parts-section'],
  saved: ['#saved-section'],
};

// Move each node into its target, leaving a marker where it was. The returned function puts every
// node back in front of its marker and removes the markers, in reverse order.
export function relocate(doc, moves) {
  const placed = [];
  for (const [node, target] of moves) {
    if (!node?.parentNode || !target) continue;
    const marker = doc.createComment('full-screen');
    node.parentNode.insertBefore(marker, node);
    target.appendChild(node);
    placed.push([node, marker]);
  }
  return () => {
    for (const [node, marker] of placed.reverse()) {
      marker.parentNode?.insertBefore(node, marker);
      marker.remove();
    }
    placed.length = 0;
  };
}

// What Escape does in full screen. A form field or an open dialog keeps the key. A selected part
// is deselected first (the page's Escape shortcut); otherwise Escape leaves full screen.
export function escapeAction({ handled = false, field = false, dialog = false, selected = false } = {}) {
  if (handled || field || dialog) return 'none';
  return selected ? 'deselect' : 'exit';
}

// The panels on offer for the current vehicle, in tab order.
export function availablePanels(hiddenBySource = {}) {
  return FULL_PANELS.map(([id]) => id).filter(id => {
    const sources = PANEL_SOURCES[id];
    return !sources || sources.some(selector => !hiddenBySource[selector]);
  });
}

export function choosePanel(wanted, available) {
  return available.includes(wanted) ? wanted : available[0];
}

export const wantsFullScreen = url => new URL(url).searchParams.get('full') === '1';

// The Fullscreen API on the whole document, standard or prefixed (older iPad Safari). `enabled`
// is false on iPhone Safari, which has the API for video only.
export function fullScreenApi(doc) {
  const root = doc.documentElement;
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  const leave = doc.exitFullscreen || doc.webkitExitFullscreen;
  const allowed = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true;
  return {
    enabled: Boolean(request && leave && allowed),
    element: () => doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null,
    enter: () => request.call(root, { navigationUI: 'hide' }),
    leave: () => leave.call(doc),
    events: ['fullscreenchange', 'webkitfullscreenchange'],
  };
}

function shell(doc) {
  const make = (tag, className, text) => {
    const e = doc.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  const button = (className, text) => {
    const b = make('button', className, text);
    b.type = 'button';
    return b;
  };
  const bar = make('div', 'full-bar');
  const toggle = button('full-panel-toggle', 'Hide panel');
  toggle.setAttribute('aria-controls', 'full-drawer');
  const exit = button('full-exit');
  exit.setAttribute('aria-label', 'Exit full screen');
  exit.setAttribute('aria-keyshortcuts', 'Escape');
  const cross = make('span', '', '×'), more = make('span', 'full-more', ' full screen');
  cross.setAttribute('aria-hidden', 'true');
  exit.append(cross, ' Exit', more);
  bar.append(toggle, exit);

  const dock = make('div', 'full-dock');
  const toolbar = make('div', 'full-toolbar');
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'View controls');
  const notes = make('div', 'full-notes');

  const drawer = make('div', 'full-drawer');
  drawer.id = 'full-drawer';
  const handle = button('full-sheet-toggle');
  handle.setAttribute('aria-label', 'Hide panel');
  handle.setAttribute('aria-controls', 'full-drawer');
  const tabs = make('div', 'full-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Garage panels');
  const panelBox = make('div', 'full-panels');
  const tabFor = {}, panels = {};
  for (const [id, label] of FULL_PANELS) {
    const tab = button('', label);
    tab.id = 'full-tab-' + id;
    tab.dataset.panel = id;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', 'full-panel-' + id);
    const panel = make('div', 'full-panel');
    panel.id = 'full-panel-' + id;
    panel.dataset.panel = id;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    tabs.append(tab);
    panelBox.append(panel);
    tabFor[id] = tab;
    panels[id] = panel;
  }
  drawer.append(handle, tabs, panelBox);
  return { bar, toggle, exit, dock, toolbar, notes, drawer, handle, tabs: tabFor, panels };
}

// Bind the Full screen button. `selected` and `deselect` connect Escape to the page's selection.
export function bindFullScreen({ workbench, button, canvas, selected = () => false, deselect = () => {},
  start = false, win = window, doc = document }) {
  if (!workbench || !button) return null;
  const api = fullScreenApi(doc), html = doc.documentElement;
  const ui = shell(doc);
  const sheetQuery = win.matchMedia(SHEET_QUERY), roomyQuery = win.matchMedia(ROOMY_QUERY);
  const viewport = doc.querySelector('meta[name="viewport"]');
  let active = false, native = false, requested = false, restore = null, scroll = [0, 0], viewportContent = null;
  let open = null, panel = 'inspector';

  const find = selector => workbench.querySelector(selector) || doc.querySelector(selector);
  const sourceHidden = () => Object.fromEntries(Object.values(PANEL_SOURCES).flat()
    .map(selector => [selector, !find(selector) || find(selector).hidden]));
  const observer = new win.MutationObserver(() => syncPanels());

  function syncPanels() {
    const available = availablePanels(sourceHidden());
    for (const [id] of FULL_PANELS) ui.tabs[id].hidden = !available.includes(id);
    showPanel(choosePanel(panel, available), false);
  }
  function showPanel(id, focus) {
    panel = id;
    for (const [key] of FULL_PANELS) {
      const on = key === id;
      ui.tabs[key].setAttribute('aria-selected', String(on));
      ui.tabs[key].tabIndex = on ? 0 : -1;
      ui.panels[key].hidden = !on;
    }
    workbench.dataset.fullPanel = id;
    if (focus) ui.tabs[id].focus({ preventScroll: true });
  }
  function setOpen(value) {
    open = Boolean(value);
    workbench.classList.toggle('full-open', open);
    ui.toggle.textContent = open ? 'Hide panel' : 'Show panel';
    for (const control of [ui.toggle, ui.handle]) control.setAttribute('aria-expanded', String(open));
  }

  function scrollPage([left, top]) {
    // play.css scrolls the page smoothly; a restored position should not animate.
    const behavior = html.style.scrollBehavior;
    html.style.scrollBehavior = 'auto';
    win.scrollTo(left, top);
    html.style.scrollBehavior = behavior;
  }
  function setUrl(on) {
    const url = new URL(win.location.href);
    if (on) url.searchParams.set('full', '1');
    else url.searchParams.delete('full');
    if (url.href !== win.location.href) win.history.replaceState(win.history.state, '', url);
  }
  function lockEscape(on) {
    // Chrome hands a locked Escape to the page in full screen (holding it still leaves), so Escape
    // can deselect a part before it leaves full screen, as it does in the full-window layout.
    try {
      if (on) win.navigator.keyboard?.lock?.(['Escape'])?.catch?.(() => {});
      else win.navigator.keyboard?.unlock?.();
    } catch { /* Keyboard Lock is optional. */ }
  }

  function enter({ useApi = true } = {}) {
    if (active) return;
    active = true;
    // The request must come first, while the click still counts as a user gesture.
    if (useApi && api.enabled && !api.element()) {
      requested = true;
      try { Promise.resolve(api.enter()).catch(() => { requested = false; }); } catch { requested = false; }
    }
    scroll = [win.scrollX, win.scrollY];
    const visual = workbench.querySelector('.visual-column');
    visual.prepend(ui.bar);
    ui.dock.append(ui.toolbar);
    visual.append(ui.dock);
    workbench.append(ui.drawer);
    find('.inspector')?.append(ui.notes);
    const targets = { dock: ui.dock, toolbar: ui.toolbar, notes: ui.notes, ...ui.panels };
    restore = relocate(doc, FULL_LAYOUT.map(([selector, place]) => [find(selector), targets[place]]));
    // The toolbar keeps the bottom edge; the selection tools and motion controls stack above it.
    ui.dock.append(ui.toolbar);
    html.classList.add('garage-full');
    workbench.classList.add('is-full');
    if (viewport) {
      viewportContent = viewport.getAttribute('content');
      // Let the layout reach under the notch and home indicator; app.css pads by the safe areas.
      if (!/viewport-fit/.test(viewportContent || '')) viewport.setAttribute('content', viewportContent + ',viewport-fit=cover');
    }
    setOpen(open ?? roomyQuery.matches);
    for (const selector of Object.values(PANEL_SOURCES).flat()) {
      const source = find(selector);
      if (source) observer.observe(source, { attributes: true, attributeFilter: ['hidden'] });
    }
    syncPanels();
    button.setAttribute('aria-pressed', 'true');
    button.textContent = 'Exit full screen';
    setUrl(true);
    canvas?.focus({ preventScroll: true });
  }
  function exit() {
    if (!active) return;
    active = false;
    observer.disconnect();
    restore?.();
    restore = null;
    for (const part of [ui.bar, ui.dock, ui.drawer, ui.notes]) part.remove();
    workbench.classList.remove('is-full', 'full-open');
    delete workbench.dataset.fullPanel;
    html.classList.remove('garage-full');
    if (viewport && viewportContent !== null) viewport.setAttribute('content', viewportContent);
    button.setAttribute('aria-pressed', 'false');
    button.textContent = 'Full screen';
    setUrl(false);
    scrollPage(scroll);
    button.focus({ preventScroll: true });
    if (native || api.element()) {
      native = false;
      lockEscape(false);
      try {
        Promise.resolve(api.leave()).catch(() => {}).finally(() => scrollPage(scroll));
      } catch { /* Already out. */ }
    }
  }

  // Show a panel. With `reveal`, a closed drawer or sheet opens too.
  function reveal(id, { reveal: show = false } = {}) {
    panel = id;
    if (!active) return;
    if (show && !open) setOpen(true);
    syncPanels();
  }

  button.addEventListener('click', () => (active ? exit() : enter()));
  ui.exit.addEventListener('click', exit);
  for (const control of [ui.toggle, ui.handle]) control.addEventListener('click', () => {
    setOpen(!open);
    if (!open) canvas?.focus({ preventScroll: true });
  });
  for (const [id] of FULL_PANELS) {
    const tab = ui.tabs[id];
    tab.addEventListener('click', () => {
      // On a phone the active tab also closes the sheet, so the view can be completely clear.
      if (open && panel === id && sheetQuery.matches) { setOpen(false); return; }
      showPanel(id, false);
      if (!open) setOpen(true);
    });
    tab.addEventListener('keydown', event => {
      const visible = FULL_PANELS.map(([key]) => key).filter(key => !ui.tabs[key].hidden);
      const index = visible.indexOf(id);
      const next = { ArrowRight: visible[(index + 1) % visible.length], ArrowLeft: visible[(index + visible.length - 1) % visible.length],
        Home: visible[0], End: visible.at(-1) }[event.key];
      if (next) { event.preventDefault(); showPanel(next, true); }
    });
  }
  // Links and buttons that lead to another part of the page open that panel instead.
  workbench.addEventListener('click', event => {
    if (!active) return;
    if (event.target.closest?.('#component-suppliers')) { reveal('parts', { reveal: true }); return; }
    const link = event.target.closest?.('a[href^="#"]');
    const target = link && doc.getElementById(link.getAttribute('href').slice(1));
    const home = target?.closest('.full-panel');
    if (!home) return;
    event.preventDefault();
    reveal(home.dataset.panel, { reveal: true });
    target.scrollIntoView({ block: 'start' });
  }, true);
  doc.addEventListener('keydown', event => {
    if (!active || event.key !== 'Escape') return;
    const action = escapeAction({
      handled: event.defaultPrevented,
      field: Boolean(event.target.closest?.('input,select,textarea,[contenteditable="true"]')),
      dialog: Boolean(doc.querySelector('dialog[open]')),
      selected: selected(),
    });
    if (action === 'none') return;
    event.preventDefault();
    if (action === 'deselect') { deselect(); canvas?.focus({ preventScroll: true }); return; }
    exit();
  });
  for (const type of api.events) doc.addEventListener(type, () => {
    if (api.element()) {
      if (active && !native) { native = true; lockEscape(true); }
      // Full screen ended before the browser's arrived: hand the browser's back too.
      else if (!active && requested) Promise.resolve(api.leave()).catch(() => {});
      requested = false;
      return;
    }
    // Leaving the browser's full screen (Escape or the browser's own control) ends ours too.
    // Only a full screen that was actually entered counts, so a refused request changes nothing.
    if (native) { native = false; if (active) exit(); }
  });

  // A link with full=1 opens straight into the full-window layout. A page cannot ask for the
  // browser's full screen without a click, so the browser's bars stay until the visitor asks.
  if (start) win.requestAnimationFrame(() => enter({ useApi: false }));
  return { enter, exit, reveal, get active() { return active; } };
}
