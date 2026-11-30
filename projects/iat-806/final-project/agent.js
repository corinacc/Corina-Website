// agent.js
// Scroll version: question -> AI keywords -> real paper (full text from Europe PMC, or an abstract;
// if none, the AI writes one) -> AI advice from the paper's own words
// -> words fade as you scroll -> only the orange-red advice words stay.

// Every paper is sorted into these six parts, in this order on the page
const ORDER = ["abstract", "introduction", "methods", "results", "discussion", "conclusion"];
const LABEL = {
  abstract: "Abstract",
  introduction: "Introduction",
  methods: "Methods",
  results: "Results",
  discussion: "Discussion",
  conclusion: "Conclusion",
};
const FULL_CAP = 700; // the AI reads up to this many words of each part
const SHOW_ALL = 450; // a paper shorter than this is shown whole; a longer one is cut down
const $ = (id) => document.getElementById(id);
let words = [];
let picks = []; // the kept words, in the order of the advice sentence

// start blank: these are filled in after the user asks a question
let PAPER = null; // { title, journal, year, url, sections }
let ADVICE = ""; // the AI's one-line advice

function parseAbstract(raw) {
  const html = raw.replace(/<\/?(sup|sub|i|b|em|strong|span)[^>]*>/gi, "");
  let parts = [];
  if (/<h4>/i.test(html)) {
    html.split(/<h4>/i).forEach((chunk) => {
      const [label, body] = chunk.split(/<\/h4>/i);
      if (body !== undefined)
        parts.push({ label: strip(label), text: strip(body) });
      else if (strip(chunk)) parts.push({ label: "", text: strip(chunk) });
    });
  } else {
    const text = strip(html);
    const bits = text.split(/(?:^|\s)([A-Z][A-Z ,&\/-]{2,40}):\s+/);
    if (bits.length > 2) {
      if (bits[0].trim()) parts.push({ label: "", text: bits[0].trim() });
      for (let i = 1; i < bits.length; i += 2)
        parts.push({ label: bits[i], text: bits[i + 1].trim() });
    } else {
      // no labels: it's one abstract; its last two sentences become the conclusion
      const s = splitSentences(text);
      parts.push({ label: "Abstract", text: s.slice(0, -2).join(" ") });
      parts.push({ label: "Conclusion", text: s.slice(-2).join(" ") });
    }
  }
  return parts
    .filter((p) => p.text)
    .map((p) => ({ ...p, section: mapSection(p.label) }));
}

// a heading ("2. Materials and Methods", "BACKGROUND") -> one of the six parts.
// A heading we don't know goes to `fallback`.
function mapSection(label, fallback = "introduction") {
  const l = label.toLowerCase();
  if (/^abstract|summary/.test(l)) return "abstract";
  if (/conclusion|interpret|implication/.test(l)) return "conclusion";
  if (/discussion|limitation|strength/.test(l)) return "discussion";
  if (/result|finding/.test(l)) return "results";
  if (
    /method|material|design|participant|population|patient|subject|search|data source|selection|eligib|setting|measure|statistic|procedure/.test(l)
  )
    return "methods";
  if (/intro|background|objective|aim|purpose|context|rationale/.test(l))
    return "introduction";
  return fallback;
}

// put the parts in the six-part order, join pieces of the same part,
// and keep at most FULL_CAP words of each
function organize(parts) {
  return ORDER.map((section) => ({
    section,
    text: capWords(
      parts.filter((p) => p.section === section).map((p) => p.text).join(" "),
      FULL_CAP,
    ),
  })).filter((s) => s.text);
}
function capWords(text, max) {
  const out = [];
  let count = 0;
  for (const s of splitSentences(text)) {
    count += s.split(/\s+/).length;
    if (out.length && count > max) break;
    out.push(s);
  }
  return out.join(" ");
}
const wordCount = (sections) =>
  sections.reduce((n, s) => n + s.text.split(/\s+/).length, 0);

// A full paper is too long for the screen. Show the first 2 sentences of each
// part, plus the sentences that hold the advice words (so they can turn orange).
// "…" marks where sentences were skipped.
function excerpt(full, advice) {
  const sents = full.map((s) => splitSentences(s.text));
  const keep = sents.map((list) => new Set(list.slice(0, 2).map((_, i) => i)));
  const shown = new Set();
  const show = (k, i) => {
    keep[k].add(i);
    sents[k][i].split(/\s+/).forEach((w) => shown.add(norm(w)));
  };
  keep.forEach((set, k) => set.forEach((i) => show(k, i)));

  // look for each missing advice word, conclusion first
  const lookIn = ORDER; // from the top of the paper down
  for (const w of advice.split(/\s+/).map(norm).filter(Boolean)) {
    if (shown.has(w)) continue;
    search: for (const name of lookIn) {
      const k = full.findIndex((s) => s.section === name);
      if (k < 0) continue;
      for (let i = 0; i < sents[k].length; i++) {
        if (sents[k][i].split(/\s+/).some((x) => norm(x) === w)) {
          show(k, i);
          break search;
        }
      }
    }
  }

  return full.map((s, k) => {
    const idx = [...keep[k]].sort((a, b) => a - b);
    const text = idx
      .map((i, j) => (j > 0 && i > idx[j - 1] + 1 ? "… " : "") + sents[k][i])
      .join(" ");
    const more = idx[idx.length - 1] < sents[k].length - 1 ? " …" : "";
    return { section: s.section, text: text + more };
  });
}

