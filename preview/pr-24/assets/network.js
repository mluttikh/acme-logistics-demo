(function () {
const __m_gestures = (() => {
"use strict";

// Zooming with the hand, the same in the Connections picture, the Map and the Network (and in the website's
// bundles of the last two): Ctrl or ⌘ and the wheel, a pinch on a trackpad (browsers send it as Ctrl and the
// wheel; Safari as gesture events) and two fingers on a touch screen. The wheel alone scrolls the page, as
// everywhere. Buttons always do the same: a pinch needs an alternative with one finger (WCAG 2.5.1).

/** How much one turn of the wheel zooms: a trackpad's small steps count more than a mouse's notch, which is 22%. */
function wheelFactor({ deltaY, deltaMode = 0 }) {
  const by = deltaY * (deltaMode ? 16 : 1) * 0.01;
  return Math.exp(-Math.max(-0.2, Math.min(0.2, by)));
}

/** Call zoom(factor, x, y) for each gesture on `el`, with the place in it the fingers or pointer are at. began():
 * two fingers are down, so a drag that the first one started is none. */
function zoomGestures(el, zoom, began = () => {}) {
  const at = (x, y) => { const r = el.getBoundingClientRect(); return [x - r.left, y - r.top]; };
  el.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoom(wheelFactor(e), ...at(e.clientX, e.clientY));
  }, { passive: false });
  let apart = 0, scale = 1;
  const fingers = (e) => {
    const [a, b] = e.touches;
    return { d: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
  };
  el.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 2) { apart = 0; return; }
    e.preventDefault();
    apart = fingers(e).d;
    began();
  }, { passive: false });
  el.addEventListener("touchmove", (e) => {
    if (!apart || e.touches.length !== 2) return;
    e.preventDefault();
    const { d, x, y } = fingers(e);
    zoom(d / apart, ...at(x, y));
    apart = d;
  }, { passive: false });
  for (const ev of ["touchend", "touchcancel"]) el.addEventListener(ev, (e) => { if (e.touches.length < 2) apart = 0; });
  // Safari on a Mac. On an iPhone these come with the touches above, which then do the work.
  el.addEventListener("gesturestart", (e) => { e.preventDefault(); scale = 1; });
  el.addEventListener("gesturechange", (e) => {
    e.preventDefault();
    if (!apart) zoom(e.scale / scale, ...at(e.clientX, e.clientY));
    scale = e.scale;
  });
}

