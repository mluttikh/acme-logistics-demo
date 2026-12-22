(function () {
const __m_find = (() => {
"use strict";

// Finding terms, classes and properties by what someone types: their names and other names, their
// identifiers and their definitions, with room for a typo. Used by the Finder (⌘K) and the sidebar search.
// A candidate's last names may be search-only names (skos:hiddenLabel): found by, never shown; a hit through
// one says so, and a name that is shown wins a tie.
//
// Each candidate gets a tier; lower is better, and within a tier shorter names come first:
//   0 the name, exactly          3 a name contains the text         6 every word is in the definition
//   1 a name starts with it      4 the identifier contains it
//   2 every word starts a word   5 every word is in a name, give or take a typo
// Tiers 0–4 are tried on every candidate first; the slower 5 and 6 only when those don't find enough.

const NON_ASCII = /[^\x00-\x7f]/;
const MARKS = /\p{M}/gu;

/** Lower case, without accents: "Réception" -> "reception". */
function normalize(s) {
  const l = s.toLowerCase();
  return NON_ASCII.test(l) ? l.normalize("NFD").replace(MARKS, "") : l;
}

const WORD_SPLIT = /[^\p{L}\p{N}]+/u;
/** The words of a text (letters and digits). */
const words = (s) => s.split(WORD_SPLIT).filter(Boolean);

/** Whether `a` and `b` differ by at most `k` edits (insert, delete, change, swap two letters). */
let rows = [new Int32Array(64), new Int32Array(64), new Int32Array(64)];
function within(a, b, k) {
  if (Math.abs(a.length - b.length) > k) return false;
  if (a === b) return true;
  const n = b.length;
  if (n + 1 > rows[0].length) rows = rows.map(() => new Int32Array(n + 1));
  let [prev2, prev, cur] = rows;
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let best = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const bj = b.charCodeAt(j - 1);
      let d = prev[j - 1] + (ai === bj ? 0 : 1);
      if (prev[j] + 1 < d) d = prev[j] + 1;
      if (cur[j - 1] + 1 < d) d = cur[j - 1] + 1;
      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === bj && prev2[j - 2] + 1 < d) d = prev2[j - 2] + 1;
      cur[j] = d;
      if (d < best) best = d;
    }
    if (best > k) return false;
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return prev[n] <= k;
}

/** How many typos a word of this length may have. */
const allowed = (w) => (w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0);

/** A typed word matches a word of a name: it starts it, or is it with a typo (or starts it, with a typo). */
function fuzzyWord(q, w) {
  if (w.startsWith(q)) return true;
  const k = allowed(q);
  if (!k) return false;
  return within(q, w, k) || (w.length > q.length && within(q, w.slice(0, q.length), k));
}

/**
 * A candidate, prepared for matching: its names (the first is its own name), identifier and definition,
 * with the names and identifier in lower case without accents. Names from `searchFrom` on are search-only.
 * Kept per `owner` object (a term or an item): a save makes a new one, so what is kept is never out of
 * date. A name already in lower case is kept once.
 */
const prepared = new WeakMap();
function prepare(owner, names, id, definition, searchFrom = names.length) {
  const norm = names.map(normalize);
  const p = { names, norm: norm.every((n, i) => n === names[i]) ? names : norm, id: normalize(id || ""), definition: definition || "", searchFrom };
  if (owner) prepared.set(owner, p);
  return p;
}
/** A match through name `n` of `p`: [tier, via] or, through a search-only name, [tier, via, true]. */
const through = (p, n, tier) => (n >= p.searchFrom ? [tier, p.names[n], true] : [tier, n ? p.names[n] : null]);
/** The prepared candidate of `owner`, made with `describe(owner)` -> [names, id, definition, searchFrom] the
 * first time. */
function preparedFor(owner, describe) {
  return prepared.get(owner) || prepare(owner, ...describe(owner));
}

/** A query, prepared once for many candidates. */
class Query {
  constructor(text) {
    this.text = normalize(text.trim());
    this.words = words(this.text);
    // For the typo tier: the words that must match exactly first, as they rule a candidate out quickest.
    this.fuzzy = [...this.words].sort((x, y) => allowed(x) - allowed(y) || y.length - x.length);
    this.typos = this.words.some((w) => allowed(w) > 0);
    this.inDefinition = this.words.some((w) => w.length >= 3); // "of" alone would match nearly every definition
  }
  get empty() { return !this.text; }

  /** The tier of a candidate by its names (the first is its own name; those from `searchFrom` on
   * search-only), identifier and definition, and the text it matched when that isn't the name: [tier, via],
   * [tier, via, true] through a search-only name, or null. `deep` tries the slow tiers too. */
  match(names, id = "", definition = "", deep = false, searchFrom = names.length) {
    const p = prepare(null, names, id, definition, searchFrom);
    return this.quick(p) || (deep ? this.slow(p) : null);
  }

  /** Tiers 0–4. */
  quick(p) {
    const q = this.text;
    let best = 9, at = -1;
    for (let n = 0; n < p.norm.length; n++) {
      const s = p.norm[n];
      if (!s.includes(this.words[0] || q)) continue; // every tier below needs the first word in the name
      const t = s === q ? 0 : s.startsWith(q) ? 1 : this.wordStarts(s) ? 2 : s.includes(q) ? 3 : 9;
      if (t < best) { best = t; at = n; }
      if (best === 0) break;
    }
    if (best > 4 && p.id && p.id.includes(q)) return [4, p.id];
    return best < 9 ? through(p, at, best) : null;
  }

  /** Tiers 5 (typos) and 6 (the definition). */
  slow(p) {
    if (this.typos) {
      for (let n = 0; n < p.norm.length; n++) {
        const ws = words(p.norm[n]);
        if (this.fuzzy.every((w) => ws.some((x) => fuzzyWord(w, x)))) return through(p, n, 5);
      }
    }
    if (p.definition && this.inDefinition) {
      const d = normalize(p.definition);
      if (this.words.every((w) => d.includes(w))) return [6, p.definition];
    }
    return null;
  }

  wordStarts(s) {
    if (this.words.length < 2 && !s.includes(" ")) return false;
    const ws = words(s);
    return this.words.every((w) => ws.some((x) => x.startsWith(w)));
  }
}

/**
 * The best candidates for `text`: `candidates` gives [key, names, id, definition, searchFrom] for each, or
 * [key, owner, describe] to keep the prepared candidate with object `owner` (describe(owner) gives [names,
 * id, definition, searchFrom]); `searchFrom` is where the search-only names start (none when left out).
 * `nameOf(key)` is the name to sort by within a tier. Returns [{key, tier, via, searchOnly}], at most `limit`;
 * searchOnly is true for a hit through a search-only name.
 */
function rank(text, candidates, nameOf, limit = 30) {
  const q = new Query(text);
  if (q.empty) return [];
  const all = [];
  const hits = [];
  for (const c of candidates) {
    const key = c[0];
    const p = typeof c[2] === "function" ? preparedFor(c[1], c[2]) : prepare(null, c[1], c[2], c[3], c[4]);
    const m = q.quick(p);
    if (m) hits.push(hit(key, m));
    else all.push([key, p]);
  }
  if (hits.length < limit) {
    for (const [key, p] of all) {
      const m = q.slow(p);
      if (m) hits.push(hit(key, m));
    }
  }
  // Within a tier, shorter names first (they are closer to what was typed), then by name.
  const names = new Map(hits.map((x) => [x.key, normalize(nameOf(x.key))]));
  const cmp = (a, b) => { const x = names.get(a.key), y = names.get(b.key); return x.length - y.length || (x < y ? -1 : x > y ? 1 : 0); };
  hits.sort((a, b) => a.tier - b.tier || (a.tier < 6 ? cmp(a, b) : 0) || cmp(a, b));
  return hits.slice(0, limit);
}

const hit = (key, m) => (m[2] ? { key, tier: m[0], via: m[1], searchOnly: true } : { key, tier: m[0], via: m[1] });

/** Why a hit was found, for showing under it: "other name: skid", "search-only name: palet", "in the
 * definition", ... */
function reason(hit) {
  if (hit.searchOnly) return `search-only name: ${hit.via}`;
  if (!hit.via) return "";
  if (hit.tier === 6) return "in the definition";
  if (hit.tier === 4) return `identifier ${hit.via}`;
  return `other name: ${hit.via}`;
}

return { normalize, words, within, Query, rank, reason };
})();
const __m_picker = (() => {
"use strict";
const { rank, reason } = __m_find;
// The term picker: what other web pages use to let people choose a term of the vocabulary (a form field
// in a data-entry tool, say). Its data is the website's api/picker/<module>.json; this finds terms in it
// as the editor's Finder does (find.js: names, other names, a typo, the definition). Deprecated and
// withdrawn terms aren't offered: one with a replacement leads to the replacement. No DOM here: the
// widget is pickerview.js, bundled as the website's assets/picker.js.



/**
 * The terms of one or more module files ({module, title, languages, default, terms: [{iri, id, name: {lang:
 * text}, other: {lang: [text]}, searchOnly: {lang: [text]}, definition: {lang: text}, up: [iri], status,
 * replacedBy, page}]}), as one
 * index: { terms: Map iri -> term (with .module), byId: Map id -> iri, languages, main }.
 */
function pickerIndex(files) {
  const terms = new Map(), byId = new Map();
  let languages = [], main = "";
  for (const f of files) {
    for (const t of f.terms || []) {
      terms.set(t.iri, { ...t, module: f.module });
      if (t.id && !byId.has(t.id)) byId.set(t.id, t.iri);
    }
    for (const l of f.languages || []) if (!languages.includes(l)) languages.push(l);
    main = main || f.default || "";
  }
  if (!languages.length) languages = [main || "en"];
  return { terms, byId, languages, main: main || languages[0], cands: new Map(), ups: new Map() };
}

const RETIRED = new Set(["deprecated", "withdrawn"]);
const retired = (t) => !!t && RETIRED.has(t.status);

/** A term's name in `lang`, else in the main language, else any: [text, lang]. */
function nameIn(ix, t, lang) {
  const n = t.name || {};
  for (const l of [lang, ix.main, ...Object.keys(n)]) if (l !== undefined && n[l]) return [n[l], l];
  return [t.id || t.iri, ""];
}

/** A term's definition in `lang`, else in the main language (none, or another language's): [text, lang]. */
function definitionIn(ix, t, lang) {
  const d = t.definition || {};
  for (const l of [lang, ix.main, ...Object.keys(d)]) if (l !== undefined && d[l]) return [d[l], l];
  return ["", ""];
}

/** The IRI a term is known by: its IRI, its identifier, or (`""`) none. */
function resolve(ix, ref) {
  const r = String(ref || "").trim();
  if (!r) return "";
  if (ix.terms.has(r)) return r;
  if (ix.byId.has(r)) return ix.byId.get(r);
  const tail = r.split(/[/#]/).pop();
  return ix.byId.get(tail) || "";
}

/** Every term above `iri` (its broader terms, theirs, ...): kept once per index. */
function above(ix, iri) {
  if (ix.ups.has(iri)) return ix.ups.get(iri);
  const out = new Set();
  const walk = (i) => {
    for (const u of ix.terms.get(i)?.up || []) if (!out.has(u) && u !== iri) { out.add(u); walk(u); }
  };
  walk(iri);
  ix.ups.set(iri, out);
  return out;
}

/** Where a term sits: its broader term's name (the first one), for showing under it. */
function placeOf(ix, t, lang) {
  const u = (t.up || []).find((i) => ix.terms.has(i));
  return u ? nameIn(ix, ix.terms.get(u), lang)[0] : "";
}

/** The candidates for `lang`: the name in that language first, then its other names, then names in
 * other languages (someone may type the English name on a Dutch form), then its search-only names, in any
 * language (found by, never shown). Made once per language. */
function candidates(ix, lang) {
  if (ix.cands.has(lang)) return ix.cands.get(lang);
  const list = [];
  for (const t of ix.terms.values()) {
    const owner = { t };
    list.push([t.iri, owner, () => {
      const [first] = nameIn(ix, t, lang);
      const others = [...(t.other?.[lang] || [])];
      for (const n of Object.values(t.name || {})) if (n !== first) others.push(n);
      for (const [l, ns] of Object.entries(t.other || {})) if (l !== lang) others.push(...ns);
      const names = [first, ...new Set(others)];
      const hidden = [...new Set(Object.values(t.searchOnly || {}).flat())].filter((n) => !names.includes(n));
      return [[...names, ...hidden], t.id || "", definitionIn(ix, t, lang)[0], names.length];
    }]);
  }
  ix.cands.set(lang, list);
  return list;
}

/**
 * The terms for what was typed, best first: [{iri, id, name, lang (of the name, when not `lang`), place,
 * definition, page, why, instead (the retired term it replaces, when found by that term's name)}].
 * Options: lang (the names to show), modules (ids; empty for all), under (an IRI or identifier: only
 * terms below it), members (IRIs: only these, a group's terms), retired (true: offer deprecated and withdrawn
 * terms too), limit.
 */
function pickerFind(ix, text, { lang = "", modules = [], under = "", members = null, retired: showRetired = false, limit = 10 } = {}) {
  const l = lang || ix.main;
  const top = under ? resolve(ix, under) : "";
  const only = members ? new Set(members) : null;
  const fits = (t) => (!modules.length || modules.includes(t.module)) && (!top || above(ix, t.iri).has(top))
    && (!only || only.has(t.iri));
  const hits = rank(text, candidates(ix, l), (k) => nameIn(ix, ix.terms.get(k), l)[0], limit * 3 + 10);
  const out = [], seen = new Set();
  for (const h of hits) {
    let t = ix.terms.get(h.key), instead = "";
    if (retired(t) && !showRetired) {
      const next = t.replacedBy && ix.terms.get(t.replacedBy);
      if (!next || retired(next)) continue;
      instead = nameIn(ix, t, l)[0];
      t = next;
    }
    if (!fits(t) || seen.has(t.iri)) continue;
    seen.add(t.iri);
    out.push(describe(ix, t, l, { why: instead ? "" : reason(h), instead }));
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * A group's terms as the picker lists them before anything is typed: in the group's order (`members`, IRIs),
 * those the index has, without retired ones unless asked for (one with a replacement in the group is left out:
 * the replacement is there already).
 */
function pickerList(ix, members, { lang = "", retired: showRetired = false, limit = 50 } = {}) {
  const l = lang || ix.main;
  const out = [];
  for (const iri of members) {
    const t = ix.terms.get(iri);
    if (!t || (retired(t) && !showRetired)) continue;
    out.push(describe(ix, t, l));
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * The terms of group `ref` (its identifier or IRI) in `groups` (api/groups.json's list), in its order, with
 * the terms of the groups in it in their place; [] for no such group. Each term once.
 */
function groupTerms(groups, ref) {
  const r = String(ref || "").trim();
  const byIri = new Map(groups.map((g) => [g.iri, g]));
  const start = byIri.get(r) || groups.find((g) => g.id === r) || groups.find((g) => g.id === r.split(/[/#]/).pop());
  if (!start) return null;
  const out = [], seen = new Set();
  const walk = (g) => {
    if (seen.has(g.iri)) return;
    seen.add(g.iri);
    for (const m of g.members || []) {
      if (m.kind === "group") { if (byIri.has(m.iri)) walk(byIri.get(m.iri)); }
      else if (!out.some((x) => x.iri === m.iri)) out.push(m);
    }
  };
  walk(start);
  return out;
}

/** What the picker shows of (and gives back for) term `t`. */
function describe(ix, t, lang, { why = "", instead = "" } = {}) {
  const l = lang || ix.main;
  const [name, nl] = nameIn(ix, t, l);
  return { iri: t.iri, id: t.id || "", name, lang: nl && nl !== l ? nl : "", place: placeOf(ix, t, l),
    definition: definitionIn(ix, t, l)[0], page: t.page || "", status: t.status || "", why, instead };
}

/** pickerFind with one argument ({files, text, ...options}), for termloom's engine and its tests. */
function pickerSearch({ files, text, ...options }) {
  return pickerFind(pickerIndex(files), text, options);
}

return { pickerIndex, retired, nameIn, definitionIn, resolve, above, placeOf, pickerFind, pickerList, groupTerms, describe, pickerSearch };
})();
const __m_pickerview = (() => {
"use strict";
const { pickerIndex, pickerFind, pickerList, groupTerms, resolve, describe, nameIn } = __m_picker;
// The term picker on any web page: <script src="https://<the website>/assets/picker.js" defer></script>
// turns each <input data-termloom-picker> into a field to choose a term of the vocabulary. It loads the
// website's api/picker/<module>.json the first time someone types, finds terms as the editor's Finder does
// (picker.js), and puts the chosen term's IRI (or identifier) in a hidden field with the input's name, so
// the form sends it. Bundled as the website's assets/picker.js.
//
// On the input:
//   data-termloom-picker="shipping,party"  the modules to choose from (empty: all)
//   data-under="shipping-unit"             only terms below this one (an identifier or IRI)
//   data-group="load-carriers"             only the terms of this group of terms (an identifier or IRI); with
//                                          nothing typed, the down arrow lists them, in the group's order
//   data-lang="nl"                         the names to show (else the page's language, else the main one)
//   data-store="iri" | "id" | "name"       what the form sends (default: the IRI)
//   data-retired                           offer deprecated and withdrawn terms too
// A value already in the hidden field, or in the input as an IRI or identifier, shows as the term's name.
// When a term is chosen, the input fires "termloom-pick" (detail: the term) and the hidden field "change".
// window.termloom.picker(input, options) does the same from a script; window.termloom.find(text, options)
// gives the terms for a text.



const SCRIPT = document.currentScript && document.currentScript.src;
const ROOT = SCRIPT ? new URL("../", SCRIPT).href : new URL("./", location.href).href;
const LIMIT = 8;
let ids = 0;

/** The site's api/index.json, once. */
let indexed = null;
const siteIndex = () => (indexed ||= fetch(ROOT + "api/index.json").then((r) => {
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}));

/** api/groups.json's groups, once. */
let grouped = null;
const siteGroups = () => (grouped ||= siteIndex().then((site) => (site.groups ? fetch(ROOT + site.groups).then((r) => {
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}) : { groups: [] })).then((d) => d.groups || []));

/** The picker's index for a group: its terms (in order) and the modules they are in, loaded. */
async function loadGroup(ref, modules) {
  const terms = groupTerms(await siteGroups(), ref);
  if (!terms) throw new Error(`There is no group of terms '${ref}'.`);
  const wanted = modules.length ? modules : [...new Set(terms.map((t) => t.module).filter(Boolean))].sort();
  const { ix, site } = await load(wanted.length ? wanted : modules);
  return { ix, site, members: terms.map((t) => t.iri) };
}

/** The picker's index for these modules (all, when none are named), once per set of modules. */
const loaded = new Map();
function load(modules) {
  const key = modules.join(",");
  if (!loaded.has(key)) {
    loaded.set(key, siteIndex().then(async (site) => {
      const paths = site.picker?.modules || {};
      const want = modules.length ? modules.filter((m) => paths[m]) : Object.keys(paths);
      const files = await Promise.all(want.map((m) => fetch(ROOT + paths[m]).then((r) => r.json())));
      return { ix: pickerIndex(files), site };
    }));
    loaded.get(key).catch(() => loaded.delete(key)); // try again next time
  }
  return loaded.get(key);
}

const STYLE = `
.tl-picker{position:relative;display:inline-block;width:var(--tl-picker-width,100%);max-width:100%}
.tl-picker>input{width:100%;box-sizing:border-box}
.tl-picker-list{position:absolute;z-index:1000;left:0;right:0;top:100%;margin:2px 0 0;padding:4px 0;list-style:none;
 background:var(--tl-picker-bg,#fff);color:var(--tl-picker-fg,#1f2430);border:1px solid var(--tl-picker-border,#c9ced8);
 border-radius:6px;box-shadow:0 6px 18px rgba(0,0,0,.12);max-height:22em;overflow:auto;font:inherit;font-size:.95em;text-align:left}
.tl-picker-list[hidden]{display:none}
.tl-picker-list li{padding:6px 10px;cursor:pointer;line-height:1.3}
.tl-picker-list li[aria-selected=true]{background:var(--tl-picker-active,#e8eefc)}
.tl-picker-name{font-weight:600}
.tl-picker-place,.tl-picker-why{color:var(--tl-picker-muted,#5b6374);font-size:.88em}
.tl-picker-def{display:block;color:var(--tl-picker-muted,#5b6374);font-size:.88em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tl-picker-list .tl-picker-note{cursor:default;color:var(--tl-picker-muted,#5b6374)}
.tl-picker-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
`;
function style() {
  if (document.getElementById("tl-picker-style")) return;
  const s = document.createElement("style");
  s.id = "tl-picker-style";
  s.textContent = STYLE;
  document.head.append(s);
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? "" : v);
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false && k !== "") e.append(k.nodeType ? k : String(k));
  return e;
}

/** The options of an input, from its data- attributes, over `given`. */
function optionsOf(input, given = {}) {
  const d = input.dataset;
  const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);
  const pageLang = (input.closest("[lang]")?.getAttribute("lang") || "").split("-")[0];
  return {
    modules: given.modules || list(d.termloomPicker),
    under: given.under ?? d.under ?? "",
    group: given.group ?? d.group ?? "",
    lang: given.lang || d.lang || pageLang || "",
    store: given.store || d.store || "iri",
    retired: given.retired ?? ("retired" in d),
  };
}

/** Make `input` a term picker. Returns {input, hidden, value(), set(ref)}. */
function picker(input, given = {}) {
  if (input._termloom) return input._termloom;
  style();
  const o = optionsOf(input, given);
  const id = `tl-picker-${++ids}`;
  const wrap = el("span", { class: "tl-picker" });
  input.replaceWith(wrap);
  // The form sends the hidden field: it takes the input's name; the input shows the term's name.
  const hidden = el("input", { type: "hidden", name: input.name || null, value: input.value || "" });
  input.removeAttribute("name");
  const list = el("ul", { class: "tl-picker-list", id: `${id}-list`, role: "listbox", hidden: true });
  const status = el("span", { class: "tl-picker-sr", role: "status", "aria-live": "polite" });
  wrap.append(input, hidden, list, status);
  Object.assign(input, { autocomplete: "off", spellcheck: false });
  // No password manager's icon in it (each has its own marker: LastPass, 1Password, Bitwarden, Dashlane).
  for (const [k, v] of [["data-lpignore", "true"], ["data-1p-ignore", ""], ["data-bwignore", ""], ["data-form-type", "other"]]) input.setAttribute(k, v);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", list.id);
  if (!input.placeholder) input.placeholder = "Type to find a term";

  let ix = null, members = null, hits = [], active = -1, chosen = null;
  const ready = () => (o.group ? loadGroup(o.group, o.modules) : load(o.modules)).then((r) => {
    ix = r.ix;
    members = r.members || null;
    return ix;
  });
  const stored = (t) => (o.store === "id" ? t.id : o.store === "name" ? t.name : t.iri);

  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); active = -1; };
  const mark = (k) => {
    active = k;
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", i === k ? "true" : "false"));
    if (k >= 0 && list.children[k]) {
      input.setAttribute("aria-activedescendant", list.children[k].id);
      list.children[k].scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  };
  const pick = (t, quiet = false) => {
    chosen = t;
    input.value = t ? t.name : "";
    hidden.value = t ? stored(t) : "";
    input.setCustomValidity("");
    close();
    if (quiet) return;
    hidden.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new CustomEvent("termloom-pick", { bubbles: true, detail: t ? { ...t, page: t.page && ROOT + t.page } : null }));
  };
  const draw = () => {
    list.replaceChildren(...hits.map((t, i) => el("li", { id: `${id}-${i}`, role: "option", "aria-selected": "false" },
      el("span", { class: "tl-picker-name", lang: t.lang || null }, t.name),
      t.place ? el("span", { class: "tl-picker-place" }, ` · ${t.place}`) : null,
      t.instead ? el("span", { class: "tl-picker-why" }, ` · instead of ${t.instead}`) : t.why ? el("span", { class: "tl-picker-why" }, ` · ${t.why}`) : null,
      t.definition ? el("span", { class: "tl-picker-def" }, t.definition) : null)));
    if (!hits.length && input.value.trim()) list.append(el("li", { class: "tl-picker-note", role: "presentation" }, "No term found."));
    list.hidden = !list.children.length;
    input.setAttribute("aria-expanded", list.hidden ? "false" : "true");
    status.textContent = input.value.trim() || hits.length ? (hits.length ? `${hits.length} terms` : "No term found.") : "";
    mark(hits.length ? 0 : -1);
  };
  const search = async (all = false) => {
    const text = input.value;
    if (!text.trim() && !(all && o.group)) { hits = []; close(); return; }
    try { await ready(); } catch (e) {
      list.replaceChildren(el("li", { class: "tl-picker-note" }, "The vocabulary can't be loaded."));
      list.hidden = false;
      return;
    }
    if (text !== input.value) return; // typed on meanwhile
    hits = text.trim() ? pickerFind(ix, text, { lang: o.lang, modules: o.modules, under: o.under, members, retired: o.retired, limit: LIMIT })
      : pickerList(ix, members || [], { lang: o.lang, retired: o.retired });
    draw();
  };

  input.addEventListener("input", () => {
    if (chosen && input.value !== chosen.name) { chosen = null; hidden.value = ""; }
    search();
  });
  input.addEventListener("focus", () => { ready().catch(() => {}); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (list.hidden) { e.preventDefault(); search(true); return; }
      e.preventDefault();
      const n = hits.length;
      if (n) mark((active + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    } else if (e.key === "Enter" && !list.hidden && active >= 0) {
      e.preventDefault();
      pick(hits[active]);
    } else if (e.key === "Escape" && !list.hidden) {
      e.preventDefault();
      close();
    }
  });
  list.addEventListener("mousedown", (e) => e.preventDefault()); // keep the focus in the input
  list.addEventListener("click", (e) => {
    const li = e.target.closest("li[role=option]");
    if (li) pick(hits[[...list.children].indexOf(li)]);
  });
  input.addEventListener("blur", () => {
    close();
    const text = input.value.trim();
    if (!text) { if (chosen || hidden.value) pick(null); return; }
    if (chosen) return;
    // Typed a name in full without choosing it: take it when it is the best and the only exact match.
    const exact = hits.filter((t) => t.name.toLowerCase() === text.toLowerCase());
    if (exact.length === 1) pick(exact[0]);
    else input.setCustomValidity("Choose a term from the list.");
  });

  // A value given in the page: show its name.
  const set = (ref) => ready().then(() => {
    const iri = resolve(ix, ref);
    const t = iri && ix.terms.get(iri);
    if (t) pick(describe(ix, t, o.lang), true);
    return !!t;
  });
  const start = hidden.value;
  if (start) { input.value = ""; set(start).then((ok) => { if (!ok) input.value = start; }).catch(() => { input.value = start; }); }

  input._termloom = { input, hidden, value: () => chosen, set, options: o };
  return input._termloom;
}

/** The terms for `text`, as the picker finds them (options as picker's). */
async function find(text, given = {}) {
  const o = { modules: [], under: "", group: "", lang: "", retired: false, ...given };
  const { ix, members } = o.group ? await loadGroup(o.group, o.modules) : await load(o.modules);
  const hits = String(text || "").trim() ? pickerFind(ix, text, { ...o, members, limit: o.limit || LIMIT })
    : o.group ? pickerList(ix, members, { ...o, limit: o.limit || 50 }) : [];
  return hits.map((t) => ({ ...t, page: t.page && ROOT + t.page }));
}

/** The name of a term in a language, for showing a stored value elsewhere on a page. */
async function name(ref, { lang = "", modules = [] } = {}) {
  const { ix } = await load(modules);
  const iri = resolve(ix, ref);
  return iri ? nameIn(ix, ix.terms.get(iri), lang)[0] : "";
}

function upgrade(root) {
  if (root.matches?.("input[data-termloom-picker]")) picker(root);
  root.querySelectorAll?.("input[data-termloom-picker]").forEach((i) => picker(i));
}

window.termloom = { ...(window.termloom || {}), picker, find, name, root: ROOT };
const go = () => {
  upgrade(document);
  // Inputs added later (by a framework): made pickers too.
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) upgrade(n); })
    .observe(document.body, { childList: true, subtree: true });
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();

return { picker, find, name };
})();
})();