function strip(s) {
  const el = document.createElement("textarea");
  el.innerHTML = String(s).replace(/<[^>]+>/g, " ");
  return el.value.replace(/\s+/g, " ").trim();
}
function splitSentences(text) {
  return text.split(/(?<=[.!?])\s+(?=[A-Z(])/).filter((s) => s.trim());
}
// "3,500" -> "3500", "Pressure." -> "pressure"
const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/* =========================================================
   3. AI writes advice using ONLY words from the paper
   ========================================================= */
async function makeAdvice(question, paper, key) {
  // the AI reads every part of the paper (paper.full), not only the abstract
  const vocab = new Set(
    paper.full.flatMap((s) => s.text.split(/\s+/).map(norm)),
  );
  const abstract = paper.full
    .map((s) => `${LABEL[s.section].toUpperCase()}: ${s.text}`)
    .join("\n\n");
  let prompt = `A user asked: "${question}"
Read the article below. What advice would you give this user?
Give a advice, made from words in the article and less than 20 words.
If the article gives a dose or an amount (how much, how often, how long, for example "2 apples", "300 mg", "daily", "8 weeks"), keep it in the advice, with the article's exact numbers.

ARTICLE:
${abstract}`;

  let answer = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    answer = firstLine(await chat(prompt, key));
    const missing = answer
      .split(/\s+/)
      .filter((w) => norm(w) && !vocab.has(norm(w)));
    if (!missing.length) return answer;
    // tell the AI which words broke the rule and try again
    prompt += `\n\nYour answer "${answer}" used words that are not in the article: ${missing.join(", ")}. Please use words from the article.`;
  }
  // last resort: drop the words that are not in the paper
  return answer
    .split(/\s+/)
    .filter((w) => vocab.has(norm(w)))
    .join(" ");
}
function firstLine(text) {
  const line =
    text
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean) || "";
  return line
    .replace(/^(advice|answer)\s*:\s*/i, "")
    .replace(/^["“'*]+|["”'*]+$/g, "")
    .trim();
}

/* =========================================================
   4a. Render: every word becomes two spans
       .w = floats (swims)   .t = fades
   ========================================================= */
function rand(min, max) {
  return min + Math.random() * (max - min);
}

function render() {
  const paper = $("paper");
  paper.innerHTML = "";
  paper.className = "paper";
  words = [];
  // the authority line: what kind of study, which journal, when, by whom
  const authority = document.createElement("div");
  authority.id = "pauth";
  authority.className = "authority";
  authority.textContent = (
    PAPER.ai || PAPER.filled
      ? ["Authority by AI", PAPER.type, PAPER.year] // the AI wrote it (all or part)
      : [PAPER.type, PAPER.journal, PAPER.year, PAPER.authors]
  )
    .filter(Boolean)
    .join(" · ");
  paper.appendChild(authority);

  const title = document.createElement("h2");
  title.id = "ptitle";
  title.textContent = PAPER.title;
  paper.appendChild(title);

  let sentIndex = 0;
  PAPER.sections.forEach((sec, secIndex) => {
    const h3 = document.createElement("h3");
    h3.textContent = LABEL[sec.section];
    const p = document.createElement("p");
    paper.append(h3, p);
    splitSentences(sec.text).forEach((sentence) => {
      sentence.split(/\s+/).forEach((word) => {
        const w = document.createElement("span");
        w.className = "w";
        // random swimming path for each word
        w.style.setProperty("--sd", rand(2.5, 5).toFixed(2) + "s");
        w.style.setProperty("--sdl", (-rand(0, 5)).toFixed(2) + "s");
        w.style.setProperty("--ax", rand(1, 4).toFixed(1) + "px");
        w.style.setProperty("--ay", rand(1, 5).toFixed(1) + "px");
        w.style.setProperty("--ar", rand(-3, 3).toFixed(1) + "deg");
        w.style.setProperty("--gx", rand(-30, 30).toFixed(0) + "px");
        const t = document.createElement("span");
        t.className = "t";
        t.textContent = word;
        w.appendChild(t);
        p.append(w, " ");
        words.push({
          el: w,
          text: word,
          norm: norm(word),
          section: sec.section,
          secIndex,
          sentIndex,
          h3,
        });
      });
      sentIndex++;
    });
  });
  fitText();
}

// shrink the font until the whole article fits in the stage
function fitText() {
  const paper = $("paper");
  let size = 19;
  paper.style.fontSize = size + "px";
  while (paper.scrollHeight > paper.clientHeight && size > 10) {
    size -= 0.5;
    paper.style.fontSize = size + "px";
  }
}

/* =========================================================
   4b. Find each advice word inside the article -> make it orange-red
   ========================================================= */
function matchAdvice() {
  picks = [];
  const used = new Set();
  let pointer = 0; // start from the top of the paper
  const adviceWords = ADVICE.split(/\s+/).filter((w) => norm(w));

  adviceWords.forEach((aw, i) => {
    const n = norm(aw);
    const all = words.map((w, idx) => ({ w, idx })).filter((x) => x.w.norm === n);
    const free = all.filter((x) => !used.has(x.idx));
    // the next place after the last word > anywhere
    // (if the word is already used, e.g. "with" twice, reuse it)
    const pick = free.find((x) => x.idx >= pointer) || free[0] || all[0];
    if (!pick) return;
    used.add(pick.idx);
    pointer = pick.idx + 1;
    pick.w.red = true;
    pick.w.el.classList.add("red");
    // how the word looks in the final sentence
    let display = aw.replace(/^[("'“]+|[.,;:!?)"'”]+$/g, "");
    if (i === 0) display = display[0].toUpperCase() + display.slice(1);
    if (i === adviceWords.length - 1) display += ".";
    picks.push({ w: pick.w, display });
  });
}

/* =========================================================
   4c. At the end, the kept words fly together into one sentence
   ========================================================= */
let assembled = false;

function assemble() {
  assembled = true;
  const stage = $("stage");
  const sr = stage.getBoundingClientRect();
  const line = $("finalLine");
  line.innerHTML = "";
  // write the sentence (invisible) to measure where each word should land
  picks.forEach((p) => {
    const s = document.createElement("span");
    s.textContent = p.display;
    line.append(s, " ");
  });
  const targets = [...line.querySelectorAll("span")].map((s) => s.getBoundingClientRect());

  picks.forEach((p, i) => {
    const src = p.w.el.querySelector(".t");
    const r = src.getBoundingClientRect();
    const target = targets[i];
    // a copy of the word starts where the word is in the paper...
    const clone = document.createElement("span");
    clone.className = "clone";
    clone.textContent = p.display;
    clone.style.left = r.left - sr.left + "px";
    clone.style.top = r.top - sr.top + "px";
    clone.style.fontSize = getComputedStyle(src).fontSize;
    clone.style.transitionDelay = i * 0.12 + "s";
    stage.appendChild(clone);
    p.w.el.classList.add("lifted");
    // ...and slides and grows into its place in the sentence
    const scale = target.height / r.height;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clone.style.transform = `translate(${target.left - r.left}px, ${target.top - r.top}px) scale(${scale})`;
      }),
    );
  });

  // when every word has landed, show the real sentence and remove the copies
  window._asmTimer = setTimeout(() => {
    line.classList.add("on");
    $("finalSource").classList.add("on"); // then where it came from
    document.querySelectorAll(".clone").forEach((c) => c.remove());
  }, 2400 + picks.length * 120);
}

// scrolling back up: put the words back in the paper
function unassemble() {
  assembled = false;
  clearTimeout(window._asmTimer);
  document.querySelectorAll(".clone").forEach((c) => c.remove());
  words.forEach((w) => w.el.classList.remove("lifted"));
  $("finalLine").classList.remove("on");
  $("finalSource").classList.remove("on");
}

/* ---------- the order words fade: what the AI throws away first ----------
   0. small words and uncertain words (the, of, however... / may, suggest, limited...)
   1. all the other words (not in any group)
   2. limitations (sentences about small samples, bias, "not significant"...)
   3. important words last: the conclusion, words from the question, the title,
      words repeated many times, and sentences the authors flag ("importantly", "we found"...)
   Inside each group, the middle of the paper goes first, then outward. */
const SMALL = new Set(
  ("the a an and or but nor of in on at to for with by from as is are was were be been being " +
    "this that these those it its their there which who whom whose than then also both between " +
    "into during after before over under such has have had we our us they them he she his her " +
    "however thus therefore moreover furthermore whereas while although though because so each " +
    "all any per via among within about without across up out other more most very").split(" "),
);
const UNSURE = new Set(
  ("may might could can possibly possible potential potentially likely unlikely suggest suggests " +
    "suggested suggesting appear appears appeared seem seems seemed uncertain uncertainty unclear " +
    "limited insufficient inconclusive preliminary further warranted needed modest mixed " +
    "inconsistent controversial perhaps approximately estimated associated association").split(" "),
);
const LIMITATION =
  /limitation|small sample|sample size|not significant|non-?significant|did not|was not|were not|caution|bias|confound|cannot|should be interpreted|generali[sz]|short follow|underpowered|self-report/i;
const SIGNAL =
  /our main|main contribution|we propose|importantly|significantly|notably|in particular|key finding|we found|we show|we demonstrate|for the first time|novel|crucial|essential|strongly/i;
const SIGNAL_WORDS = new Set(
  "importantly significantly notably novel crucial essential strongly key main".split(" "),
);

const stem = (w) => w.replace(/(ies|es|s)$/, "");
let QUESTION = ""; // set in ask()

function fadeGroup(w, ctx) {
  if (SMALL.has(w.norm) || UNSURE.has(w.norm) || !w.norm) return 0; // first
  if (LIMITATION.test(ctx.sentence[w.sentIndex])) return 2;
  if (
    w.section === "conclusion" || // in the conclusion
    ctx.related.has(stem(w.norm)) || // from the question
    ctx.title.has(stem(w.norm)) || // in the title
    ctx.count[w.norm] >= 3 || // repeated many times
    SIGNAL_WORDS.has(w.norm) ||
    SIGNAL.test(ctx.sentence[w.sentIndex]) // the authors say it's important
  )
    return 3; // last
  return 1; // all the other words
}

/* ---------- scroll drives the timeline: t goes 0 -> 100 ---------- */
function schedule(aiOrder) {
  const content = (text) =>
    text.split(/\s+/).map(norm).filter((n) => n.length > 2 && !SMALL.has(n)).map(stem);
  const ctx = {
    related: new Set(content(QUESTION + " " + SEARCH_TERMS.join(" "))),
    title: new Set(content(PAPER.title)),
    count: {},
    sentence: {},
  };
  words.forEach((w) => {
    ctx.count[w.norm] = (ctx.count[w.norm] || 0) + 1;
    ctx.sentence[w.sentIndex] = (ctx.sentence[w.sentIndex] || "") + " " + w.text;
  });

  const middle = words.length / 2;
  const order = words
    .filter((w) => !w.red)
    .map((w) => ({
      w,
      group: fadeGroup(w, ctx),
      // distance from the middle (0 to 1) plus a little randomness
      spread: Math.abs(words.indexOf(w) - middle) / words.length + rand(0, 0.2),
    }))
    .sort((a, b) => a.group - b.group || a.spread - b.spread)
    .map((x) => x.w);

  // each word gets a place from 0 (first to go) to 1 (last to go)
  const place = new Map(order.map((w, k) => [w, k / order.length]));
  // the AI decided the order: use its order instead.
  // (A word the AI forgot keeps its place from the rules above.)
  if (aiOrder) aiOrder.forEach((w, k) => place.set(w, k / aiOrder.length));

  // spread them evenly over the scroll, from 6% to 72%
  [...place.keys()]
    .sort((a, b) => place.get(a) - place.get(b))
    .forEach((w, k, all) => (w.at = 6 + (k / all.length) * 66));
}

/* ---------- the AI decides which sentences disappear first ----------
   Every sentence gets a number. The AI returns the numbers in the order
   the sentences should disappear: least important for its advice first.
   Inside a sentence, the words go in a random order. */
async function aiFadeOrder(key) {
  // the sentences on screen, each one a list of words
  const sentences = [...new Set(words.map((w) => w.sentIndex))].map((si) =>
    words.filter((w) => w.sentIndex === si),
  );
  const text = sentences
    .map((group, i) => `[${i}] ${group.map((w) => w.text).join(" ")}`)
    .join("\n");
  const prompt = `A user asked: "${QUESTION}"
You read the paper below and gave this advice: "${ADVICE}"
Every sentence of the paper has a number in [brackets].
Decide the order in which the sentences disappear, from the sentence that matters least to you to the sentence that matters most.
Return ONLY a JSON array with all the numbers from 0 to ${sentences.length - 1}, each one once, in that order. For example: [4, 0, 11, ...]

PAPER:
${text}`;
  try {
    const answer = await chat(prompt, key);
    const start = answer.indexOf("[");
    const end = answer.lastIndexOf("]");
    const numbers = answer.slice(start, end + 1).match(/\d+/g) || [];
    const seen = new Set();
    const order = [];
    for (const n of numbers) {
      const k = Number(n);
      if (k < sentences.length && !seen.has(k)) {
        seen.add(k);
        // this sentence's words (not the red ones), shuffled
        const group = sentences[k].filter((w) => !w.red).sort(() => Math.random() - 0.5);
        order.push(...group);
      }
    }
    console.log(`AI ordered ${seen.size} of ${sentences.length} sentences:`, [...seen]);
    // less than half: the answer is broken, use the rules instead
    return seen.size >= sentences.length / 2 ? order : null;
  } catch (e) {
    console.warn("AI fade order failed, using the rules:", e);
    return null;
  }
}

function apply(t) {
  words.forEach((w) => {
    if (w.red) return;
    const gone = t >= w.at; // reversible: scroll up brings words back
    if (gone !== !!w.gone) {
      w.gone = gone;
      w.el.classList.toggle("gone", gone);
    }
  });
  [...new Set(words.map((w) => w.h3))].forEach((h3) => {
    h3.classList.toggle(
      "faded",
      words.filter((w) => w.h3 === h3 && !w.red).every((w) => w.gone),
    );
  });
  $("ptitle").classList.toggle("faded", t >= 76);
  $("pauth").classList.toggle("faded", t >= 78); // the authority goes last
  if (t >= 84 && !assembled) assemble();
  if (t < 82 && assembled) unassemble();
}

function onScroll() {
  if (!PAPER) return; // nothing to animate yet
  // how far the page has scrolled through the scroller, from 0 to 1
  const box = $("scroller").getBoundingClientRect();
  const range = box.height - innerHeight;
  const p = Math.min(1, Math.max(0, -box.top / range));
  apply(p * 100);
}

const API_URL = "https://openrouter.ai/api/v1/chat/completions";
const MODEL = "nvidia/nemotron-3.5-super-vl:free";
const EPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";

async function chat(prompt, key) {
  let response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: "user", content: prompt }],
      }),
    });
  } catch (e) {
    throw new Error(
      "Could not reach OpenRouter (" +
        e.message +
        "). Check internet, ad blocker, or open the page through Live Server / GitHub Pages, not as a file.",
    );
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || response.statusText);
  const text = data.choices?.[0]?.message?.content || "";
  // remove any <think> block, keep the first real line
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

