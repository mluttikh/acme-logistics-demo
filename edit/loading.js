// The parts of the editor that load when they are first needed: the screens most visits don't open, and the libraries
// for articles and spreadsheets. Every other file loads before the first screen, so this is the only place with import():
// a file named here must not be imported by one that loads at the start (tests/test_editor_loading.py).
//
//   load(name)        a promise of the part's functions
//   loaded(name)      them, or null while it isn't loaded yet
//   loadRest(names)   load these too, one after another, while nothing else happens

const PARTS = {
  article: () => import("./articleview.js?v=4c94aac974"),
  articles: () => import("./articles.js?v=4c94aac974"), // Markdown and formulas
  board: () => import("./boardview.js?v=4c94aac974"),
  changes: () => import("./changesview.js?v=4c94aac974"), // your changes, and submitting them
  mapping: () => import("./mappingview.js?v=4c94aac974"),
  module: () => import("./moduleview.js?v=4c94aac974"), // a module's page, and making a new one
  ontology: () => import("./ontologyview.js?v=4c94aac974"),
  part: () => import("./partview.js?v=4c94aac974"), // one part of a term's page, edited in place
  pattern: () => import("./patternsview.js?v=4c94aac974"), // the form of a pattern: several terms and classes at once
  quickadd: () => import("./quickaddview.js?v=4c94aac974"), // opened by nav.js addTerm
  replaced: () => import("./replacedview.js?v=4c94aac974"), // what still rests on a source that was replaced
  review: () => import("./reviewroomview.js?v=4c94aac974"),
  rules: () => import("./termrulesview.js?v=4c94aac974"),
  settings: () => import("./settingsview.js?v=4c94aac974"),
  sheet: () => import("./sheet.js?v=4c94aac974"),
  source: () => import("./sourceview.js?v=4c94aac974"), // the project's sources: the list, and the form of one
  start: () => import("./startview.js?v=4c94aac974"), // a project without modules
  suggestion: () => import("./suggestionview.js?v=4c94aac974"), // a reader's suggestion, to accept or decline
  table: () => import("./tableview.js?v=4c94aac974"),
  term: () => import("./termview.js?v=4c94aac974"),
  workbook: () => import("./workbook.js?v=4c94aac974"),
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
