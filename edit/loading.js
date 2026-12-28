// The parts of the editor that load when they are first needed: the screens most visits don't open, and the libraries
// for articles and spreadsheets. Every other file loads before the first screen, so this is the only place with import():
// a file named here must not be imported by one that loads at the start (tests/test_editor_loading.py).
//
//   load(name)        a promise of the part's functions
//   loaded(name)      them, or null while it isn't loaded yet
//   loadRest(names)   load these too, one after another, while nothing else happens

const PARTS = {
  article: () => import("./articleview.js?v=b1e155af0d"),
  articles: () => import("./articles.js?v=b1e155af0d"), // Markdown and formulas
  board: () => import("./boardview.js?v=b1e155af0d"),
  mapping: () => import("./mappingview.js?v=b1e155af0d"),
  module: () => import("./moduleview.js?v=b1e155af0d"), // a module's page, and making a new one
  ontology: () => import("./ontologyview.js?v=b1e155af0d"),
  part: () => import("./partview.js?v=b1e155af0d"), // one part of a term's page, edited in place
  quickadd: () => import("./quickaddview.js?v=b1e155af0d"), // opened by nav.js addTerm
  replaced: () => import("./replacedview.js?v=b1e155af0d"), // what still rests on a source that was replaced
  review: () => import("./reviewroomview.js?v=b1e155af0d"),
  rules: () => import("./termrulesview.js?v=b1e155af0d"),
  settings: () => import("./settingsview.js?v=b1e155af0d"),
  sheet: () => import("./sheet.js?v=b1e155af0d"),
  source: () => import("./sourceview.js?v=b1e155af0d"), // the project's sources: the list, and the form of one
  suggestion: () => import("./suggestionview.js?v=b1e155af0d"), // a reader's suggestion, to accept or decline
  table: () => import("./tableview.js?v=b1e155af0d"),
  term: () => import("./termview.js?v=b1e155af0d"),
  workbook: () => import("./workbook.js?v=b1e155af0d"),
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