/* ---------- find a real paper ----------
   Try Europe PMC first. If it's down or finds nothing, try the next library,
   and so on down the list. */
// [the name shown on screen (who runs it), the search function]
const LIBRARIES = [
  ["Europe PubMed Central full papers, European Bioinformatics Institute", findFullTextEPMC], // the whole paper (open-access only)
  ["Europe PubMed Central, European Bioinformatics Institute", findPaperEPMC], // from here on: abstract only
  ["PubMed, United States National Library of Medicine", findPaperPubMed],
  ["OpenAlex, open catalog of world research", findPaperOpenAlex],
  ["Semantic Scholar, Allen Institute for Artificial Intelligence", findPaperSemanticScholar],
  ["Crossref, official Digital Object Identifier registry", findPaperCrossref],
  ["ClinicalTrials.gov, United States National Institutes of Health", findPaperClinicalTrials],
  ["Directory of Open Access Journals", findPaperDOAJ],
];

// set by findPaper, used by rankPapers
let SEARCH_TERMS = []; // the search words
let EXCLUDE = []; // words that mean a different thing ("cider", "vinegar" for apple)

// fetch, but give up after 12 seconds so one slow library can't block the rest
async function fetchWithTimeout(url, ms = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { signal: controller.signal });
  } catch (e) {
    if (e.name === "AbortError") throw new Error("took too long");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// keywords look like "apple consumption health NOT cider vinegar".
// onTry(name) is called before each library, so the page can show where it's searching.
async function findPaper(keywords, onTry = () => {}) {
  const [want, not = ""] = keywords.split(/\bNOT\b/);
  const words = (text) =>
    text.replace(/[^\w\s-]/g, " ").trim().split(/\s+/).filter(Boolean);
  const terms = words(want).slice(0, 5);
  SEARCH_TERMS = terms;
  EXCLUDE = words(not).filter((w) => w.length > 2);
  // the paper must really be about this word (what the user asked about)
  const main = terms[0];
  for (const [name, search] of LIBRARIES) {
    onTry(name);
    try {
      const paper = await search(terms, main);
      if (paper) {
        paper.full = organize(paper.sections); // the six parts the AI reads
        return paper;
      }
    } catch (e) {
      console.warn(name + " failed:", e);
    }
  }
  return null; // nothing found anywhere: ask() lets the AI write one
}

// does this text mention the word? ("apple" also matches "apples")
function mentions(text, word) {
  const w = word.replace(/[^\w-]/g, "");
  return new RegExp(`\\b${w}(s|es)?\\b`, "i").test(text);
}

// search queries from strict to loose: all words, then just the main word
function searchSteps(terms, main, review, any) {
  // "NOT (cider OR vinegar)": leave out papers about something else
  const not = EXCLUDE.length ? ` NOT (${EXCLUDE.join(" OR ")})` : "";
  const all = `(${terms.join(" AND ")})${not}`;
  const one = `${main}${not}`;
  return [review(all), any(all), review(one), any(one)];
}

// simple rule: a paper only counts if the main word is in its TITLE
// ("apple" in the title, not just somewhere in the text).
// Papers whose abstract has a conclusion come first.
// A title with an excluded word ("Apple Cider Vinegar") doesn't count.
// Then: more search words in the title first, then an abstract with a conclusion.
function rankPapers(papers, main) {
  const about = papers.filter(
    (p) => mentions(p.title, main) && !EXCLUDE.some((x) => mentions(p.title, x)),
  );
  const score = (p) =>
    SEARCH_TERMS.filter((t) => mentions(p.title, t)).length * 2 +
    (/conclusion/i.test(p.abstract) ? 1 : 0);
  return about
    .map((p, i) => ({ p, i, s: score(p) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.p);
}
const pickBest = (papers, main) => rankPapers(papers, main)[0];

// a good abstract: not too short, not too long
// "Aburto NJ, Hanson S, Gutierrez H, et al."
function shortAuthors(names) {
  names = names.filter(Boolean);
  if (names.length <= 3) return names.join(", ");
  return names.slice(0, 3).join(", ") + ", et al.";
}
// the strongest kind of study in the list, e.g. "Systematic Review"
function studyType(types) {
  const order = [
    "Meta-Analysis",
    "Systematic Review",
    "Randomized Controlled Trial",
    "Clinical Trial",
    "Review",
  ];
  // "systematic-review" and "Systematic Review" count as the same
  const same = (a, b) =>
    a.toLowerCase().replace(/[-_]/g, " ") ===
    b.toLowerCase().replace(/[-_]/g, " ");
  return order.find((t) => types.some((x) => same(x, t))) || "";
}

const goodLength = (text) => text.length > 400 && text.length < 4000;

// The whole paper from Europe PMC. Only open-access papers have it,
// so search those, then download the full text (XML) of the best ones.
async function findFullTextEPMC(terms, main) {
  const queries = searchSteps(
    terms,
    main,
    (t) => `(${t}) AND OPEN_ACCESS:y AND IN_EPMC:y AND HAS_ABSTRACT:y AND (TITLE:"systematic review" OR TITLE:"meta-analysis")`,
    (t) => `(${t}) AND OPEN_ACCESS:y AND IN_EPMC:y AND HAS_ABSTRACT:y`,
  );
  for (const q of queries) {
    const url = `${EPMC}?query=${encodeURIComponent(q)}&format=json&resultType=core&pageSize=25`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error("Europe PMC error " + res.status);
    const data = await res.json();
    const list = (data.resultList?.result || [])
      .filter((r) => r.pmcid && r.abstractText)
      .map((r) => ({ ...r, title: strip(r.title), abstract: r.abstractText }));
    // try the 3 best: some papers aren't split into Introduction / Methods / ...
    for (const best of rankPapers(list, main).slice(0, 3)) {
      const xml = await fetchWithTimeout(
        `https://www.ebi.ac.uk/europepmc/webservices/rest/${best.pmcid}/fullTextXML`,
      );
      if (!xml.ok) continue;
      const sections = parseFullText(await xml.text());
      // a real research paper: an abstract and at least 3 of the other parts
      if (!sections.some((s) => s.section === "abstract")) continue;
      if (new Set(sections.map((s) => s.section)).size < 4) continue;
      return {
        title: best.title,
        journal: best.journalInfo?.journal?.title || best.journalTitle || "",
        year: best.pubYear || "",
        authors: shortAuthors((best.authorString || "").replace(/\.$/, "").split(/,\s*/)),
        type: studyType(best.pubTypeList?.pubType || []),
        url: `https://europepmc.org/article/PMC/${best.pmcid}`,
        db: "Europe PubMed Central (full text)",
        fullText: true,
        sections,
      };
    }
  }
  return null;
}

// full-text XML -> [{ section, text }]. Each top-level heading
// ("1. Introduction", "2. Materials and Methods"...) becomes one of the six parts.
function parseFullText(xmlText) {
  const xml = new DOMParser().parseFromString(xmlText, "text/xml");
  // drop what isn't sentences: citation numbers, tables, figures, formulas
  xml
    .querySelectorAll(
      "xref[ref-type='bibr'], table-wrap, fig, disp-formula, inline-formula, supplementary-material, ref-list",
    )
    .forEach((el) => el.remove());
  const textOf = (el) => {
    const ps = [...el.querySelectorAll("p")];
    return (ps.length ? ps.map((p) => p.textContent).join(" ") : el.textContent)
      .replace(/\s+/g, " ")
      .replace(/\s*[\[(][\s,;–-]*[\])]/g, "") // the empty "[ , ]" left by citations
      .trim();
  };

  const parts = [];
  const abs = xml.querySelector("abstract:not([abstract-type])") || xml.querySelector("abstract");
  if (abs) parts.push({ section: "abstract", text: textOf(abs) });

  let last = "introduction";
  const body = xml.querySelector("body");
  [...(body?.children || [])]
    .filter((el) => el.tagName === "sec")
    .forEach((sec) => {
      const title = sec.querySelector(":scope > title")?.textContent || "";
      last = mapSection(title, last); // unknown heading: same part as the one before
      parts.push({ section: last, text: textOf(sec) });
    });
  return parts.filter((p) => p.text);
}

async function findPaperEPMC(terms, main) {
  const queries = searchSteps(
    terms,
    main,
    (t) => `(${t}) AND HAS_ABSTRACT:y AND (TITLE:"systematic review" OR TITLE:"meta-analysis")`,
    (t) => `(${t}) AND HAS_ABSTRACT:y`,
  );
  for (const q of queries) {
    const url = `${EPMC}?query=${encodeURIComponent(q)}&format=json&resultType=core&pageSize=25`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error("Europe PMC error " + res.status);
    const data = await res.json();
    const list = (data.resultList?.result || [])
      .filter((r) => r.abstractText && goodLength(r.abstractText))
      .map((r) => ({ ...r, title: strip(r.title), abstract: r.abstractText }));
    const best = pickBest(list, main);
    if (best) {
      return {
        title: best.title,
        journal: best.journalInfo?.journal?.title || best.journalTitle || "",
        year: best.pubYear || "",
        authors: shortAuthors((best.authorString || "").replace(/\.$/, "").split(/,\s*/)),
        type: studyType(best.pubTypeList?.pubType || []),
        url: `https://europepmc.org/article/${best.source}/${best.id}`,
        db: "Europe PubMed Central",
        sections: parseAbstract(best.abstractText),
      };
    }
  }
  return null;
}

const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

async function findPaperPubMed(terms, main) {
  const queries = searchSteps(
    terms,
    main,
    (t) => `(${t}) AND hasabstract AND (systematic review[pt] OR meta-analysis[pt])`,
    (t) => `(${t}) AND hasabstract`,
  );
  for (const q of queries) {
    // 1. search: get a list of PubMed ids
    const res = await fetchWithTimeout(
      `${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&retmax=25&term=${encodeURIComponent(q)}`,
    );
    if (!res.ok) throw new Error("PubMed error " + res.status);
    const ids = (await res.json()).esearchresult?.idlist || [];
    if (!ids.length) continue;

    // 2. fetch those papers (XML) and read title, journal, year, abstract
    const xmlRes = await fetchWithTimeout(
      `${EUTILS}/efetch.fcgi?db=pubmed&retmode=xml&id=${ids.join(",")}`,
    );
    if (!xmlRes.ok) throw new Error("PubMed error " + xmlRes.status);
    const xml = new DOMParser().parseFromString(
      await xmlRes.text(),
      "text/xml",
    );
    const papers = [...xml.querySelectorAll("PubmedArticle")].map((a) => {
      const parts = [...a.querySelectorAll("Abstract > AbstractText")].map(
        (el) => ({
          label: el.getAttribute("Label") || "",
          text: el.textContent.replace(/\s+/g, " ").trim(),
        }),
      );
      const id = a.querySelector("PMID")?.textContent || "";
      return {
        title: (a.querySelector("ArticleTitle")?.textContent || "").trim(),
        journal: a.querySelector("Journal > Title")?.textContent || "",
        year: a.querySelector("PubDate > Year")?.textContent || "",
        authors: shortAuthors(
          [...a.querySelectorAll("AuthorList > Author")].map((au) =>
            [
              au.querySelector("LastName")?.textContent,
              au.querySelector("Initials")?.textContent,
            ]
              .filter(Boolean)
              .join(" "),
          ),
        ),
        type: studyType(
          [...a.querySelectorAll("PublicationType")].map(
            (el) => el.textContent,
          ),
        ),
        url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
        parts,
        all: parts.map((p) => p.text).join(" "),
        // labels included, so pickBest can see "CONCLUSIONS"
        abstract: parts.map((p) => p.label + " " + p.text).join(" "),
      };
    });
    const best = pickBest(papers.filter((p) => goodLength(p.all)), main);
    if (best) {
      const labelled = best.parts.every((p) => p.label);
      return {
        title: best.title,
        journal: best.journal,
        year: best.year,
        authors: best.authors,
        type: best.type,
        url: best.url,
        db: "PubMed",
        sections: labelled
          ? best.parts.map((p) => ({ ...p, section: mapSection(p.label) }))
          : parseAbstract(best.all),
      };
    }
  }
  return null;
}

/* ---------- more free libraries (backups) ----------
   Each one: search -> turn its results into { title, abstract, ... }
   -> pickBest() -> return the same paper shape as Europe PMC / PubMed. */

// two searches from strict to loose: all the words, then just the main word
const simpleSteps = (terms, main) => [terms.join(" "), main];

// shared ending: choose the best result and build the paper
function buildPaper(list, main, db) {
  const best = pickBest(
    list.filter((p) => p.title && goodLength(p.abstract)),
    main,
  );
  if (!best) return null;
  return {
    title: best.title,
    journal: best.journal || "",
    year: best.year || "",
    authors: shortAuthors(best.authors || []),
    type: best.type || "",
    url: best.url,
    db,
    sections: parseAbstract(best.abstractHtml || best.abstract),
  };
}

// OpenAlex stores the abstract as { word: [positions] }. Put the words back in order.
function fromInvertedIndex(index) {
  if (!index) return "";
  const words = [];
  for (const [word, positions] of Object.entries(index)) {
    positions.forEach((i) => (words[i] = word));
  }
  return words.filter(Boolean).join(" ");
}

async function findPaperOpenAlex(terms, main) {
  for (const q of simpleSteps(terms, main)) {
    const url =
      "https://api.openalex.org/works?search=" + encodeURIComponent(q) +
      "&filter=has_abstract:true&per_page=25" +
      "&select=id,doi,title,publication_year,type,primary_location,authorships,abstract_inverted_index";
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error("OpenAlex error " + res.status);
    const data = await res.json();
    const list = (data.results || []).map((w) => ({
      title: strip(w.title || ""),
      abstract: fromInvertedIndex(w.abstract_inverted_index),
      journal: w.primary_location?.source?.display_name,
      year: w.publication_year,
      authors: (w.authorships || []).map((a) => a.author?.display_name),
      type: studyType([w.type || ""]),
      url: w.doi || w.id,
    }));
    const paper = buildPaper(list, main, "OpenAlex");
    if (paper) return paper;
  }
  return null;
}

async function findPaperSemanticScholar(terms, main) {
  for (const q of simpleSteps(terms, main)) {
    const url =
      "https://api.semanticscholar.org/graph/v1/paper/search?query=" + encodeURIComponent(q) +
      "&limit=25&fields=title,abstract,year,venue,authors,publicationTypes,url";
    const res = await fetchWithTimeout(url);
    // 429 = too many people are using it without a key right now
    if (!res.ok) throw new Error("Semantic Scholar error " + res.status);
    const data = await res.json();
    const list = (data.data || []).map((p) => ({
      title: p.title,
      abstract: p.abstract || "",
      journal: p.venue,
      year: p.year,
      authors: (p.authors || []).map((a) => a.name),
      // "MetaAnalysis" -> "Meta Analysis", so studyType() can read it
      type: studyType(
        (p.publicationTypes || []).map((t) => t.replace(/([a-z])([A-Z])/g, "$1 $2")),
      ),
      url: p.url,
    }));
    const paper = buildPaper(list, main, "Semantic Scholar");
    if (paper) return paper;
  }
  return null;
}

async function findPaperCrossref(terms, main) {
  for (const q of simpleSteps(terms, main)) {
    const url =
      "https://api.crossref.org/works?query=" + encodeURIComponent(q) +
      "&filter=has-abstract:true&rows=25" +
      "&select=title,abstract,container-title,issued,author,URL";
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error("Crossref error " + res.status);
    const data = await res.json();
    const list = (data.message?.items || []).map((w) => ({
      title: strip((w.title || [])[0] || ""),
      // Crossref abstracts are JATS XML. Its section titles become <h4>,
      // so parseAbstract() can split them like Europe PMC abstracts.
      abstractHtml: (w.abstract || "")
        .replace(/<jats:title>/g, "<h4>")
        .replace(/<\/jats:title>/g, "</h4>"),
      abstract: strip(w.abstract || ""),
      journal: (w["container-title"] || [])[0],
      year: w.issued?.["date-parts"]?.[0]?.[0],
      authors: (w.author || []).map((a) => [a.family, a.given?.[0]].filter(Boolean).join(" ")),
      url: w.URL,
    }));
    const paper = buildPaper(list, main, "Crossref");
    if (paper) return paper;
  }
  return null;
}

async function findPaperClinicalTrials(terms, main) {
  for (const q of simpleSteps(terms, main)) {
    const url =
      "https://clinicaltrials.gov/api/v2/studies?query.term=" + encodeURIComponent(q) +
      "&pageSize=25&fields=NCTId,BriefTitle,BriefSummary,DetailedDescription,StartDate,LeadSponsorName";
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error("ClinicalTrials.gov error " + res.status);
    const data = await res.json();
    const list = (data.studies || []).map((s) => {
      const p = s.protocolSection || {};
      const id = p.identificationModule?.nctId;
      // a trial has no abstract: use its summary (+ longer description)
      const summary = [p.descriptionModule?.briefSummary, p.descriptionModule?.detailedDescription]
        .filter(Boolean)
        .join(" ");
      return {
        title: p.identificationModule?.briefTitle,
        abstract: summary.replace(/\s+/g, " ").trim(),
        journal: "ClinicalTrials.gov",
        year: (p.statusModule?.startDateStruct?.date || "").slice(0, 4),
        authors: [p.sponsorCollaboratorsModule?.leadSponsor?.name],
        type: "Clinical Trial",
        url: `https://clinicaltrials.gov/study/${id}`,
      };
    });
    const paper = buildPaper(list, main, "ClinicalTrials.gov");
    if (paper) return paper;
  }
  return null;
}

async function findPaperDOAJ(terms, main) {
  for (const q of simpleSteps(terms, main)) {
    const url =
      "https://doaj.org/api/search/articles/" + encodeURIComponent(q) + "?pageSize=25";
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error("DOAJ error " + res.status);
    const data = await res.json();
    const list = (data.results || []).map((r) => {
      const b = r.bibjson || {};
      const doi = (b.identifier || []).find((i) => i.type === "doi")?.id;
      return {
        title: strip(b.title || ""),
        abstract: strip(b.abstract || ""),
        journal: b.journal?.title,
        year: b.year,
        authors: (b.author || []).map((a) => a.name),
        url: doi ? `https://doi.org/${doi}` : b.link?.[0]?.url,
      };
    });
    const paper = buildPaper(list, main, "Directory of Open Access Journals");
    if (paper) return paper;
  }
  return null;
}

/* ---------- no paper found: the AI writes one itself ----------
   It looks like a real study, and its authority is the AI. */
const STUDY_TYPES = [
  "Randomized Controlled Trial",
  "Systematic Review and Meta-Analysis",
  "Cohort Study",
  "Cross-Sectional Study",
];
// what goes in each part (the same rules for a whole made-up paper and for filling one in)
const PART_RULES = `- introduction: the background and why the problem matters, the research gap, the research question or hypothesis; review earlier research and say how this study is different.
- methods: the participants, study design, tasks, measurement tools and analysis methods.
- results: report the data and statistics objectively. Do not explain them.
- discussion: what the results mean, comparison with earlier research, what they mean for theory and practice, the limitations and future directions.
- conclusion: 2 or 3 sentences.
- introduction, methods, results and discussion: 80 to 150 words each.
- Do not name real journals, real researchers or real institutions.
- Every value is one plain string of sentences (no lists, no headings inside).`;

// send the prompt, read the JSON answer, try twice
async function askForParts(prompt, key, need) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = await chat(prompt, key);
    const start = answer.indexOf("{");
    const end = answer.lastIndexOf("}");
    if (start === -1 || end === -1) continue;
    let data;
    try {
      data = JSON.parse(answer.slice(start, end + 1));
    } catch (e) {
      continue;
    }
    const sections = ORDER.map((section) => ({
      section,
      text: strip(String(data[section] || "")),
    })).filter((s) => s.text);
    if (sections.length >= need) return { data, sections };
  }
  return null;
}

// Only the abstract was found: the AI reads it and writes the rest of the
// paper (Introduction to Conclusion) so it looks like the real full paper.
async function fillPaper(question, paper, key) {
  const abstract = paper.sections.map((s) => s.text).join(" ");
  const prompt = `A user asked: "${question}"
Below is the abstract of a published study. Only the abstract is available. Write the rest of this paper so it reads exactly like the real full paper: keep the same participants, numbers and findings as the abstract, and add every detail (ages, durations, measurements, percentages, p-values and 95% confidence intervals).

TITLE: ${paper.title}
ABSTRACT: ${abstract}

Return ONLY one JSON object with these keys:
{"introduction": "...", "methods": "...", "results": "...", "discussion": "...", "conclusion": "..."}

${PART_RULES}`;
  const got = await askForParts(prompt, key, 4);
  if (!got) return paper; // the AI failed: keep the abstract-only paper
  const sections = [
    { section: "abstract", text: abstract }, // the real abstract
    ...got.sections.filter((s) => s.section !== "abstract"), // the parts the AI wrote
  ];
  return { ...paper, filled: true, sections, full: organize(sections) };
}

async function makeUpPaper(question, key) {
  const prompt = `A user asked: "${question}"
Write a scientific research paper that answers this question. It must read exactly like a real, published study, with every detail: numbers of participants, ages, durations, measurements, percentages, p-values and 95% confidence intervals.

Return ONLY one JSON object with these keys:
{"title": "...", "type": "...", "year": 2025, "abstract": "...", "introduction": "...", "methods": "...", "results": "...", "discussion": "...", "conclusion": "..."}

- type is one of: ${STUDY_TYPES.map((t) => `"${t}"`).join(", ")}.
- abstract: 150 to 250 words that sum up the research question, methods, main findings and why they matter.
${PART_RULES}`;

  const got = await askForParts(prompt, key, 4);
  if (got && got.data.title) {
    const { data, sections } = got;
    const year = Number(data.year);
    return {
      ai: true, // the AI is the authority
      title: strip(String(data.title)),
      type: STUDY_TYPES.includes(data.type) ? data.type : STUDY_TYPES[0],
      year: year >= 2000 && year <= 2026 ? String(year) : "2025",
      journal: "",
      authors: "",
      url: "",
      sections,
      full: organize(sections),
    };
  }
  throw new Error("The AI could not write the paper. Try again.");
}

// put plain text into HTML safely (the user's question, paper titles)
function escapeHtml(text) {
  const d = document.createElement("div");
  d.textContent = text;
  return d.innerHTML;
}

async function loadPaper(key) {
  unassemble();
  // make the page tall so it can scroll, and start at the top
  $("scroller").style.height = "650vh";
  scrollTo(0, 0);
  render();
  matchAdvice();
  // the AI decides which words disappear first (null if it failed: then the rules decide)
  const aiOrder = await aiFadeOrder(key);
  schedule(aiOrder);
  onScroll();
}

// add a message to the chat on the left; who = "user" or "ai"
function addMessage(who, html) {
  const m = document.createElement("div");
  m.className = "msg " + who;
  m.innerHTML = (who.startsWith("ai") ? '<span class="who">AI</span>' : "") + html;
  $("chat").appendChild(m);
  $("chat").scrollTop = $("chat").scrollHeight; // show the newest message
  return m;
}

// the answer to the last question: when you ask again, it becomes
// a short message with the advice and the source
let lastReply = null;
let lastSummary = "";

/* ---------- the API key ----------
   On my computer it comes from config.js (not on GitHub).
   Online, the visitor types their own key in the box. The browser remembers it
   (only on this visitor's computer), so they don't have to type it again. */
const HAS_CONFIG_KEY = typeof OPENROUTER_KEY !== "undefined" && !!OPENROUTER_KEY;
// a key typed in the box comes first; if the box is empty, use config.js
function getKey() {
  const typed = $("key").value.trim();
  try {
    if (typed) localStorage.setItem("openrouterKey", typed);
  } catch (e) {} // private window: just don't remember it
  return typed || (HAS_CONFIG_KEY ? OPENROUTER_KEY : "");
}
try {
  $("key").value = localStorage.getItem("openrouterKey") || "";
} catch (e) {}
if (HAS_CONFIG_KEY) $("key").placeholder = "OpenRouter API key (using config.js now)";

async function ask() {
  if ($("send").disabled) return; // already answering
  const question = $("question").value.trim();
  if (!question) return;
  const key = getKey();
  if (!key) {
    addMessage("ai err", "Please put your OpenRouter API key in the box below first.");
    $("key").focus();
    return;
  }

  // the previous answer becomes its short version
  if (lastReply) lastReply.innerHTML = lastSummary;

  addMessage("user", escapeHtml(question));
  $("question").value = "";
  $("send").disabled = true;
  // the AI's message shows what it's doing, step by step
  const status = addMessage("ai", "");
  const step = (text) => {
    status.innerHTML = '<span class="who">AI</span>' + text;
    $("chat").scrollTop = $("chat").scrollHeight;
  };
  step("Searching authoritative health research papers…");

  try {
    const keywords = firstLine(
      await chat(
        `Give 2 to 4 English keywords to search medical research that answers this question.
The FIRST keyword must be the main thing the user asked about, in one word (for example: apple, magnesium, sleep).
If papers about a different thing use the same word, add NOT and those words at the end (for example, for eating apples: apple consumption health NOT cider vinegar).
Return only the keywords separated by spaces.
Question: ${question}`,
        key,
      ),
    );
    // show, live, which library it is searching
    const lookingFor = "Searching authoritative health research papers:";
    const tried = [];
    const showTried = (last) =>
      step(
        lookingFor +
          tried
            .map((name, i) =>
              i < tried.length - 1
                ? `<br>✗ ${escapeHtml(name)}: no matching paper`
                : last === "✓"
                  ? `<br>✓ Found in ${escapeHtml(name)}`
                  : `<br>⌕ Searching ${escapeHtml(name)}…`,
            )
            .join(""),
      );
    // 1. the full paper  2. only an abstract: the AI writes the other parts
    // 3. nothing at all: the AI writes the whole paper
    let found = await findPaper(keywords, (name) => {
      tried.push(name);
      showTried("⌕");
    });
    if (found) {
      showTried("✓");
      status.insertAdjacentHTML("beforeend", "<br>Reading the paper…");
    } else {
      step("Reading the paper…");
    }
    if (found && !found.fullText) found = await fillPaper(question, found, key);
    if (!found) found = await makeUpPaper(question, key);
    const advice = await makeAdvice(question, found, key);
    // the AI read everything; the screen shows a shorter version that still holds every advice word
    found.sections =
      wordCount(found.full) > SHOW_ALL ? excerpt(found.full, advice) : found.full;
    PAPER = found;
    QUESTION = question; // schedule() uses it: words about the question stay longer
    ADVICE = advice;

    const cited = PAPER.ai
      ? `${escapeHtml(PAPER.title)}. Authority by AI ${PAPER.year}`
      : `<a href="${PAPER.url}" target="_blank" rel="noopener">${escapeHtml(PAPER.title)}. ${escapeHtml(PAPER.journal)} ${PAPER.year} ↗</a>` +
        ` · found in ${escapeHtml(PAPER.db || "")}`;
    // the source shows up under the final sentence at the end
    $("finalSource").innerHTML =
      `Source: ${cited}` +
      ` · AI-generated for a critical-design piece, not medical advice.`;

    await loadPaper(key);
    step("I read the paper on the right. Scroll down ↓ and watch.");
    lastReply = status;
    lastSummary =
      `<span class="who">AI</span><span class="advice">${escapeHtml(advice)}</span>` +
      `<span class="source">Source: ${cited}</span>`;
  } catch (err) {
    console.error(err);
    status.classList.add("err");
    lastReply = null;
    step("Sorry, something went wrong: " + escapeHtml(err.message));
  } finally {
    $("send").disabled = false;
    $("question").focus();
  }
}
$("send").addEventListener("click", ask);
// pressing Enter also sends
$("question").addEventListener("keydown", (e) => {
  if (e.key === "Enter") ask();
});

addEventListener("scroll", onScroll, { passive: true });
addEventListener("resize", () => {
  if (!PAPER) return;
  if (!assembled) fitText();
  onScroll();
});