return { wheelFactor, zoomGestures };
})();
const __m_network = (() => {
"use strict";

// The Network: every term and class as a dot, linked as they are connected, laid out once (at build time
// for the website) so that modules form clusters. It is for health, not for navigation: what stands
// alone, what is still a draft, what has no definition, what changed lately (the report's "module map";
// finding and reading are the tree, the page and Lens). Opt-in: site.network.
//
//   networkGraph(V, O, {edgesOf, dates})  the dots and links (edgesOf: lens.js's, the same connections as
//                                 the Connections picture): {names, keys, kind, module, status, flags,
//                                 changed, modules, edges (Uint32Array of pairs), degree}
//   networkLayout(graph)          positions: Float32Array [x0, y0, x1, y1, …], ForceAtlas2, deterministic;
//                                 what isn't linked to the main picture packed under it (packApart)
//   networkPieces(graph)          {piece: Int32Array, main}: which linked piece each dot is in, and the largest
//   networkColours(graph, mode)   {category: Uint8Array, counts}: NETWORK_MODES
//   networkData(graph, urls)      what the website keeps: the graph with page addresses, positions rounded
//
// Pure, without the DOM and without imports (the website's network.js bundle stays small): the site build
// runs it in V8; networkview.js draws it.

const ALONE = 1, NO_DEFINITION = 2, DRAFT = 4;
const COLLATOR = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const NETWORK_MODES = {
  health: { name: "What needs attention", categories: ["Connected and defined", "No definition", "On its own (no connections)"] },
  status: { name: "Status", categories: ["Approved", "Draft", "Other"] },
  module: { name: "Module", categories: [] }, // one per module: graph.modules
  changed: { name: "Last changed", categories: ["In the last 30 days", "In the last year", "Longer ago", "Not known"] },
};

/** The dots (terms and classes, by module and name) and the links between them (each pair once). */
function networkGraph(V, O, { edgesOf, dates = null, lang = V.s.defaultLanguage } = {}) {
  const g = { names: [], keys: [], kind: [], module: [], status: [], flags: [], changed: [], modules: [] };
  const moduleIndex = new Map();
  const moduleOf = (id) => {
    if (!moduleIndex.has(id)) {
      const m = V.s.modules.find((x) => x.id === id);
      moduleIndex.set(id, g.modules.length);
      g.modules.push({ id: id || "", title: m ? m.title || m.id : "Not in a module" });
    }
    return moduleIndex.get(id);
  };
  for (const m of V.s.modules) moduleOf(m.id);
  const records = [];
  for (const t of V.terms.values()) records.push(["t", t, t.labels[lang] || V.label(t.iri)]);
  for (const c of O.items.values()) if (c.kind === "class") records.push(["c", c, c.labels?.[lang] || O.name(c.iri)]);
  // By module, then name: the same order on every build.
  records.sort((a, b) => (moduleOf(a[1].module) - moduleOf(b[1].module)) || COLLATOR.compare(a[2], b[2]) || (a[1].iri < b[1].iri ? -1 : 1));
  const at = new Map();
  for (const [kind, r, name] of records) {
    at.set(r.iri, g.keys.length);
    g.names.push(name); g.keys.push(r.iri); g.kind.push(kind); g.module.push(moduleOf(r.module));
    g.status.push(r.status || ""); g.changed.push((dates && dates[r.iri]) || "");
    g.flags.push((r.definition ? 0 : NO_DEFINITION) | (r.status && r.status !== "approved" ? DRAFT : 0));
  }
  const pairs = new Set(), edges = [];
  const degree = new Uint32Array(g.keys.length);
  for (let i = 0; i < g.keys.length; i++) {
    for (const e of edgesOf(V, O, g.keys[i])) {
      const a = at.get(e.from), b = at.get(e.to);
      if (a === undefined || b === undefined || a === b) continue;
      const id = a < b ? a * 1e6 + b : b * 1e6 + a;
      if (pairs.has(id)) continue;
      pairs.add(id);
      edges.push(a, b);
      degree[a]++; degree[b]++;
    }
  }
  for (let i = 0; i < degree.length; i++) if (!degree[i]) g.flags[i] |= ALONE;
  g.edges = Uint32Array.from(edges);
  g.degree = degree;
  return g;
}

/** A small, seeded random number generator (mulberry32): the same layout on every build. */
function random(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * ForceAtlas2 (Jacomy et al. 2014): dots repel by degree (Barnes–Hut, so n log n), links pull, gravity
 * keeps what stands alone near; adaptive speed per dot. Each module starts as a cloud on a circle, so the
 * modules end up as clusters. `iterations`: fewer for big graphs (the budget is the build's time).
 */
function networkLayout(graph, { iterations = 0, seed = 1 } = {}) {
  const n = graph.keys.length, E = graph.edges, deg = graph.degree;
  const pos = new Float64Array(2 * n);
  if (!n) return new Float32Array(0);
  const rand = random(seed);
  const M = Math.max(1, graph.modules.length);
  const R = Math.sqrt(n) * 12;
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * graph.module[i]) / M, spread = R * 0.45;
    pos[2 * i] = (M > 1 ? Math.cos(a) * R : 0) + (rand() - 0.5) * spread;
    pos[2 * i + 1] = (M > 1 ? Math.sin(a) * R : 0) + (rand() - 0.5) * spread;
  }
  const its = iterations || (n < 2000 ? 300 : n < 10000 ? 150 : 80);
  const kr = 10, kg = 1, theta = 1.2;
  const mass = new Float64Array(n);
  for (let i = 0; i < n; i++) mass[i] = deg[i] + 1;
  const force = new Float64Array(2 * n), prev = new Float64Array(2 * n);
  let speed = 1;
  // The quadtree, in flat arrays: per cell its bounds' centre and size, mass and centre of mass, children.
  const cap = 4 * n + 8;
  const cx = new Float64Array(cap), cy = new Float64Array(cap), size = new Float64Array(cap);
  const cm = new Float64Array(cap), mx = new Float64Array(cap), my = new Float64Array(cap);
  const child = new Int32Array(4 * cap), body = new Int32Array(cap);
  for (let it = 0; it < its; it++) {
    // Build the tree.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { const x = pos[2 * i], y = pos[2 * i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    let cells = 1;
    cx[0] = (x0 + x1) / 2; cy[0] = (y0 + y1) / 2; size[0] = Math.max(x1 - x0, y1 - y0, 1) / 2 + 1;
    cm[0] = 0; mx[0] = 0; my[0] = 0; body[0] = -1; child.fill(-1, 0, 4);
    // body: -1 an empty leaf, >= 0 a leaf with that dot (and any on the same spot), -2 a split cell.
    const leaf = (c, q, j) => {
      const nc = cells++, h = size[c] / 2;
      cx[nc] = cx[c] + (q & 1 ? h : -h); cy[nc] = cy[c] + (q & 2 ? h : -h); size[nc] = h;
      cm[nc] = mass[j]; mx[nc] = pos[2 * j]; my[nc] = pos[2 * j + 1]; body[nc] = j; child.fill(-1, 4 * nc, 4 * nc + 4);
      child[4 * c + q] = nc;
    };
    const quadrant = (c, x, y) => (x >= cx[c] ? 1 : 0) + (y >= cy[c] ? 2 : 0);
    for (let i = 0; i < n; i++) {
      const x = pos[2 * i], y = pos[2 * i + 1], w = mass[i];
      for (let c = 0, depth = 0; ; depth++) {
        if (body[c] === -1) { body[c] = i; cm[c] = w; mx[c] = x; my[c] = y; break; }
        if (body[c] >= 0) {
          const j = body[c];
          if (depth > 40 || cells + 2 >= cap || (pos[2 * j] === x && pos[2 * j + 1] === y)) {
            mx[c] = (mx[c] * cm[c] + x * w) / (cm[c] + w); my[c] = (my[c] * cm[c] + y * w) / (cm[c] + w); cm[c] += w;
            break; // on the same spot: they share the leaf
          }
          body[c] = -2;
          leaf(c, quadrant(c, pos[2 * j], pos[2 * j + 1]), j);
        }
        mx[c] = (mx[c] * cm[c] + x * w) / (cm[c] + w); my[c] = (my[c] * cm[c] + y * w) / (cm[c] + w); cm[c] += w;
        const q = quadrant(c, x, y), k = child[4 * c + q];
        if (k === -1) { leaf(c, q, i); break; }
        c = k;
      }
    }
    // Repulsion (by the tree) and gravity.
    force.fill(0);
    const stack = new Int32Array(cells + 8);
    for (let i = 0; i < n; i++) {
      const x = pos[2 * i], y = pos[2 * i + 1], w = mass[i];
      let fx = 0, fy = 0, top = 0;
      stack[top++] = 0;
      while (top) {
        const c = stack[--top];
        if (!cm[c]) continue;
        const dx = x - mx[c], dy = y - my[c];
        const d2 = dx * dx + dy * dy;
        if (body[c] >= 0 || (2 * size[c]) * (2 * size[c]) < theta * theta * d2) {
          if (body[c] === i) continue;
          if (d2 > 1e-9) { const f = (kr * w * cm[c]) / d2; fx += dx * f; fy += dy * f; }
          continue;
        }
        for (let q = 0; q < 4; q++) { const k = child[4 * c + q]; if (k >= 0) stack[top++] = k; }
      }
      const d = Math.sqrt(x * x + y * y) || 1;
      fx -= (kg * w * x) / d; fy -= (kg * w * y) / d;
      force[2 * i] = fx; force[2 * i + 1] = fy;
    }
    // Attraction along the links.
    for (let e = 0; e < E.length; e += 2) {
      const a = E[e], b = E[e + 1];
      const dx = pos[2 * b] - pos[2 * a], dy = pos[2 * b + 1] - pos[2 * a + 1];
      force[2 * a] += dx; force[2 * a + 1] += dy; force[2 * b] -= dx; force[2 * b + 1] -= dy;
    }
    // Adaptive speed: swinging (a dot changing direction) against traction (going one way).
    let swing = 0, traction = 0;
    for (let i = 0; i < n; i++) {
      const sx = force[2 * i] - prev[2 * i], sy = force[2 * i + 1] - prev[2 * i + 1];
      const tx = force[2 * i] + prev[2 * i], ty = force[2 * i + 1] + prev[2 * i + 1];
      swing += mass[i] * Math.sqrt(sx * sx + sy * sy);
      traction += 0.5 * mass[i] * Math.sqrt(tx * tx + ty * ty);
    }
    const target = traction > 0 ? (traction / Math.max(swing, 1e-9)) * 1 : speed;
    speed += Math.min(target - speed, 0.5 * speed);
    for (let i = 0; i < n; i++) {
      const sx = force[2 * i] - prev[2 * i], sy = force[2 * i + 1] - prev[2 * i + 1];
      const s = Math.sqrt(sx * sx + sy * sy);
      const f = Math.min(0.1 * speed / (1 + Math.sqrt(speed * s)), 10 / (Math.sqrt(force[2 * i] ** 2 + force[2 * i + 1] ** 2) || 1));
      pos[2 * i] += force[2 * i] * f; pos[2 * i + 1] += force[2 * i + 1] * f;
      prev[2 * i] = force[2 * i]; prev[2 * i + 1] = force[2 * i + 1];
    }
  }
  packApart(graph, pos);
  return Float32Array.from(pos);
}

/** Which piece each dot is in (dots linked to each other, directly or through others), and the largest
 *  piece (-1 when no piece has two dots). */
function networkPieces(graph) {
  const n = graph.names.length, E = graph.edges;
  const up = Int32Array.from({ length: n }, (_, i) => i);
  const root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let e = 0; e < E.length; e += 2) { const a = root(E[e]), b = root(E[e + 1]); if (a !== b) up[Math.max(a, b)] = Math.min(a, b); }
  const piece = new Int32Array(n), size = new Map();
  for (let i = 0; i < n; i++) { piece[i] = root(i); size.set(piece[i], (size.get(piece[i]) || 0) + 1); }
  let main = -1, most = 1;
  for (const [p, k] of size) if (k > most || (k === most && main >= 0 && p < main)) { main = p; most = k; }
  return { piece, main };
}

/**
 * What isn't linked to the main picture goes close under it, in rows: the pieces of a few linked dots first
 * (each keeps its shape), then the dots on their own. Nothing holds those in the layout, so the forces push
 * them far out, and fitting the view to them left most of it empty.
 */
function packApart(graph, pos) {
  const n = graph.names.length;
  const { piece, main } = networkPieces(graph);
  const pieces = new Map();
  for (let i = 0; i < n; i++) if (piece[i] !== main) (pieces.get(piece[i]) || pieces.set(piece[i], []).get(piece[i])).push(i);
  if (!pieces.size) return;
  const box = (dots) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of dots) { const x = pos[2 * i], y = pos[2 * i + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { x0, y0, x1, y1 };
  };
  const mainDots = [];
  for (let i = 0; i < n; i++) if (piece[i] === main) mainDots.push(i);
  const m = mainDots.length ? box(mainDots) : { x0: 0, y0: 0, x1: 0, y1: 0 };
  // The space between dots in the main picture (its middle link length), so that the rows look like a part of it.
  const lengths = [];
  for (let e = 0; e < graph.edges.length; e += 2) {
    const a = graph.edges[e], b = graph.edges[e + 1];
    if (piece[a] === main) lengths.push(Math.hypot(pos[2 * a] - pos[2 * b], pos[2 * a + 1] - pos[2 * b + 1]));
  }
  lengths.sort((a, b) => a - b);
  const step = lengths.length ? Math.max(lengths[lengths.length >> 1], 1) : 40;
  const width = Math.max(m.x1 - m.x0, 12 * step);
  // Bigger pieces first; the dots on their own in the graph's order (by module, then name).
  const list = [...pieces.values()].sort((a, b) => b.length - a.length || a[0] - b[0]);
  let x = m.x0, y = mainDots.length ? m.y1 + 2 * step : 0, row = 0;
  for (const dots of list) {
    const b = box(dots);
    // A name is drawn to the right of its dot: room for it.
    const w = b.x1 - b.x0 + 3 * step, h = Math.max(b.y1 - b.y0 + step, 0.6 * step);
    if (x > m.x0 && x + w > m.x0 + width) { x = m.x0; y += row; row = 0; }
    for (const i of dots) { pos[2 * i] += x - b.x0; pos[2 * i + 1] += y - b.y0; }
    x += w; row = Math.max(row, h);
  }
}

/** Each dot's colour category for `mode` (NETWORK_MODES), and how many there are of each. */
function networkColours(graph, mode = "health", { today = new Date().toISOString().slice(0, 10) } = {}) {
  const n = graph.names.length;
  const category = new Uint8Array(n);
  const nCats = mode === "module" ? graph.modules.length : NETWORK_MODES[mode].categories.length;
  const counts = new Array(nCats).fill(0);
  const day = (s) => Date.parse(s + "T00:00:00Z") / 864e5;
  const now = day(today);
  for (let i = 0; i < n; i++) {
    const f = graph.flags[i];
    let c = 0;
    if (mode === "health") c = f & ALONE ? 2 : f & NO_DEFINITION ? 1 : 0;
    else if (mode === "status") c = graph.status[i] === "approved" ? 0 : f & DRAFT ? 1 : 2;
    else if (mode === "module") c = graph.module[i];
    else if (mode === "changed") { const d = graph.changed[i] ? now - day(graph.changed[i]) : NaN; c = isNaN(d) ? 3 : d <= 30 ? 0 : d <= 365 ? 1 : 2; }
    category[i] = c;
    counts[c]++;
  }
  return { category, counts };
}

/** What the website keeps: page addresses instead of keys, positions rounded (a smaller, stable file). */
function networkData(graph, positions, urls = {}) {
  const { keys, degree, edges, ...rest } = graph;
  return { ...rest, urls: keys.map((k) => urls[k] || ""), edges: [...edges], xy: [...positions].map((v) => Math.round(v * 10) / 10) };
}

return { ALONE, NETWORK_MODES, networkGraph, networkLayout, networkPieces, networkColours, networkData };
})();
const __m_networkview = (() => {
"use strict";
const { zoomGestures } = __m_gestures;
const { networkColours, NETWORK_MODES, ALONE, NO_DEFINITION, DRAFT, networkPieces } = __m_network;
// The Network on screen: network.js's dots and links drawn with WebGL (one draw call for the links, one
// for the dots; moving around only changes the camera), a 2D canvas over it for names and the selection,
// and a 2D canvas alone where WebGL isn't there. The website's network.html uses it.
//
// - Drag to move, Ctrl or ⌘ and the wheel (or a pinch) to zoom, or the − and + buttons; Fit shows it all.
// - Hover a dot for its name; click it to select it: its links stand out and what it is shows below, with
//   a link to its page. Double-click opens its page.
// - Colour by what needs attention, status, module or last change; the legend counts each colour, and
//   pressing an entry picks those dots out.
// - Keyboard (browse, then commit): the picture is one stop for Tab. With nothing selected, Enter selects
//   the most connected dot; then Right and Left go through its connections one by one (each said in words
//   in an aria-live region), Enter goes to the one said, Escape goes back; + and − zoom; Home shows all.
// - It is never the only way: under it, what needs attention is listed in words, each linked to its page.



const CATEGORY_COLOURS = {
  health: ["--good", "--warn", "--bad"],
  status: ["--good", "--warn", "--muted"],
  changed: ["--accent", "--good", "--muted", "--line"],
};
// For "module": as many colours as modules, around the colour wheel, at the lightness of the theme's.
const MODULE_HUES = [215, 145, 35, 285, 0, 185, 95, 320, 255, 60];

/**
 * The network of `graph` (network.js networkGraph, or the website's networkData) at `xy` (networkLayout),
 * as an element. options: href(i) (its page, or null), open(i) (go to its page; default: follow href),
 * today, noun ("terms and classes").
 */
function networkView(graph, xy, { href = () => null, open = null, today = new Date().toISOString().slice(0, 10), noun = "terms and classes" } = {}) {
  const n = graph.names.length;
  const E = graph.edges;
  const degree = new Uint32Array(n);
  const neighbours = Array.from({ length: n }, () => []);
  for (let e = 0; e < E.length; e += 2) { const a = E[e], b = E[e + 1]; degree[a]++; degree[b]++; neighbours[a].push(b); neighbours[b].push(a); }
  for (const list of neighbours) list.sort((a, b) => degree[b] - degree[a] || (graph.names[a] < graph.names[b] ? -1 : 1));
  // What isn't linked to the main picture: the layout put it in rows under it (network.js packApart).
  const { piece, main } = networkPieces(graph);
  const apart = main < 0 ? [] : [...piece.keys()].filter((i) => piece[i] !== main);
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v);
    for (const k of kids) if (k !== null && k !== undefined) e.append(k);
    return e;
  };
  const openPage = (i) => { if (open) open(i); else if (href(i)) location.href = href(i); };

  // -- the page around it -------------------------------------------------------------------------
  const modes = Object.keys(NETWORK_MODES).filter((m) => (m !== "changed" || graph.changed.some(Boolean)) && (m !== "module" || graph.modules.length > 1));
  let mode = modes[0];
  let colours = networkColours(graph, mode, { today });
  const picked = new Set();
  const root = el("section", { class: "net" });
  const select = el("select", { class: "map-mode", "aria-label": "Colour by" }, ...modes.map((m) => el("option", { value: m }, NETWORK_MODES[m].name)));
  const find = el("input", { type: "search", class: "map-find", placeholder: "Find in the network", "aria-label": "Find in the network", autocomplete: "off", "data-lpignore": "true", "data-1p-ignore": "", "data-bwignore": "", "data-form-type": "other" }); // no password manager's icon
  const found = el("span", { class: "map-found muted small", "aria-live": "polite" });
  const zoomOut = el("button", { type: "button", class: "lens-chip", "aria-label": "Zoom out" }, "−");
  const fitBtn = el("button", { type: "button", class: "lens-chip" }, "Fit");
  const zoomIn = el("button", { type: "button", class: "lens-chip", "aria-label": "Zoom in" }, "+");
  const legend = el("ul", { class: "map-legend", "aria-label": "Colours" });
  const glCanvas = el("canvas", { class: "map-gl", "aria-hidden": "true" });
  const textCanvas = el("canvas", { class: "map-text", tabindex: "0", role: "application", "aria-roledescription": "network",
    "aria-label": `Network of the ${noun}. Enter selects the most connected one; then right and left go through its connections, Enter goes to the one said, Escape goes back.` });
  const tip = el("div", { class: "map-tip", hidden: "" });
  const stage = el("div", { class: "map-stage net-stage" }, glCanvas, textCanvas, tip);
  const status = el("p", { class: "map-status", "aria-live": "polite" });
  const info = el("div", { class: "map-detail" });
  const words = el("div", { class: "net-words" });
  root.append(el("div", { class: "map-tools" }, el("label", { class: "small" }, "Colour by ", select), find, found, el("span", { class: "lens-spacer" }), zoomOut, fitBtn, zoomIn),
    legend, stage, status, info, words);

  // -- colours ------------------------------------------------------------------------------------
  let palette = null;
  function readColours() {
    const css = getComputedStyle(root);
    const ctx = document.createElement("canvas").getContext("2d");
    const rgb = (value, fallback) => {
      ctx.fillStyle = fallback;
      ctx.fillStyle = value || fallback;
      const s = ctx.fillStyle;
      if (s.startsWith("#")) return [1, 3, 5].map((j) => parseInt(s.slice(j, j + 2), 16));
      return s.match(/[\d.]+/g).slice(0, 3).map(Number);
    };
    const v = (name, fallback) => rgb(css.getPropertyValue(name).trim(), fallback);
    const card = v("--card", "#ffffff"), ink = v("--ink", "#1f2328"), muted = v("--muted", "#6b7280");
    const dark = card[0] + card[1] + card[2] < 384;
    const categories = mode === "module"
      ? graph.modules.map((_, j) => rgb(`hsl(${MODULE_HUES[j % MODULE_HUES.length]} ${j < MODULE_HUES.length ? 60 : 35}% ${dark ? 62 : 42}%)`, "#888"))
      : CATEGORY_COLOURS[mode].map((name) => v(name, "#888888"));
    palette = { card, ink, muted, categories };
  }
  const mix = (a, b, t) => a.map((x, j) => Math.round(x * (1 - t) + b[j] * t));
  const fill = (i) => {
    const c = colours.category[i];
    return picked.size && !picked.has(c) ? mix(palette.categories[c], palette.card, 0.85) : palette.categories[c];
  };
  const css = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
  function renderLegend() {
    const names = mode === "module" ? graph.modules.map((m) => m.title) : NETWORK_MODES[mode].categories;
    legend.replaceChildren(...names.map((name, c) => {
      if (!colours.counts[c]) return null;
      const b = el("button", { type: "button", class: "map-key", "aria-pressed": String(picked.has(c)) },
        el("span", { class: "map-swatch", style: `background:${css(palette.categories[c])}` }), ` ${name} `, el("span", { class: "muted" }, String(colours.counts[c])));
      b.addEventListener("click", () => { picked.has(c) ? picked.delete(c) : picked.add(c); b.setAttribute("aria-pressed", String(picked.has(c))); uploadColours(); draw(); });
      return el("li", {}, b);
    }).filter(Boolean));
  }
  select.addEventListener("change", () => {
    mode = select.value; picked.clear();
    colours = networkColours(graph, mode, { today });
    readColours(); renderLegend(); uploadColours(); draw();
    status.textContent = `Coloured by ${NETWORK_MODES[mode].name.toLowerCase()}.`;
  });

  // -- the camera: world (layout units) to CSS pixels -----------------------------------------------
  let W = 0, H = 0, dpr = 1;
  let view = { x: 0, y: 0, k: 1 }; // the world point at the centre, and pixels per unit
  let fitted = false;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { const x = xy[2 * i], y = xy[2 * i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!n) { x0 = y0 = -1; x1 = y1 = 1; }
  // All of it in view, with room on the right for the names (they are drawn to the right of the dots).
  const fitView = () => {
    const k = Math.max(Math.min((W - 150) / Math.max(x1 - x0, 1), (H - 40) / Math.max(y1 - y0, 1)), 1e-3);
    return { x: (x0 + x1) / 2 + 55 / k, y: (y0 + y1) / 2, k };
  };
  const sx = (x) => (x - view.x) * view.k + W / 2, sy = (y) => (y - view.y) * view.k + H / 2;
  const zoomAt = (f, px = W / 2, py = H / 2) => {
    const k = Math.max(fitView().k / 2, Math.min(view.k * f, 400));
    const wx = view.x + (px - W / 2) / view.k, wy = view.y + (py - H / 2) / view.k;
    view = { x: wx - (px - W / 2) / k, y: wy - (py - H / 2) / k, k };
    tip.hidden = true;
    draw();
  };
  // Dots: bigger with more connections, smaller when many share the screen, a little bigger zoomed in.
  const radius = (i) => {
    const crowd = Math.min(1, Math.sqrt((W * H) / (Math.max(n, 1) * 70)));
    return Math.max(1.2, Math.min(2 + Math.sqrt(degree[i]) * 0.9, 9) * crowd * Math.max(1, Math.min(2.5 / crowd, Math.sqrt(view.k / (fitView().k || 1)))));
  };

  // Which dot is at a point: a grid over the world, for hover and click.
  const cell = Math.max((x1 - x0), (y1 - y0), 1) / Math.max(8, Math.sqrt(n));
  const grid = new Map();
  for (let i = 0; i < n; i++) {
    const id = `${Math.floor(xy[2 * i] / cell)},${Math.floor(xy[2 * i + 1] / cell)}`;
    (grid.get(id) || grid.set(id, []).get(id)).push(i);
  }
  function at(px, py) {
    const wx = view.x + (px - W / 2) / view.k, wy = view.y + (py - H / 2) / view.k;
    const reach = Math.max(10 / view.k, 0), r = Math.ceil(reach / cell);
    const gx = Math.floor(wx / cell), gy = Math.floor(wy / cell);
    let best = -1, bestD = Infinity;
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      for (const i of grid.get(`${gx + dx},${gy + dy}`) || []) {
        const d = Math.hypot(sx(xy[2 * i]) - px, sy(xy[2 * i + 1]) - py);
        if (d < Math.max(radius(i) + 4, 8) && d < bestD) { best = i; bestD = d; }
      }
    }
    return best;
  }

  // -- drawing --------------------------------------------------------------------------------------
  let gl = null, glState = null;
  try {
    gl = typeof WebGL2RenderingContext !== "undefined" ? glCanvas.getContext("webgl2", { antialias: true, premultipliedAlpha: false }) : null;
    if (gl) glState = setupGl(gl, xy, E, n);
  } catch { gl = null; glState = null; }
  const ctx2d = gl ? null : glCanvas.getContext("2d");
  function uploadColours() {
    if (!glState) return;
    const data = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { const c = fill(i); data[4 * i] = c[0]; data[4 * i + 1] = c[1]; data[4 * i + 2] = c[2]; data[4 * i + 3] = 255; }
    gl.bindBuffer(gl.ARRAY_BUFFER, glState.colour);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const s = new Float32Array(n);
    for (let i = 0; i < n; i++) s[i] = radius(i);
    gl.bindBuffer(gl.ARRAY_BUFFER, glState.size);
    gl.bufferData(gl.ARRAY_BUFFER, s, gl.DYNAMIC_DRAW);
    lastSizeK = view.k;
  }
  let lastSizeK = 0;
  let frame = 0;
  const draw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; paint(); }); };
  function paint() {
    if (!palette || !W) return;
    if (glState) {
      if (Math.abs(view.k / lastSizeK - 1) > 0.05) uploadColours(); // dots grow a little as you zoom in
      gl.viewport(0, 0, glCanvas.width, glCanvas.height);
      gl.clearColor(palette.card[0] / 255, palette.card[1] / 255, palette.card[2] / 255, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      const u = [view.x, view.y, view.k, 0];
      gl.useProgram(glState.lines.program);
      gl.uniform4fv(glState.lines.uView, u); gl.uniform2f(glState.lines.uSize, W, H);
      gl.uniform4f(glState.lines.uColour, palette.muted[0] / 255, palette.muted[1] / 255, palette.muted[2] / 255, picked.size || selected >= 0 ? 0.12 : 0.3);
      gl.bindVertexArray(glState.lines.vao);
      gl.drawArrays(gl.LINES, 0, E.length);
      gl.useProgram(glState.dots.program);
      gl.uniform4fv(glState.dots.uView, u); gl.uniform2f(glState.dots.uSize, W, H); gl.uniform1f(glState.dots.uDpr, dpr);
      gl.bindVertexArray(glState.dots.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.bindVertexArray(null);
    } else {
      const c = ctx2d;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = css(palette.card); c.fillRect(0, 0, W, H);
      c.strokeStyle = `rgba(${palette.muted.join(",")},${picked.size || selected >= 0 ? 0.12 : 0.3})`; c.lineWidth = 1;
      c.beginPath();
      for (let e = 0; e < E.length; e += 2) { c.moveTo(sx(xy[2 * E[e]]), sy(xy[2 * E[e] + 1])); c.lineTo(sx(xy[2 * E[e + 1]]), sy(xy[2 * E[e + 1] + 1])); }
      c.stroke();
      for (let i = 0; i < n; i++) {
        const x = sx(xy[2 * i]), y = sy(xy[2 * i + 1]);
        if (x < -10 || y < -10 || x > W + 10 || y > H + 10) continue;
        c.fillStyle = css(fill(i)); c.beginPath(); c.arc(x, y, radius(i), 0, 2 * Math.PI); c.fill();
      }
    }
    paintText();
  }
  // Names: the modules' when it is all in view; the dots' (the most connected first, none overlapping)
  // when zoomed in; the selection and its links always.
  function paintText() {
    const c = textCanvas.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    c.font = "12px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    c.textBaseline = "middle";
    const taken = [];
    const free = (x, y, w, h) => !taken.some((r) => x < r[0] + r[2] && r[0] < x + w && y < r[1] + r[3] && r[1] < y + h);
    const label = (text, x, y, { bold = false, force = false } = {}) => {
      c.font = `${bold ? "600 " : ""}12px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
      const w = c.measureText(text).width + 6;
      if (!force && !free(x - 3, y - 9, w, 18)) return;
      taken.push([x - 3, y - 9, w, 18]);
      c.lineWidth = 4; c.strokeStyle = css(palette.card); c.lineJoin = "round"; c.strokeText(text, x, y);
      c.fillStyle = css(palette.ink); c.fillText(text, x, y);
    };
    if (selected >= 0) {
      const x = sx(xy[2 * selected]), y = sy(xy[2 * selected + 1]);
      c.strokeStyle = css(palette.ink); c.lineWidth = 1.5;
      c.beginPath();
      for (const j of neighbours[selected]) { c.moveTo(x, y); c.lineTo(sx(xy[2 * j]), sy(xy[2 * j + 1])); }
      c.stroke();
      for (const j of neighbours[selected]) {
        c.beginPath(); c.arc(sx(xy[2 * j]), sy(xy[2 * j + 1]), radius(j) + 2, 0, 2 * Math.PI); c.stroke();
      }
      c.lineWidth = 3; c.beginPath(); c.arc(x, y, radius(selected) + 4, 0, 2 * Math.PI); c.stroke();
      label(graph.names[selected], x + radius(selected) + 6, y, { bold: true, force: true });
      if (browsing >= 0) {
        const j = neighbours[selected][browsing];
        c.lineWidth = 3; c.beginPath(); c.arc(sx(xy[2 * j]), sy(xy[2 * j + 1]), radius(j) + 4, 0, 2 * Math.PI); c.stroke();
        label(graph.names[j], sx(xy[2 * j]) + radius(j) + 6, sy(xy[2 * j + 1]), { bold: true, force: true });
      }
      for (const j of neighbours[selected]) label(graph.names[j], sx(xy[2 * j]) + radius(j) + 4, sy(xy[2 * j + 1]));
    }
    if (apart.length) { // above the rows: what they are
      let ax = Infinity, ay = Infinity;
      for (const i of apart) { ax = Math.min(ax, xy[2 * i]); ay = Math.min(ay, xy[2 * i + 1]); }
      const alone = apart.every((i) => graph.flags[i] & ALONE);
      label(alone ? "Not linked to others" : "Not linked to the rest", sx(ax) - 4, sy(ay) - 22, { bold: true }); // clear of the first name
    }
    const fit = fitView().k;
    if (view.k < fit * 1.6 && graph.modules.length > 1) {
      // The modules, at the middle of their dots.
      const sum = graph.modules.map(() => [0, 0, 0]);
      for (let i = 0; i < n; i++) {
        if (main >= 0 && piece[i] !== main) continue; // the rows under it would pull the name away
        const s = sum[graph.module[i]]; s[0] += xy[2 * i]; s[1] += xy[2 * i + 1]; s[2]++;
      }
      graph.modules.forEach((m, j) => { if (sum[j][2]) label(m.title, sx(sum[j][0] / sum[j][2]), sy(sum[j][1] / sum[j][2]), { bold: true }); });
    }
    if (view.k >= fit * 1.6 || n <= 150) {
      const shown = [];
      for (let i = 0; i < n; i++) { const x = sx(xy[2 * i]), y = sy(xy[2 * i + 1]); if (x > 0 && y > 0 && x < W && y < H) shown.push(i); }
      shown.sort((a, b) => degree[b] - degree[a]);
      for (const i of shown.slice(0, 400)) label(graph.names[i], sx(xy[2 * i]) + radius(i) + 3, sy(xy[2 * i + 1]));
    }
  }

  // -- choosing a dot -------------------------------------------------------------------------------
  let selected = -1, browsing = -1;
  const FLAG_WORDS = (i) => [graph.flags[i] & ALONE && "on its own", graph.flags[i] & NO_DEFINITION && "no definition", graph.flags[i] & DRAFT && (graph.status[i] || "draft")].filter(Boolean);
  const KIND = { t: "term", c: "class" };
  const describe = (i) => `${graph.names[i]}, ${KIND[graph.kind[i]]} in ${graph.modules[graph.module[i]].title}, ${degree[i]} connection${degree[i] === 1 ? "" : "s"}${FLAG_WORDS(i).length ? `; ${FLAG_WORDS(i).join(", ")}` : ""}`;
  function choose(i, { say = true, centre = false } = {}) {
    selected = i; browsing = -1;
    if (i >= 0 && centre) {
      const x = sx(xy[2 * i]), y = sy(xy[2 * i + 1]);
      if (x < 40 || y < 40 || x > W - 40 || y > H - 40 || view.k < fitView().k * 2) view = { x: xy[2 * i], y: xy[2 * i + 1], k: Math.max(view.k, fitView().k * 3) };
    }
    renderInfo();
    if (say && i >= 0) status.textContent = `${describe(i)}.${neighbours[i].length ? " Right and left go through its connections." : ""}`;
    draw();
  }
  /** Both dots in view (the one selected and the connection said): moved, and zoomed out if need be. */
  function showBoth(i, j) {
    const inView = (k) => { const x = sx(xy[2 * k]), y = sy(xy[2 * k + 1]); return x > 30 && y > 30 && x < W - 130 && y < H - 30; };
    if (inView(i) && inView(j)) return;
    const dx = Math.abs(xy[2 * i] - xy[2 * j]), dy = Math.abs(xy[2 * i + 1] - xy[2 * j + 1]);
    const k = Math.min(view.k, (W - 200) / Math.max(dx, 1), (H - 80) / Math.max(dy, 1));
    view = { x: (xy[2 * i] + xy[2 * j]) / 2 + 50 / k, y: (xy[2 * i + 1] + xy[2 * j + 1]) / 2, k };
  }
  function renderInfo() {
    if (selected < 0) return info.replaceChildren();
    const i = selected;
    const link = (j) => (href(j) ? el("a", { href: href(j) }, graph.names[j]) : el("span", {}, graph.names[j]));
    const list = neighbours[i].slice(0, 60);
    info.replaceChildren(...[el("h3", {}, link(i)), el("p", { class: "small muted" }, describe(i).slice(graph.names[i].length + 2) + "."),
      list.length ? el("p", { class: "small" }, "Connected to ", ...list.flatMap((j, k) => [k ? ", " : "", link(j)]), neighbours[i].length > 60 ? `, and ${neighbours[i].length - 60} more.` : ".") : null].filter(Boolean));
  }

  // -- the mouse and the keyboard ---------------------------------------------------------------------
  const point = (e) => { const r = textCanvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let drag = null;
  textCanvas.addEventListener("pointermove", (e) => {
    const [px, py] = point(e);
    if (drag) {
      if (Math.hypot(px - drag.px, py - drag.py) > 3) drag.moved = true;
      view = { ...drag.view, x: drag.view.x - (px - drag.px) / view.k, y: drag.view.y - (py - drag.py) / view.k };
      tip.hidden = true; draw(); return;
    }
    const i = at(px, py);
    textCanvas.style.cursor = i >= 0 ? "pointer" : "grab";
    if (i < 0) { tip.hidden = true; return; }
    tip.textContent = describe(i);
    tip.style.left = `${Math.min(px + 12, W - 220)}px`; tip.style.top = `${py + 14}px`;
    tip.hidden = false;
  });
  textCanvas.addEventListener("pointerleave", () => { tip.hidden = true; });
  textCanvas.addEventListener("pointerdown", (e) => { if (e.button === 0) { const [px, py] = point(e); drag = { px, py, view: { ...view }, moved: false }; textCanvas.setPointerCapture?.(e.pointerId); } });
  textCanvas.addEventListener("pointerup", (e) => {
    const d = drag; drag = null;
    if (!d || d.moved) return;
    const [px, py] = point(e);
    choose(at(px, py));
  });
  textCanvas.addEventListener("dblclick", (e) => { const [px, py] = point(e); const i = at(px, py); if (i >= 0) openPage(i); });
  zoomGestures(textCanvas, zoomAt, () => { drag = null; }); // the wheel alone scrolls the page as everywhere
  zoomIn.onclick = () => zoomAt(1.5); zoomOut.onclick = () => zoomAt(1 / 1.5);
  fitBtn.onclick = () => { view = fitView(); draw(); };
  textCanvas.addEventListener("keydown", (e) => {
    if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomAt(1.5); return; }
    if (e.key === "-") { e.preventDefault(); zoomAt(1 / 1.5); return; }
    if (e.key === "Home") { e.preventDefault(); view = fitView(); choose(-1, { say: false }); status.textContent = "The whole network."; return; }
    if (e.key === "Enter") {
      e.preventDefault();
      if (selected < 0) { let best = 0; for (let i = 1; i < n; i++) if (degree[i] > degree[best]) best = i; if (n) choose(best, { centre: true }); }
      else if (browsing >= 0) choose(neighbours[selected][browsing], { centre: true });
      else openPage(selected);
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); if (browsing >= 0) { browsing = -1; status.textContent = describe(selected) + "."; draw(); } else choose(-1, { say: false }); return; }
    if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && selected >= 0 && neighbours[selected].length) {
      e.preventDefault();
      const m = neighbours[selected].length;
      browsing = browsing < 0 ? (e.key === "ArrowRight" ? 0 : m - 1) : (browsing + (e.key === "ArrowRight" ? 1 : m - 1)) % m;
      const j = neighbours[selected][browsing];
      status.textContent = `${browsing + 1} of ${m}: ${describe(j)}. Enter goes there.`;
      showBoth(selected, j);
      draw();
    }
  });

  // -- find ---------------------------------------------------------------------------------------------
  const fold = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const folded = graph.names.map(fold);
  let hits = [], hit = 0;
  find.addEventListener("input", () => {
    const q = fold(find.value.trim());
    hits = q ? folded.map((s, i) => [s.startsWith(q) ? 0 : s.includes(q) ? 1 : 2, i]).filter(([r]) => r < 2).sort((a, b) => a[0] - b[0] || degree[b[1]] - degree[a[1]]).map(([, i]) => i) : [];
    hit = 0;
    found.textContent = q ? (hits.length ? `${hits.length} found` : "none found") : "";
    if (hits.length) choose(hits[0], { centre: true, say: false });
  });
  find.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && hits.length) { e.preventDefault(); hit = (hit + 1) % hits.length; choose(hits[hit], { centre: true }); found.textContent = `${hit + 1} of ${hits.length}`; }
  });

  // -- in words: what needs attention -------------------------------------------------------------
  const listOf = (title, ids) => {
    if (!ids.length) return null;
    const shown = ids.slice(0, 300);
    return el("details", {}, el("summary", {}, `${title} (${ids.length})`),
      el("ul", { class: "net-list" }, ...shown.map((i) => el("li", {}, href(i) ? el("a", { href: href(i) }, graph.names[i]) : graph.names[i],
        el("span", { class: "muted small" }, ` · ${graph.modules[graph.module[i]].title}`)))),
      ids.length > shown.length ? el("p", { class: "muted small" }, `And ${ids.length - shown.length} more.`) : null);
  };
  const all = [...Array(n).keys()];
  words.append(...[el("h2", {}, "What needs attention, in words"),
    listOf("Not linked to others: no connections to the rest", all.filter((i) => graph.flags[i] & ALONE)) || el("p", { class: "small" }, "Every one is connected to another."),
    listOf("Without a definition", all.filter((i) => graph.flags[i] & NO_DEFINITION)),
    listOf("Not approved yet", all.filter((i) => graph.flags[i] & DRAFT))].filter(Boolean));

  // -- size, and starting ------------------------------------------------------------------------------
  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = stage.clientWidth; H = stage.clientHeight;
    for (const c of [glCanvas, textCanvas]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    if (!fitted && W > 40 && H > 40) { view = fitView(); fitted = true; } // once it has a size
    draw();
  }
  if (typeof ResizeObserver === "function") new ResizeObserver(resize).observe(stage);
  const recolour = () => { readColours(); renderLegend(); uploadColours(); draw(); };
  if (typeof matchMedia === "function") matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", recolour);
  if (typeof addEventListener === "function") addEventListener("termloom-theme", recolour); // the theme switch
  requestAnimationFrame(() => { readColours(); renderLegend(); resize(); uploadColours(); draw(); });
  root.netState = () => ({ selected, browsing, view: { ...view }, mode, webgl: !!glState });
  root.netPaint = paint;
  root.netView = (v) => { view = v; paint(); };
  return root;
}

function setupGl(gl, xy, E, n) {
  const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const link = (vs, fs) => {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  };
  const camera = `uniform vec4 u_view; uniform vec2 u_size;
vec4 place(vec2 w, vec2 offset) { vec2 p = (w - u_view.xy) * u_view.z + offset; vec2 c = p / u_size * 2.0; return vec4(c.x, -c.y, 0.0, 1.0); }`;
  // Links: one line per pair, both ends from the positions.
  const lines = link(`#version 300 es
in vec2 a_pos; ${camera}
void main() { gl_Position = place(a_pos, vec2(0.0)); }`, `#version 300 es
precision mediump float; uniform vec4 u_colour; out vec4 colour;
void main() { colour = u_colour; }`);
  const ends = new Float32Array(E.length * 2);
  for (let e = 0; e < E.length; e++) { ends[2 * e] = xy[2 * E[e]]; ends[2 * e + 1] = xy[2 * E[e] + 1]; }
  const lineVao = gl.createVertexArray();
  gl.bindVertexArray(lineVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, ends, gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(lines, "a_pos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  // Dots: a square per dot (instanced), round in the fragment shader, with a thin ring of the card colour.
  const dots = link(`#version 300 es
in vec2 a_pos; in vec4 a_colour; in float a_size; ${camera} uniform float u_dpr;
out vec4 v_colour; out vec2 v_at; out float v_r;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
  float r = a_size + 1.0;
  gl_Position = place(a_pos, corner * r);
  v_colour = a_colour; v_at = corner * r; v_r = a_size;
}`, `#version 300 es
precision mediump float; in vec4 v_colour; in vec2 v_at; in float v_r; out vec4 colour;
void main() {
  float d = length(v_at);
  float a = clamp(v_r + 0.5 - d, 0.0, 1.0);
  if (a <= 0.0) discard;
  colour = vec4(v_colour.rgb, a);
}`);
  const dotVao = gl.createVertexArray();
  gl.bindVertexArray(dotVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(xy), gl.STATIC_DRAW);
  const dPos = gl.getAttribLocation(dots, "a_pos");
  gl.enableVertexAttribArray(dPos); gl.vertexAttribPointer(dPos, 2, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(dPos, 1);
  const colour = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, colour);
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(n * 4), gl.STATIC_DRAW);
  const dCol = gl.getAttribLocation(dots, "a_colour");
  gl.enableVertexAttribArray(dCol); gl.vertexAttribPointer(dCol, 4, gl.UNSIGNED_BYTE, true, 0, 0); gl.vertexAttribDivisor(dCol, 1);
  const size = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, size);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(n), gl.DYNAMIC_DRAW);
  const dSize = gl.getAttribLocation(dots, "a_size");
  gl.enableVertexAttribArray(dSize); gl.vertexAttribPointer(dSize, 1, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(dSize, 1);
  gl.bindVertexArray(null);
  const u = (p, name) => gl.getUniformLocation(p, name);
  return {
    colour, size,
    lines: { program: lines, vao: lineVao, uView: u(lines, "u_view"), uSize: u(lines, "u_size"), uColour: u(lines, "u_colour") },
    dots: { program: dots, vao: dotVao, uView: u(dots, "u_view"), uSize: u(dots, "u_size"), uDpr: u(dots, "u_dpr") },
  };
}

return { networkView };
})();

// network.html: loads the Network's data (network/data.js calls TermloomNetwork(data)) with a <script>
// tag, so it also works on a site opened from disk, and shows it (editor/networkview.js).
const box = document.getElementById("net-box");
const root = box ? box.dataset.root || "" : "";
window.TermloomNetwork = (data) => {
  box.replaceChildren(__m_networkview.networkView(data, data.xy, { href: (i) => (data.urls[i] ? root + data.urls[i] : null) }));
};
if (box) {
  const s = document.createElement("script");
  s.src = `${root}network/data.js?v=${document.body.dataset.v || ""}`;
  s.onerror = () => { box.innerHTML = '<p class="muted">The network has nothing to show yet.</p>'; };
  document.head.append(s);
}
})();
