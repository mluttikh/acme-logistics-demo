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
const __m_sitesearch = (() => {
"use strict";
const { Query, normalize, words } = __m_find;
// The website's search: the editor's way of finding (find.js: names, other names, typos, definitions), over an
// index split into small files, so a search loads only what it needs, also on a site of tens of thousands of
// terms. The site build makes the files (indexFiles, run by the checks engine); the page's search box loads
// them as it goes (search, with a `load` that fetches one file).
//
// The files, under search/ (each is `TermloomShard("<name>", <data>);`, so they load with a <script> tag,
// also from a site opened from disk):
//   manifest   {chunk, names: {split, pages}, defs: {split, pages}}
//   e/<n>      the entries n*chunk ... as [name, url, what, status, definition (cut short), group, where,
//              module]: group is term, group (of terms), ontology, data or article; where the broader names, top first
//   n/<key>    candidates whose names have a word starting with <key>: [id, name, other names...], and
//              after a null their search-only names, if any (found by, never shown)
//   d/<key>    words of definitions starting with <key>: {word: [ids]}
//   t/<key>    words of the articles' texts starting with <key>: {word: [section ids]}
//   texts      the article (an entry's id) of each section, by the section's id
//   ts/<n>     the sections n*TEXT_CHUNK ... as [heading, its id on the page, text]
// The last three only on a site with articles, and `texts` in the manifest: {split, pages}, as names and defs.
// A key is the first two letters of a word; one with too many entries is split into keys one letter longer
// (its own words stay under it), and one that can't be split is written in pages, best first.


const CHUNK = 32; // entries per e/ file: a page of results loads a few small files
const MAX_NAMES = 800; // candidates per n/ file before it is split
const MAX_IDS = 6000; // ids per d/ file before it is split
const MIN_DEFINITION_WORD = 3;
const LIMIT = 12;
const MAX_CHILDREN = 12; // a query shorter than a split key loads at most this many of its keys
const TEXT_CHUNK = 8; // sections of articles per ts/ file
const MAX_TEXT_HITS = 10; // articles found by their text in one search: each may load a ts/ file
const KEPT_FOR_TEXT = 3; // of the results, when the names and definitions would fill them all
const SNIPPET = 150; // characters shown around the words found in an article
const MAX_FILES = 8; // name files one search loads at most (a common word is in pages, best first)

/** The file name of a key: letters a-z and digits as they are, anything else by its code point. */
function fileKey(key) {
  return [...key].map((c) => (/[a-z0-9]/.test(c) ? c : `_${c.codePointAt(0).toString(16)}`)).join("");
}

/** The file name of a key or of one of its pages ("term.2": words have no dots). */
const pageKey = (k) => { const m = /^(.*)\.(\d+)$/.exec(k); return m ? `${fileKey(m[1])}.${m[2]}` : fileKey(k); };

/** The words of a text as the index has them: lower case, without accents. */
const indexWords = (text) => words(normalize(text || ""));

/**
 * Split `byWord` (word -> ids) into files of at most `max` ids: { files: {key: content}, leaves: [keys],
 * split: [keys], pages: {key: n} }. A leaf has the words starting with its key; a split key only the word
 * that is its key (its file may be empty). `shape(words)` makes a file's content; `size(ids)` counts.
 */
function shard(byWord, max, shape, size) {
  const files = {}, leaves = [], split = [], pages = {};
  const go = (key, ws) => {
    const total = ws.reduce((n, w) => n + size(byWord.get(w)), 0);
    const longer = ws.filter((w) => w.length > key.length);
    if (total <= max || !longer.length) {
      const content = shape(ws);
      leaves.push(key);
      if (total > max && Array.isArray(content)) { // one word too common to split: in pages, best first
        const n = Math.ceil(content.length / max);
        pages[key] = n;
        for (let i = 0; i < n; i++) files[`${key}.${i + 1}`] = content.slice(i * max, (i + 1) * max);
      } else files[key] = content;
      return;
    }
    split.push(key);
    files[key] = shape(ws.filter((w) => w.length === key.length));
    const groups = new Map();
    for (const w of longer) {
      const k = w.slice(0, key.length + 1);
      (groups.get(k) || groups.set(k, []).get(k)).push(w);
    }
    for (const [k, g] of groups) go(k, g);
  };
  const top = new Map();
  for (const w of byWord.keys()) {
    const k = [...w].slice(0, 2).join("");
    (top.get(k) || top.set(k, []).get(k)).push(w);
  }
  for (const [k, ws] of top) go(k, ws);
  return { files, leaves: leaves.sort(), split: split.sort(), pages };
}

/**
 * The search files for `entries` ([{l: name, o: names in other languages, s: other names, h: search-only
 * names, d: definition, u: url, m: what (module, kind), x: status, g: group (term, group, ontology, data, article), w: where it
 * sits (its broader names, top first, " › " between), md: its module, t: the sections of an article's text
 * (articles.js renderArticle)}]): {path: text}. Their ids are in the Finder's order within a tier:
 * shorter names first, then by name; so ids alone order the hits of a tier.
 */
function indexFiles({ entries, maxNames = MAX_NAMES, maxIds = MAX_IDS }) {
  const out = {};
  const sortName = new Map(entries.map((e) => [e, normalize(e.l || "")]));
  entries = [...entries].sort((a, b) => {
    const x = sortName.get(a), y = sortName.get(b);
    return x.length - y.length || (x < y ? -1 : x > y ? 1 : 0) || ((a.u || "") < (b.u || "") ? -1 : 1);
  });
  const write = (name, data) => { out[`search/${name}.js`] = `TermloomShard(${JSON.stringify(name)},${JSON.stringify(data)});\n`; };
  for (let i = 0; i < entries.length; i += CHUNK) {
    write(`e/${i / CHUNK}`, entries.slice(i, i + CHUNK).map((e) => {
      const row = [e.l, e.u, e.m || "", e.x || "", (e.d || "").length > 160 ? e.d.slice(0, 157).trimEnd() + "…" : e.d || "",
        e.g || "", e.w || "", e.md || ""];
      while (row.length > 5 && !row[row.length - 1]) row.pop(); // the last ones only when they say something
      return row;
    }));
  }
  // Names: each candidate under each word of its names.
  const names = entries.map((e) => [e.l, ...(e.o || []), ...(e.s || [])].filter(Boolean));
  const hidden = entries.map((e, id) => [...new Set((e.h || []).filter((n) => n && !names[id].includes(n)))]);
  const nameWords = new Map();
  names.forEach((ns, id) => {
    for (const w of new Set([...ns, ...hidden[id]].flatMap(indexWords))) (nameWords.get(w) || nameWords.set(w, []).get(w)).push(id);
  });
  // Best first, for a word in pages: a name that starts with the word, then shorter names.
  const starts = (id, w) => [...names[id], ...hidden[id]].some((n) => normalize(n).startsWith(w));
  const n = shard(nameWords, maxNames, (ws) => {
    const ids = [...new Set(ws.flatMap((w) => nameWords.get(w)))];
    if (ws.length === 1) ids.sort((a, b) => (starts(b, ws[0]) - starts(a, ws[0])) || names[a][0].length - names[b][0].length || a - b);
    else ids.sort((a, b) => a - b);
    return ids.map((id) => (hidden[id].length ? [id, ...names[id], null, ...hidden[id]] : [id, ...names[id]]));
  }, (ids) => ids.length);
  for (const [key, data] of Object.entries(n.files)) write(`n/${pageKey(key)}`, data);
  // Definitions: each word, with the candidates whose definition has it.
  const defWords = new Map();
  entries.forEach((e, id) => {
    for (const w of new Set(indexWords(e.d))) if (w.length >= MIN_DEFINITION_WORD) (defWords.get(w) || defWords.set(w, []).get(w)).push(id);
  });
  const d = shard(defWords, maxIds, (ws) => Object.fromEntries(ws.sort().map((w) => [w, defWords.get(w)])), (ids) => ids.length);
  for (const [key, data] of Object.entries(d.files)) write(`d/${pageKey(key)}`, data);
  // The articles' texts: each word, with the sections that have it in their heading or text.
  const sections = [], owner = [];
  const textWords = new Map();
  entries.forEach((e, id) => {
    for (const s of e.t || []) {
      const at = sections.push([s.h, s.a, s.t]) - 1;
      owner.push(id);
      for (const w of new Set(indexWords(`${s.h} ${s.t}`))) if (w.length >= MIN_DEFINITION_WORD) (textWords.get(w) || textWords.set(w, []).get(w)).push(at);
    }
  });
  const t = sections.length ? shard(textWords, maxIds, (ws) => Object.fromEntries(ws.sort().map((w) => [w, textWords.get(w)])), (ids) => ids.length) : null;
  if (t) {
    for (const [key, data] of Object.entries(t.files)) write(`t/${pageKey(key)}`, data);
    write("texts", owner);
    for (let i = 0; i < sections.length; i += TEXT_CHUNK) write(`ts/${i / TEXT_CHUNK}`, sections.slice(i, i + TEXT_CHUNK));
  }
  const keys = (x) => ({ leaves: x.leaves, split: x.split, pages: x.pages });
  write("manifest", { chunk: CHUNK, count: entries.length, names: keys(n), defs: keys(d), ...(t ? { texts: keys(t) } : {}) });
  return out;
}

/**
 * The files that may have words starting with `word` (without "n/" or "d/"): the leaf whose key starts the
 * word, or, for a word shorter than the keys, the keys that start with it (the shortest, at most
 * MAX_CHILDREN: `short` says some were left out).
 */
function filesFor(word, { leaves, split, pages }) {
  const keys = [...leaves.filter((k) => word.startsWith(k) || k.startsWith(word)), ...split.filter((k) => k.startsWith(word))]
    .sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  const named = (k) => (pages[k] ? Array.from({ length: pages[k] }, (_, i) => `${fileKey(k)}.${i + 1}`) : [fileKey(k)]);
  return { files: keys.slice(0, MAX_CHILDREN).flatMap(named), short: keys.length > MAX_CHILDREN };
}

/** Per word, the ids of `kind` ("d" definitions, "t" texts) that have a word starting with it: [Set]. */
async function idsOf(ws, kind, keys, get) {
  const out = [];
  for (const w of ws) {
    const mine = new Set();
    for (const f of filesFor(w, keys).files) {
      for (const [word, list] of Object.entries(await get(`${kind}/${f}`))) if (word.startsWith(w)) for (const id of list) mine.add(id);
    }
    out.push(mine);
    if (!mine.size) break; // every word must be there
  }
  return out;
}

/** The piece of `text` that has most of the words `ws` together: [[text, found]], found for the words themselves. */
function snippet(text, ws, size = SNIPPET) {
  const parts = text.split(" ");
  const which = parts.map((p) => { const mine = indexWords(p); return ws.findIndex((w) => mine.some((x) => x.startsWith(w))); });
  let from = 0, best = 0;
  for (let i = 0; i < parts.length; i++) {
    if (which[i] < 0) continue;
    const seen = new Set();
    for (let j = i, n = 0; j < parts.length && n <= size * 0.7; n += parts[j++].length + 1) if (which[j] >= 0) seen.add(which[j]);
    if (seen.size > best) { best = seen.size; from = i; }
  }
  // Start where its sentence starts, or a few words before.
  let start = from;
  for (let n = 0; start > 0 && !/[.!?:·]$/.test(parts[start - 1]); start--) if ((n += parts[start - 1].length + 1) > size * 0.3) break;
  const out = [];
  const add = (t, found) => { const last = out[out.length - 1]; if (last && last[1] === found) last[0] += t; else out.push([t, found]); };
  if (start > 0) add("… ", false);
  let i = start;
  for (let n = 0; i < parts.length && (n <= size || i <= from); i++) {
    if (i > start) add(" ", false);
    add(parts[i], which[i] >= 0);
    n += parts[i].length + 1;
  }
  if (i < parts.length) add(" …", false);
  return out;
}

/**
 * Articles whose text has every word typed (of three letters or more), best first: those with all of them in one
 * section, then those with more such sections. [{id (the entry's), section: [heading, anchor, text]}].
 */
async function inTexts(ws, manifest, get, skip, limit) {
  const sets = ws.length ? await idsOf(ws, "t", manifest.texts, get) : [];
  if (!sets.length || sets.some((s) => !s.size)) return [];
  const owner = await get("texts");
  const articles = new Map(); // entry -> section -> how many of the words
  const words = new Map(); // entry -> which words
  sets.forEach((s, n) => {
    for (const at of s) {
      const id = owner[at];
      if (skip.has(id)) continue;
      const mine = articles.get(id) || articles.set(id, new Map()).get(id);
      mine.set(at, (mine.get(at) || 0) + 1);
      (words.get(id) || words.set(id, new Set()).get(id)).add(n);
    }
  });
  const found = [...articles].filter(([id]) => words.get(id).size === ws.length).map(([id, mine]) => {
    const [at, n] = [...mine].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    return { id, at, n, sections: [...mine.values()].filter((x) => x === n).length };
  }).sort((a, b) => b.n - a.n || b.sections - a.sections || a.id - b.id).slice(0, limit);
  return Promise.all(found.map(async ({ id, at }) => ({ id, section: (await get(`ts/${Math.floor(at / TEXT_CHUNK)}`))[at % TEXT_CHUNK] })));
}

/**
 * Find `text`: [{name, url, what, status, definition, via, searchOnly, group, where, module}], at most `limit`
 * (group, where and module only when the index has them); searchOnly is
 * true when `via` is a search-only name. An article found by its text has via "in the text", section (the heading
 * it is under, "" for the start), snippet (see above) and a url that leads to that section. `load(name)` gives the data of
 * the file search/<name> (a promise); files already loaded aren't loaded again.
 */
async function search(text, load, limit = LIMIT) {
  const q = new Query(text);
  if (q.empty) return { hits: [], short: false };
  const cache = new Map();
  const get = (name) => cache.get(name) || cache.set(name, load(name)).get(name);
  const manifest = await get("manifest");
  const first = q.words[0] || q.text;
  const found = new Map(); // id -> {tier, via, name}
  let short = false;

  // Names: the candidates with a word starting with the first word typed (find.js needs it in the name).
  const fromNames = async (files) => {
    let loaded = 0;
    for (const f of files) {
      if (found.size >= limit || loaded === MAX_FILES) return loaded < files.length; // a common word: the first pages have the best
      loaded++;
      for (const [id, ...row] of await get(`n/${f}`)) {
        if (found.has(id)) continue;
        const cut = row.indexOf(null);
        const names = cut < 0 ? row : [...row.slice(0, cut), ...row.slice(cut + 1)];
        const m = q.match(names, "", "", true, cut < 0 ? names.length : cut);
        if (m) found.set(id, { tier: m[0], via: m[1], searchOnly: !!m[2], name: names[0] });
      }
    }
    return false;
  };
  const nf = filesFor(first, manifest.names);
  short = (await fromNames(nf.files)) || nf.short;
  // Nothing: perhaps a typo in its first two letters ("trem" for "term"). Every key with its first letter.
  if (!found.size && first.length >= 4) {
    const again = filesFor(first[0], manifest.names).files.filter((f) => !nf.files.includes(f));
    await fromNames(again);
  }
  const longer = q.words.filter((x) => x.length >= MIN_DEFINITION_WORD);
  // Definitions: when the names don't give enough, candidates whose definition has every word typed.
  if (found.size < limit && q.inDefinition) {
    const [some, ...others] = await idsOf(longer, "d", manifest.defs, get);
    for (const id of [...some].filter((x) => others.every((s) => s.has(x))).sort((a, b) => a - b)) {
      if (!found.has(id)) found.set(id, { tier: 6, via: "", name: "" });
      if (found.size >= limit * 4) break;
    }
  }
  // As find.js ranks: by tier, then shorter names, then by name: the order of the ids.
  const all = [...found].sort(([a, x], [b, y]) => x.tier - y.tier || a - b);
  // Articles by their text, after everything else, but always a few: the names may fill the list.
  const texts = manifest.texts ? await inTexts(longer, manifest, get, new Set(all.slice(0, limit).map(([id]) => id)), Math.min(limit, MAX_TEXT_HITS)) : [];
  const ranked = all.slice(0, limit - Math.min(texts.length, KEPT_FOR_TEXT, limit - 1));
  const hits = [];
  for (const [id, f] of ranked) {
    const chunk = await get(`e/${Math.floor(id / manifest.chunk)}`);
    const [name, url, what, status, definition, group, where, module] = chunk[id % manifest.chunk];
    const hit = { name, url, what, status, definition, via: f.tier === 6 ? "in the definition" : f.via || "" };
    if (group) hit.group = group;
    if (where) hit.where = where;
    if (module) hit.module = module;
    if (f.searchOnly) hit.searchOnly = true;
    hits.push(hit);
  }
  for (const { id, section: [heading, anchor, body] } of texts.slice(0, limit - hits.length)) {
    const [name, url, what, status, , group, , module] = (await get(`e/${Math.floor(id / manifest.chunk)}`))[id % manifest.chunk];
    hits.push({ name, url: anchor ? `${url}#${anchor}` : url, what, status, definition: "", via: "in the text",
      ...(group ? { group } : {}), ...(module ? { module } : {}), section: heading, snippet: snippet(body, longer) });
  }
  return { hits, short };
}

return { CHUNK, fileKey, indexFiles, filesFor, snippet, search };
})();

// Loads the search index's files (search/<name>.js) as they are needed, with a <script> tag, so the search
// also works on a site opened from disk. Each file calls TermloomShard(name, data).
const root = document.body.dataset.root || "";
const files = new Map(); // name -> promise of its data
const waiting = new Map(); // name -> resolve
window.TermloomShard = (name, data) => {
  const done = waiting.get(name);
  waiting.delete(name);
  if (done) done(data);
  else files.set(name, Promise.resolve(data));
};
function load(name) {
  if (!files.has(name)) {
    files.set(name, new Promise((resolve, reject) => {
      waiting.set(name, resolve);
      const s = document.createElement("script");
      s.src = `${root}search/${name}.js?v=${document.body.dataset.v || ""}`; // ?v=: see code_version in site_html.py
      s.onload = () => s.remove();
      s.onerror = () => { s.remove(); files.delete(name); waiting.delete(name); reject(new Error(`The search index has no ${name}`)); };
      document.head.append(s);
    }));
  }
  return files.get(name);
}
window.TermloomSearch = { search: (text, limit) => __m_sitesearch.search(text, load, limit) };
})();
