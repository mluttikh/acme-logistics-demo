// The parts of the editor that load when they are first needed: the screens most visits don't open, and the libraries
// for articles and spreadsheets. Every other file loads before the first screen, so this is the only place with import():
// a file named here must not be imported by one that loads at the start (tests/test_editor_loading.py).
//
//   load(name)        a promise of the part's functions
//   loaded(name)      them, or null while it isn't loaded yet
//   loadRest(names)   load these too, one after another, while nothing else happens

const PARTS = {
  article: () => import("./articleview.js?v=743f851c5c"),
  articles: () => import("./articles.js?v=743f851c5c"), // Markdown and formulas
  board: () => import("./boardview.js?v=743f851c5c"),
  mapping: () => import("./mappingview.js?v=743f851c5c"),
  module: () => import("./moduleview.js?v=743f851c5c"), // a module's page, and making a new one
  ontology: () => import("./ontologyview.js?v=743f851c5c"),
  part: () => import("./partview.js?v=743f851c5c"), // one part of a term's page, edited in place
  quickadd: () => import("./quickaddview.js?v=743f851c5c"), // opened by nav.js addTerm
  replaced: () => import("./replacedview.js?v=743f851c5c"), // what still rests on a source that was replaced
  review: () => import("./reviewroomview.js?v=743f851c5c"),
  rules: () => import("./termrulesview.js?v=743f851c5c"),
  settings: () => import("./settingsview.js?v=743f851c5c"),
  sheet: () => import("./sheet.js?v=743f851c5c"),
  source: () => import("./sourceview.js?v=743f851c5c"), // the project's sources: the list, and the form of one
  suggestion: () => import("./suggestionview.js?v=743f851c5c"), // a reader's suggestion, to accept or decline
  table: () => import("./tableview.js?v=743f851c5c"),
  term: () => import("./termview.js?v=743f851c5c"),
  workbook: () => import("./workbook.js?v=743f851c5c"),
};
/** @typedef {typeof PARTS} Parts */

/** @type {Record<string, any>} */
const have = {};
/** @type {Record<string, any>} */
const asked = {};

/** @template {keyof Parts} K @param {K} name @returns {Awaited<ReturnType<Parts[K]>> | null} */
export const loaded = (name) => have[name] || null;

/** @template {keyof Parts} K @param {K} name @returns {ReturnType<Parts[K]>} */
export function load(name) {
  asked[name] ||= PARTS[name]().then((x) => (have[name] = x), (e) => {
    asked[name] = null; // so that it is asked for again the next time
    console.error(e);
    throw new Error("a part of the editor couldn't be loaded. Check your connection, then reload the page");
  });
  return asked[name];
}

/** So that a screen opens at once, and a page left open while the website is built again has all its files from one
 * version. What can't be loaded now is asked for again when it is opened.
 * @param {(keyof Parts)[]} names */
export async function loadRest(names) {
  const quiet = () => new Promise((go) => { typeof requestIdleCallback === "function" ? requestIdleCallback(go, { timeout: 2000 }) : setTimeout(go, 200); });
  for (const name of names) {
    await quiet();
    await load(name).catch(() => {});
  }
}
