(function () {
const __m_suggest = (() => {
"use strict";

// Suggest mode: what someone changed on a term's page, as a list of changes a steward can read and termloom
// can apply (edits.js parseLines; KGCL in spirit). One change per line:
//
//   - Name (en): "Pallet"                  set the name in a language ("none": remove that translation)
//   - Definition (nl): "Een platte ..."    the same for the definition and the scope note
//   - Scope note (en): none
//   - Add other name (en): "skid"          add or remove another name, an example or a usage rule
//   - Remove example (en): "A Euro pallet."
//   - Add broader term: "Shipping unit"    by name (or identifier); also related terms
//   - Remove related term: "Container"
//   - Add expert: "@ana-ops"               a GitHub user or team to ask about the term (experts.js)
//   - Add source: "ISO 445:2013"           where the definition comes from: a text, or a web address (a link)
//
// Texts are JSON strings, so quotes and line breaks in them are kept exactly.

const SEVERAL = "Several changes (listed)"; // the value of "What should change?" for such a list
const ONE = [["labels", "Name"], ["definitions", "Definition"], ["scope", "Scope note"]];
const MANY = [["synonyms", "other name"], ["examples", "example"], ["usage", "usage rule"]];
const REFS = [["broader", "broader term"], ["related", "related term"], ["experts", "expert"], ["sources", "source"]];

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const list = (xs) => {
  const out = [];
  for (const x of xs || []) { const c = clean(x); if (c && !out.some((o) => o.toLowerCase() === c.toLowerCase())) out.push(c); }
  return out;
};
const has = (xs, x) => xs.some((o) => o.toLowerCase() === x.toLowerCase());

/** The values of a term's fields as Suggest mode edits them, from its page's JSON (c/<slug>.json) and the
 * names of its broader and related terms: {labels, definitions, scope: {lang: text}, synonyms, examples,
 * usage: {lang: [text]}, broader, related: [name], experts: [@name], sources: [text or web address]}. */
function fieldsOf(json, names = {}) {
  const ex = json.examples && !Array.isArray(json.examples) && json.examples.texts ? json.examples.texts : json.examples || {};
  return {
    labels: { ...(json.labels || {}) }, definitions: { ...(json.definitions || {}) }, scope: { ...(json.scope || {}) },
    synonyms: Object.fromEntries(Object.entries(json.synonyms || {}).map(([l, v]) => [l, [...v]])),
    examples: Object.fromEntries(Object.entries(ex).map(([l, v]) => [l, [...v]])),
    usage: Object.fromEntries(Object.entries(json.usage || {}).map(([l, v]) => [l, [...v]])),
    broader: (json.broader || []).map((i) => names[i] || i), related: (json.related || []).map((i) => names[i] || i),
    experts: [...(json.experts || [])],
    sources: (json.sources || []).map((x) => x.words || x.url || x.text),
  };
}

/** The changes from `before` to `after` (both as fieldsOf gives them), as lines; languages in this order. */
function changeLines(before, after, languages) {
  const out = [];
  const langs = [...languages, ...new Set([...Object.keys(after.labels || {}), ...Object.keys(after.definitions || {})])]
    .filter((l, i, a) => l && a.indexOf(l) === i);
  for (const lang of langs) {
    for (const [key, word] of ONE) {
      const a = clean((before[key] || {})[lang]), b = clean((after[key] || {})[lang]);
      if (a !== b) out.push(`- ${word} (${lang}): ${b ? JSON.stringify(b) : "none"}`);
    }
  }
  for (const [key, word] of MANY) {
    for (const lang of langs) {
      const a = list((before[key] || {})[lang]), b = list((after[key] || {})[lang]);
      for (const x of b) if (!has(a, x)) out.push(`- Add ${word} (${lang}): ${JSON.stringify(x)}`);
      for (const x of a) if (!has(b, x)) out.push(`- Remove ${word} (${lang}): ${JSON.stringify(x)}`);
    }
  }
  for (const [key, word] of REFS) {
    const a = list(before[key]), b = list(after[key]);
    for (const x of b) if (!has(a, x)) out.push(`- Add ${word}: ${JSON.stringify(x)}`);
    for (const x of a) if (!has(b, x)) out.push(`- Remove ${word}: ${JSON.stringify(x)}`);
  }
  return out;
}

return { SEVERAL, fieldsOf, changeLines };
})();
const __m_suggestview = (() => {
"use strict";
const { SEVERAL, changeLines, fieldsOf } = __m_suggest;
// Suggest mode on a term's page (the website): every field of the term, editable, in a dialog; what changes
// is listed as you type (suggest.js), and sent as one suggestion: through the feedback form when the site has
// the feedback bot, else through GitHub's form. Bundled as assets/suggest.js; runs when the page loads.



const LIMIT = 4000; // what the feedback bot and GitHub's form take

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}

function languageName(code) {
  // in the website's own language, as the rest of the page
  try { return new Intl.DisplayNames([document.documentElement.lang || "en"], { type: "language" }).of(code) || code; } catch (e) { return code; }
}

const lines = (text) => text.split("\n").map((s) => s.trim()).filter(Boolean);

async function load(button) {
  const d = button.dataset;
  const json = await fetch(d.json).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.statusText))));
  const names = {};
  await Promise.all([...(json.broader || []), ...(json.related || [])].map(async (iri) => {
    const slug = iri.startsWith(d.base) ? iri.slice(d.base.length) : "";
    names[iri] = iri.split(/[/#]/).pop();
    if (!slug) return;
    try { const r = await fetch(`${d.root}c/${slug}.json`); if (r.ok) names[iri] = (await r.json()).name || names[iri]; } catch (e) { /* the id will do */ }
  }));
  return fieldsOf(json, names);
}

function open(button) {
  const d = button.dataset;
  const languages = (d.languages || "en").split(",");
  let before = null, inputs = [];
  const status = el("p", { class: "fb-status", role: "status", "aria-live": "polite" }, "Loading…");
  const list = el("ul", { class: "sg-changes" });
  const next = el("button", { type: "button", class: "btn primary", disabled: true }, d.gh && !d.bot ? "Continue on GitHub" : "Next: say why");
  const body = el("div", { class: "sg-fields" });
  const dialog = el("dialog", { class: "fb-dialog sg-dialog", "aria-labelledby": "sg-heading" },
    el("div", { class: "fb-form" }, // the feedback form's look
      el("div", { class: "fb-head" }, el("h2", { id: "sg-heading" }, `Suggest a change to ${d.label}`),
        el("button", { type: "button", class: "fb-close", "aria-label": "Close", onclick: () => dialog.close() }, "×")),
      el("p", { class: "muted small" }, "Change anything below. Nothing changes on the website until the people who maintain it accept your suggestion."),
      body, el("h3", {}, "Your changes"), list, status,
      el("div", { class: "fb-actions" }, next, el("button", { type: "button", class: "btn", onclick: () => dialog.close() }, "Cancel"))));
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");

  const after = () => {
    const f = { labels: {}, definitions: {}, scope: {}, synonyms: {}, examples: {}, usage: {}, broader: [], related: [], experts: [], sources: [] };
    for (const [key, lang, input] of inputs) {
      if (key === "broader" || key === "related" || key === "experts" || key === "sources") f[key] = lines(input.value);
      else if (key === "synonyms" || key === "examples" || key === "usage") f[key][lang] = lines(input.value);
      else f[key][lang] = input.value;
    }
    return f;
  };
  const changes = () => (before ? changeLines(before, after(), languages) : []);
  const update = () => {
    const found = changes();
    list.replaceChildren(...(found.length ? found.map((l) => el("li", {}, l.replace(/^- /, ""))) : [el("li", { class: "muted" }, "None yet.")]));
    const text = found.join("\n");
    next.disabled = !found.length || text.length > LIMIT;
    status.className = text.length > LIMIT ? "fb-status error" : "fb-status";
    status.textContent = text.length > LIMIT ? "That is more than one suggestion can hold: send part of it now, and the rest after." : "";
  };

  load(button).then((fields) => {
    before = fields;
    const field = (label, hint, key, lang, value, rows) => {
      const input = el(rows ? "textarea" : "input", { rows: rows || null, maxlength: 2000, lang: lang || null, oninput: update });
      input.value = value;
      inputs.push([key, lang, input]);
      return el("label", {}, label, hint ? el("span", { class: "muted" }, ` ${hint}`) : null, input);
    };
    const group = (lang) => [
      field("Name", "", "labels", lang, fields.labels[lang] || ""),
      field("Definition", "", "definitions", lang, fields.definitions[lang] || "", 3),
      field("Other names", "one per line", "synonyms", lang, (fields.synonyms[lang] || []).join("\n"), 2),
      field("Examples", "one per line", "examples", lang, (fields.examples[lang] || []).join("\n"), 2),
      field("Scope note", "what it includes or excludes", "scope", lang, fields.scope[lang] || "", 2),
      field("Usage rules", "how it is used: what to use for what, and why; one per line", "usage", lang, (fields.usage[lang] || []).join("\n"), 3),
    ];
    const [first, ...others] = languages;
    body.replaceChildren(
      el("fieldset", {}, el("legend", { class: "label" }, languageName(first)), group(first)),
      ...others.map((l) => el("details", {}, el("summary", {}, `In ${languageName(l)}`), el("fieldset", {}, group(l)))),
      el("fieldset", {}, el("legend", { class: "label" }, "Place and links"),
        field("Broader terms", "names, one per line", "broader", "", fields.broader.join("\n"), 2),
        field("Related terms", "names, one per line", "related", "", fields.related.join("\n"), 2),
        field("Experts", "who to ask about it: GitHub users such as @ana-ops, one per line", "experts", "", fields.experts.join("\n"), 2),
        field("Sources", "where the definition comes from: a standard, a contract or a web address; one per line", "sources", "", fields.sources.join("\n"), 2)));
    update();
    const firstInput = body.querySelector("input, textarea");
    if (firstInput) firstInput.focus();
  }).catch(() => {
    status.className = "fb-status error";
    status.textContent = "This term's details couldn't be loaded. Choose Describe it in words instead.";
  });

  next.addEventListener("click", () => {
    const text = changes().join("\n");
    if (!text) return;
    dialog.close();
    if (d.bot) { // the feedback form, with the changes filled in: the person adds why, and their name
      const form = document.getElementById("fb-form");
      document.querySelector('[data-fb-open="change"]').click();
      form.elements.field.value = SEVERAL;
      form.elements.proposed.value = text;
      form.elements.why.focus();
    } else if (d.gh) {
      const url = new URL(d.gh);
      url.searchParams.set("field", SEVERAL);
      url.searchParams.set("proposed", text);
      window.open(url.toString(), "_blank", "noopener");
    }
  });
}

document.querySelectorAll("[data-suggest-open]").forEach((b) => {
  b.hidden = false;
  b.addEventListener("click", () => open(b));
});

return {  };
})();
})();
