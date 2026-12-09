// agent.js
//  question -> AI keywords -> search 7 open reousrce and 4 health website，
// if none, the AI writes one -> AI advice from the paper's own words
// -> words fade as you scroll -> only the red advice words stay.

// Every paper is ONE piece of text: no parts (abstract, methods...).
// paper.text    = what the AI reads (full paper, abstract, or web page)
// paper.summary = what the screen shows: about 800 words, under one heading
const SUMMARY_TITLE = "Article Summary";
const READ_CAP = 6000; // the AI reads up to this many words of a paper
const $ = (id) => document.getElementById(id);
let words = [];
let picks = []; // the kept words, in the order of the advice sentence

// start blank: these are filled in after the user asks a question
let PAPER = null;
let ADVICE = ""; // the AI's one-line advice

// an abstract from a library -> plain text
function parseAbstract(raw) {
  return strip(String(raw || ""));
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
  // the AI reads the paper ; the advice words must be on the screen
  const shown = paper.summary;
  const same = shown === paper.text; // health website: the same text
  const vocab = new Set(shown.split(/\s+/).map(norm));
  const missingWords = (text) =>
    text.split(/\s+/).filter((w) => norm(w) && !vocab.has(norm(w)));

  // the advice written together with the summary: use it if it only uses summary words
  if (paper.advice && !missingWords(paper.advice).length) return paper.advice;

  let prompt = `A user asked: "${question}"
Read the article below. What advice would you give this user?
${ADVICE_RULE.replace("your summary", `the ${same ? "article" : "SUMMARY"}`)}
ARTICLE:
${paper.text}${same ? "" : `\n\nSUMMARY:\n${shown}`}`;
  if (paper.advice)
    prompt += `\n\nA first try was "${paper.advice}", but it used words that are not in the ${same ? "article" : "summary"}: ${missingWords(paper.advice).join(", ")}.`;

  let answer = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    answer = firstLine(await chat(prompt, key));
    const missing = missingWords(answer);
    if (!missing.length) return answer;
    // tell the AI which words broke the rule and try again
    prompt += `\n\nYour answer "${answer}" used words that are not in the article: ${missing.join(", ")}. Please use words from the ${same ? "article" : "summary"}.`;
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

/* ---------- every word is a Word object ----------
   It knows its text, where it is in the paper, and its personality.
   The personality comes from the AI (aiFadeOrder): why it let this sentence go.
   How each personality swims and leaves is in personalities.js. */
class Word {
  constructor(text, sentIndex, h3) {
    this.text = text;
    this.norm = norm(text);
    this.sentIndex = sentIndex;
    this.h3 = h3;
    this.red = false; // one of the advice words: it never disappears
    this.gone = false;
    this.at = Infinity; // when it disappears, 0 to 100 of the scroll. Never, until schedule() sets it
    // outer span swims, inner span fades
    this.el = document.createElement("span");
    this.el.className = "w";
    const t = document.createElement("span");
    t.className = "t";
    t.textContent = text;
    this.el.appendChild(t);
    this.setPersonality(ORDINARY);
  }

  // the Word doesn't know what kind of personality it is. It just asks it.
  setPersonality(personality) {
    this.personality = personality;
    this.el.dataset.personality = personality.name; // to see it in the browser's inspector
    personality.swim(this); // "how do I swim?"
    personality.leave(this); // "how do I leave?"
  }

  // the AI used this word in its advice
  choose() {
    this.red = true;
    this.el.classList.add("red");
  }

  // t = how far the page has scrolled, 0 to 100. Scrolling up brings it back.
  update(t) {
    if (this.red) return;
    const gone = t >= this.at;
    if (gone !== this.gone) {
      this.gone = gone;
      this.el.classList.toggle("gone", gone);
    }
  }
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
  // (a paper the AI wrote: journal "AI", authors "AI", 2026)
  authority.textContent = [PAPER.type, PAPER.journal, PAPER.year, PAPER.authors]
    .filter(Boolean)
    .join(" · ");
  paper.appendChild(authority);

  const title = document.createElement("h2");
  title.id = "ptitle";
  title.textContent = PAPER.title;
  paper.appendChild(title);

  // one heading, one paragraph: the summary
  const h3 = document.createElement("h3");
  h3.textContent = SUMMARY_TITLE;
  const p = document.createElement("p");
  paper.append(h3, p);
  splitSentences(PAPER.summary).forEach((sentence, sentIndex) => {
    sentence.split(/\s+/).forEach((text) => {
      const w = new Word(text, sentIndex, h3);
      p.append(w.el, " ");
      words.push(w);
    });
  });
  fitText();
}

// shrink the font until the whole article fits in the stage
function fitText() {
  const paper = $("paper");
  let size = 19;
  // on a phone the box is small: the words may get tiny, so the whole
  // summary still fits (the advice words grow again when they fly together)
  const smallest = matchMedia("(max-width: 760px)").matches ? 5 : 10;
  paper.style.fontSize = size + "px";
  while (paper.scrollHeight > paper.clientHeight && size > smallest) {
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
  const adviceWords = ADVICE.split(/\s+/).filter((w) => norm(w));
  // make the advice into a list of words.

  adviceWords.forEach((aw) => {
    const n = norm(aw); // clean up the word
    const all = words
      .map((w, idx) => ({ w, idx }))
      .filter((x) => x.w.norm === n);
    // any place in the summary: a word not used yet first
    // (if the word is already used,reuse it)
    const pick = all.find((x) => !used.has(x.idx)) || all[0];
    if (!pick) return;
    used.add(pick.idx);
    pick.w.choose();
    // in the final sentence the word looks just like in the advice
    picks.push({ w: pick.w, display: aw });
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
  const targets = [...line.querySelectorAll("span")].map((s) =>
    s.getBoundingClientRect(),
  );
  // the stamp goes just under the sentence
  const bottom = Math.max(...targets.map((r) => r.bottom));
  $("stamp").style.top = bottom - sr.top + 28 + "px";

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

  // when every word has landed, the words stay just as they are
  // the stamp comes down under them
  window._asmTimer = setTimeout(
    () => {
      $("stamp").classList.add("on");
    },
    2400 + picks.length * 120,
  );
}

// scrolling back up: put the words back in the paper
function unassemble() {
  assembled = false;
  clearTimeout(window._asmTimer);
  document.querySelectorAll(".clone").forEach((c) => c.remove());
  words.forEach((w) => w.el.classList.remove("lifted"));
  $("stamp").classList.remove("on");
}

let QUESTION = ""; // set in ask()

/* ---------- scroll drives the timeline: t goes 0 -> 100 ---------- */
function schedule(aiOrder) {
  // the AI's order. A sentence the AI forgot goes last, in reading order.
  const ordered = new Set(aiOrder);
  const forgot = words.filter((w) => !w.red && !ordered.has(w));
  // spread them evenly over the scroll, from 6% to 72%
  [...aiOrder, ...forgot].forEach(
    (w, k, all) => (w.at = 6 + (k / all.length) * 66),
  );
}

/* ---------- the AI decides which sentences disappear first ----------
   Every sentence gets a number. The AI returns the numbers in the order
   the sentences should disappear: least important for its advice first.
   Inside a sentence, the words go from left to right. */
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
Judge every sentence on its own: do not just follow the order of the paper.
For each sentence, also say why, with one of these words:
${PERSONALITIES.map((p) => `- ${p.name}: ${p.description}`).join("\n")}
Return ONLY a JSON array with every number from 0 to ${sentences.length - 1} once, in that order, as [number, "reason"] pairs. For example: [[4, "${PERSONALITIES[0].name}"], [0, "${PERSONALITIES[1].name}"], ...]

PAPER:
${text}`;
  // ask up to 2 times
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = await chat(prompt, key);
    // [[4, "irrelevant"], ...]; if the AI gave only numbers, there are no reasons
    let pairs = [
      ...answer.matchAll(/\[\s*(\d+)\s*,\s*"?([a-z]+)"?\s*\]/gi),
    ].map((m) => [m[1], m[2]]);
    if (!pairs.length) {
      const body = answer.slice(
        answer.indexOf("["),
        answer.lastIndexOf("]") + 1,
      );
      pairs = (body.match(/\d+/g) || []).map((n) => [n, ""]);
    }
    const seen = new Set();
    const order = [];
    for (const [n, reason] of pairs) {
      const k = Number(n);
      if (k < sentences.length && !seen.has(k)) {
        seen.add(k);
        // every word of the sentence takes the AI's reason as its personality
        sentences[k].forEach((w) =>
          w.setPersonality(personalityFor(reason.toLowerCase())),
        );
        // this sentence's words (not the red ones), in reading order
        order.push(...sentences[k].filter((w) => !w.red));
      }
    }
    console.log(
      `AI ordered ${seen.size} of ${sentences.length} sentences (first row = disappears first):`,
    );
    console.table(
      pairs
        .filter(([n]) => Number(n) < sentences.length)
        .map(([n, reason]) => ({
          sentence: Number(n),
          reason: reason || "(none given)",
          text: sentences[Number(n)].map((w) => w.text).join(" "),
        })),
    );
    // just 0, 1, 2, 3... (the paper's own order) the first time: ask once more
    const nums = pairs.map(([n]) => Number(n));
    const topToBottom = nums.every((n, i) => i === 0 || n > nums[i - 1]);
    if (topToBottom && attempt === 0) {
      console.log("The AI just kept the paper's order. Asking again.");
      words.forEach((w) => w.setPersonality(ORDINARY));
      continue;
    }
    // less than half: the answer is broken, ask again
    if (seen.size >= sentences.length / 2) return order;
    words.forEach((w) => w.setPersonality(ORDINARY));
  }
  throw new Error("The AI could not decide the order. Try again.");
}

function apply(t) {
  words.forEach((w) => w.update(t));
  [...new Set(words.map((w) => w.h3))].forEach((h3) => {
    h3.classList.toggle(
      "faded",
      words.filter((w) => w.h3 === h3 && !w.red).every((w) => w.gone),
    );
  });
  $("ptitle").classList.toggle("faded", t >= 78);
  $("pauth").classList.toggle("faded", t >= 82); // the authority goes last
  if (t >= 98 && !assembled) assemble(); // near the end of the bar
  if (t < 96 && assembled) unassemble();
}

function onScroll() {
  if (!PAPER) return; // nothing to animate yet
  // how far the page has scrolled through the scroller, from 0 to 1
  const box = $("scroller").getBoundingClientRect();
  const range = box.height - innerHeight;
  if (range <= 0) return; // not ready to scroll yet (see loadPaper)
  const p = Math.min(1, Math.max(0, -box.top / range));
  apply(p * 100);
  setBar(p * 100); // the bar follows the scroll
}

/* ---------- the bar on the right: AI summary (top) -> AI advice (bottom) ----------
   Dragging it scrolls the page to the same place, and onScroll does the rest. */
const bar = $("timeline");
let barOn = false; // off while the AI is still deciding the order
let dragging = false;
function setBar(v) {
  bar.style.setProperty("--v", v + "%"); // style.css moves the dot and the red fill
  bar.setAttribute("aria-valuenow", Math.round(v));
}
function enableBar(on) {
  barOn = on;
  bar.classList.toggle("off", !on);
  if (!on) setBar(0);
}
function scrollToBar(v) {
  v = Math.min(100, Math.max(0, v));
  const scroller = $("scroller");
  const range = scroller.offsetHeight - innerHeight;
  scrollTo(0, scroller.offsetTop + (range * v) / 100);
}
// where the pointer is on the bar, 0 (top) to 100 (bottom)
const barValue = (e) => {
  const r = bar.getBoundingClientRect();
  return ((e.clientY - r.top) / r.height) * 100;
};
bar.addEventListener("pointerdown", (e) => {
  if (!barOn) return;
  dragging = true;
  bar.setPointerCapture(e.pointerId); // keep dragging even outside the bar
  scrollToBar(barValue(e));
});
bar.addEventListener(
  "pointermove",
  (e) => dragging && scrollToBar(barValue(e)),
);
bar.addEventListener("pointerup", () => (dragging = false));
bar.addEventListener("pointercancel", () => (dragging = false));
// arrow keys work too
bar.addEventListener("keydown", (e) => {
  if (!barOn) return;
  const now = Number(bar.getAttribute("aria-valuenow"));
  const to = { ArrowDown: now + 2, ArrowUp: now - 2, Home: 0, End: 100 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  scrollToBar(to);
});

const EPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";

/* ---------- which AI to use: picked in the menu next to the key box ---------- */
const PROVIDERS = {
  openrouter: {
    name: "OpenRouter",
    url: "https://openrouter.ai/api/v1/chat/completions",
    model: "nvidia/nemotron-3.5-super-vl:free", // a free model
    placeholder: "OpenRouter key",
  },
  openai: {
    name: "OpenAI",
    url: "https://api.openai.com/v1/chat/completions",
    model: "gpt-5-mini", // ✏️ change to any OpenAI model you like
    placeholder: "GPT key",
  },
  anthropic: {
    name: "Anthropic",
    url: "https://api.anthropic.com/v1/messages",
    model: "claude-sonnet-5-5",
    placeholder: "Claude key",
  },
};
const provider = () => PROVIDERS[$("provider").value] || PROVIDERS.openrouter;

// Claude wants the key in a different header, and a version
const claudeHeaders = (key) => ({
  "x-api-key": key,
  "anthropic-version": "2023-06-01",
  "anthropic-dangerous-direct-browser-access": "true", // allows calling from a web page
  "Content-Type": "application/json",
});

async function chat(prompt, key) {
  const p = provider();
  const claude = p === PROVIDERS.anthropic;
  const messages = [{ role: "user", content: prompt }];
  let response;
  // ask up to 2 times: if the connection fails, wait 2 s and try once more
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await fetch(p.url, {
        method: "POST",
        headers: claude
          ? claudeHeaders(key)
          : {
              Authorization: `Bearer ${key}`,
              "Content-Type": "application/json",
            },
        body: JSON.stringify(
          claude
            ? { model: p.model, max_tokens: 16000, messages }
            : { model: p.model, messages },
        ),
      });
      break;
    } catch (e) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      throw new Error(
        `Could not reach ${p.name} (` +
          e.message +
          "). Check internet, or wait a minute (too many requests)",
      );
    }
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || response.statusText);
  // Claude puts the text in content[], the others in choices[]
  const text = claude
    ? (data.content || [])
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("")
    : data.choices?.[0]?.message?.content || "";
  // remove any <think> block, keep the first real line
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

// if the question has an amount ("3 eggs a day", "how much vitamin D"),
// the AMOUNT is the point: every step looks for data about how much.
const AMOUNT_RULE = `If the question has an amount or asks how much / how many / how often (for example "3 eggs a day"), the amount is the main point: look for data about amounts (how many, how much, per day, per week, dose-response), not only about whether it is good or bad.`;

// THE one rule for what the screen shows: whatever the AI read
// (full paper, abstract, health website, or nothing), it writes about 800 words.
const SUMMARY_WORDS = 800;
const SUMMARY_RULE = `Write a summary of about ${SUMMARY_WORDS} words.
- Use the text's own words and numbers as much as you can. If the text is shorter, fill in the rest yourself.
- Keep the important numbers: doses, amounts, how often, how long, how many people, results.
- ${AMOUNT_RULE}
- Short sentences: one idea per sentence, at most 25 words each. Do not join ideas with "and", "so", "because".
- Only report what the study says, including its limits and the results that go against it. Never talk to the reader and never give advice ("you should...").
- One plain string of sentences (no lists, no headings, no markdown).`;
// the advice is written together with the summary, from the summary's own words
const ADVICE_RULE = `Write one advice for the user, less than 20 words, made ONLY from words that are in your summary.
- It has three parts, in this order:
  1. the answer: what to do (for example "Eat salmon", "Limit eggs", "Avoid ...")
  2. the amount, if the study gives one (how much, how often), with the exact numbers
  3. the main benefit or harm (for example "lower heart disease risk")
  For example: "Eat salmon two times per week; omega-3 lowers heart disease risk."
- Never add a number that is not an amount (not the number of studies, people or years).
- Do not just repeat a result of the study.`;
// the only check: is it long enough? (at least half)
const longEnough = (text) => text.split(/\s+/).length >= SUMMARY_WORDS / 2;

/* ---------- find a real paper ----------
   First the research libraries (no web). Only if no paper fits:
   the health websites. See findPaper. */
// [the name shown on screen, the search function, how long to wait (default 25 s)]
const LIBRARIES = [
  // Europe PMC full papers: too slow (often 16 to 65 s), turned off for now
  // ["Europe PubMed Central full papers", collectFullTextEPMC],
  ["PubMed Central full papers", collectFullTextPMC],
  ["PLOS (open-access journals)", collectPLOS],
  ["OpenAlex", collectOpenAlex],
  // turned off for now, to make the search faster. Remove // to use them again.
  // ["Europe PubMed Central", collectEPMC],
  // ["PubMed", collectPubMed],
  // ["ClinicalTrials.gov", collectClinicalTrials],
  // not research: popular health websites, found by the AI's web search (slower, costs a little)
  // turned off for testing makeAdvice. Remove // to use them again.
  // [
  //   "Health websites (Harvard Nutrition Source, NHS, NIH, Mayo Clinic)",
  //   collectHealthSites,
  //   50000,
  // ],
];

// set by findPaper / ask(), used by rankPapers
let CURRENT_KEY = ""; // the API key, so rankPapers can ask the AI
let EXCLUDE = []; // words that mean a different thing ("cider", "vinegar" for apple)
// trace(kind, ...): every search step is shown in the chat. ask() sets it.
let trace = () => {};

// fetch, but give up after 20 seconds (Europe PMC sometimes takes 2 s, sometimes 40 s)
async function fetchWithTimeout(url, ms = 20000, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (e) {
    if (e.name === "AbortError") throw new Error("took too long");
    // "Load failed" / "Failed to fetch": usually the server is busy (429, too many requests)
    // and its answer is blocked by the browser
    if (e instanceof TypeError)
      throw new Error("busy: could not connect (probably too many requests)");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// keywords look like "apple consumption health NOT cider vinegar".
// Round 1: the research libraries, all AT THE SAME TIME.
//   The AI reads all the titles together and picks one.
// Round 2: only if no paper fits: the health websites (web search, slower, costs a little).
// onLibrary(name, count, query, error) is called when each library is done.
async function findPaper(keywords, onLibrary = () => {}) {
  const [want, not = ""] = keywords.split(/\bNOT\b/);
  const words = (text) =>
    text
      .replace(/[^\w\s-]/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  // filler words make the search too strict ("salmon AND per AND week")
  const FILLER = new Set([
    "a",
    "an",
    "the",
    "of",
    "and",
    "or",
    "to",
    "for",
    "in",
    "on",
    "per",
    "day",
    "week",
    "daily",
    "weekly",
    "dose-response",
  ]);
  const terms = words(want)
    .filter((w) => !FILLER.has(w.toLowerCase()))
    .slice(0, 3);
  EXCLUDE = words(not).filter((w) => w.length > 2);
  // the paper must really be about this word (what the user asked about)
  const main = terms[0];

  const research = LIBRARIES.filter(
    ([, collect]) => collect !== collectHealthSites,
  );
  const web = LIBRARIES.filter(([, collect]) => collect === collectHealthSites);

  trace(
    "round",
    `⌕ Searching ${research.length} research libraries at the same time…`,
  );
  const papers = await searchLibraries(research, terms, main, onLibrary);
  const paper = await pickAndOpen(
    papers,
    main,
    "titles from the research libraries",
  );
  if (paper) return paper;
  if (!web.length) return null; // health websites turned off

  trace("round", "⌕ No research paper fits. Searching health websites…");
  // the chat only names the websites: no query, no count, no titles
  const pages = await searchLibraries(
    web,
    terms,
    main,
    (name, count, query, error) => onLibrary(name, null, "", error),
  );
  return pickAndOpen(pages, main, null); // null: no "read …" line either
  // null = nothing found anywhere: ask() lets the AI write one
}

// search these libraries at the same time
async function searchLibraries(libraries, terms, main, onLibrary) {
  // a library that isn't done in time (25 s, health websites 50 s) is skipped,
  // so the user never waits too long
  const results = await Promise.all(
    libraries.map(async ([name, collect, deadline = 25000]) => {
      try {
        const late = new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error("too slow right now, skipped")),
            deadline,
          ),
        );
        const { list, query } = await Promise.race([
          collect(terms, main),
          late,
        ]);
        onLibrary(name, list.length, query);
        return list
          .slice(0, 10)
          .map((c) => ({ ...c, library: c.library || name }));
      } catch (e) {
        console.warn(name + " failed:", e);
        onLibrary(name, 0, "", e.message);
        return [];
      }
    }),
  );
  // the same paper can be in several libraries: keep it once
  // (the first library wins, so a full paper beats its abstract)
  const seen = new Set();
  return results.flat().filter((c) => {
    const key = c.title.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// the AI picks; try its choices in order
async function pickAndOpen(candidates, main, what) {
  for (const c of (await rankPapers(candidates, main, what)).slice(0, 3)) {
    try {
      const paper = await c.make();
      if (paper) {
        // what the AI reads, at most READ_CAP words (a web page is already its summary)
        if (!paper.web) paper.text = capWords(paper.text, READ_CAP);
        paper.library = c.library; // where it was found, shown in "✓ Using"
        return paper;
      }
    } catch (e) {
      console.warn("could not open " + c.title, e);
    }
    trace("note", "couldn't open that one, trying the next");
  }
  return null;
}

// search queries from strict to loose: all words, then just the main word
function searchSteps(terms, main, review, any) {
  // "NOT (cider OR vinegar)": leave out papers about something else
  const not = EXCLUDE.length ? ` NOT (${EXCLUDE.join(" OR ")})` : "";
  const all = `(${terms.join(" AND ")})${not}`;
  const one = `${main}${not}`;
  return [review(all), any(all), review(one), any(one)];
}

// The AI chooses the paper: it sees the titles from every library
// and returns the ones it would use, best first (or none).
async function rankPapers(papers, main, what = "titles") {
  const list = papers.filter((p) => p.title).slice(0, 60);
  if (!list.length) {
    trace("read", 0, [], "results");
    return [];
  }
  const lines = list
    .map(
      (p, i) =>
        `[${i}] ${p.title} (${[p.year, p.type, p.library, p.fullText && "FULL TEXT", p.web && "WEB PAGE"].filter(Boolean).join(", ")})`,
    )
    .join("\n");
  const prompt = `A user asked: "${QUESTION}"
These research papers and web pages were found. Which ones would you use to answer the user?

${lines}

Only choose a paper whose main topic is "${main}", the thing the user asked about.
A paper about a bigger group (for example "seafood" or "meat" when the user asked about one food) or about something else does not count.
The paper must study what eating or taking it does to people's health or body. Papers about labels, marketing, shopping choices, farming, storage or food chemistry do not count.
Only studies in HUMANS count. Studies in animals (mice, rats, fish) or in cells do not count.
It must be the same form the user asked about: if they asked about eating salmon, fish oil or omega-3 supplements do not count; if they asked about apples, apple juice, extract or cider do not count.
Papers mainly about pollutants, contamination or allergies do not count, unless the user asked about them.
Put first the reviews and meta-analyses about health results (for example heart disease, brain, death, weight).
Papers marked FULL TEXT can be read completely, the others only as an abstract. If a FULL TEXT paper fits about as well, put it first.
WEB PAGE means a popular health website article, not a research paper.
${AMOUNT_RULE} So put first the papers that compare different amounts (dose-response, servings per day or week).
Return ONLY the numbers of the papers you would use, best first, separated by spaces.
If none of them fits, return NONE.`;
  const answer = await chat(prompt, CURRENT_KEY);
  const picked = [...new Set((answer.match(/\d+/g) || []).map(Number))]
    .filter((k) => k < list.length)
    .map((k) => list[k]);
  console.log(
    "AI chose:",
    picked.map((p) => p.title),
  );
  trace("read", list.length, picked, what);
  return picked; // empty = "NONE"
}

// try the queries from strict to loose; stop at the first one that finds papers.
// search(q) returns a list of candidates. Gives back { list, query }.
async function firstHit(queries, search) {
  for (const q of queries) {
    const list = await search(q);
    if (list.length) return { list, query: q };
  }
  return { list: [], query: queries[queries.length - 1] };
}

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

// The whole paper from Europe PMC. Only open-access papers have it.
// The titles are collected now; the full text (XML) is downloaded only if the AI picks it.
async function collectFullTextEPMC(terms, main) {
  const queries = searchSteps(
    terms,
    main,
    (t) =>
      `(${t}) AND OPEN_ACCESS:y AND IN_EPMC:y AND HAS_ABSTRACT:y AND (TITLE:"systematic review" OR TITLE:"meta-analysis")`,
    (t) => `(${t}) AND OPEN_ACCESS:y AND IN_EPMC:y AND HAS_ABSTRACT:y`,
  );
  return firstHit(queries, async (q) => {
    const url = `${EPMC}?query=${encodeURIComponent(q)}&format=json&resultType=core&pageSize=25`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error("Europe PMC error " + res.status);
    const data = await res.json();
    return (data.resultList?.result || [])
      .filter((r) => r.pmcid && r.abstractText)
      .map((r) => ({
        title: strip(r.title),
        year: r.pubYear,
        type: studyType(r.pubTypeList?.pubType || []),
        fullText: true,
        make: async () => {
          const text = await readFullText(r.pmcid);
          if (!text) return null;
          return {
            title: strip(r.title),
            journal: r.journalInfo?.journal?.title || r.journalTitle || "",
            year: r.pubYear || "",
            authors: shortAuthors(
              (r.authorString || "").replace(/\.$/, "").split(/,\s*/),
            ),
            type: studyType(r.pubTypeList?.pubType || []),
            url: `https://europepmc.org/article/PMC/${r.pmcid}`,
            db: "Europe PubMed Central (full text)",
            fullText: true,
            text,
          };
        },
      }));
  });
}

// -1: not content (thanks, money, conflicts...): left out before the AI sees the list.
// The other numbers are only a backup order, if the AI can't decide (aiReadingPlan):
// 1 results, 2 discussion / conclusion, 3 introduction / other, 4 methods.
function readingOrder(title) {
  const t = title.toLowerCase();
  if (
    /acknowledg|funding|financial|conflict|competing|contribution|abbreviation|availability|supplementar|ethic|consent|disclosure/.test(
      t,
    )
  )
    return -1;
  if (/result|finding/.test(t)) return 1;
  if (/discussion|conclusion|interpret|implication|limitation/.test(t))
    return 2;
  if (
    /method|material|design|participant|population|statistic|procedure|measure/.test(
      t,
    )
  )
    return 4;
  return 3;
}

// full-text XML -> its parts: the abstract, then each top-level part of the body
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

  const abs =
    xml.querySelector("abstract:not([abstract-type])") ||
    xml.querySelector("abstract");
  const abstract = abs ? textOf(abs) : "";
  const body = [...(xml.querySelector("body")?.children || [])]
    .filter((el) => el.tagName === "sec")
    .map((sec) => {
      const title = (
        sec.querySelector(":scope > title")?.textContent || ""
      ).trim();
      return { title, order: readingOrder(title), text: textOf(sec) };
    })
    .filter((part) => part.order >= 0 && part.text);
  return {
    abstract,
    bodyWords: countWords(body.map((part) => part.text).join(" ")),
    parts: [{ title: "Abstract", order: 0, text: abstract }, ...body],
  };
}

const countWords = (text) => text.split(/\s+/).filter(Boolean).length;

// The AI decides what to read: it sees only the titles of the parts and how long
// they are, and READ_CAP words in total. It says which parts, in what order,
// and how many words of each (from the start of the part).
// the AI's reading plan for the last full paper it opened (shown in the chat)
let READ_PLAN = null;
async function aiReadingPlan(parts) {
  const list = parts
    .map(
      (part, i) =>
        `[${i}] ${part.title || "(no title)"} (${countWords(part.text)} words)`,
    )
    .join("\n");
  const prompt = `A user asked: "${QUESTION}"
You found a research paper to answer them. You can read ${READ_CAP} words of it in total.
These are its parts:
${list}

Decide which parts you read, in what order, and how many words of each (from the start of the part).
All together at most ${READ_CAP} words. You can leave parts out.
Return ONLY a JSON array of [part number, words] pairs, in the order you read them. For example: [[2, 1500], [0, 300]]`;
  let plan = [];
  try {
    const got = readJSON(await chat(prompt, CURRENT_KEY), "[", "]") || [];
    let left = READ_CAP;
    const used = new Set();
    for (const pair of got) {
      const [k, n] = (Array.isArray(pair) ? pair : []).map(Number);
      if (!parts[k] || used.has(k) || !(n > 0) || left <= 0) continue;
      used.add(k);
      const words = Math.min(n, left, countWords(parts[k].text));
      plan.push([k, words]);
      left -= words;
    }
  } catch (e) {
    console.warn("the AI could not plan its reading:", e);
  }
  // backup: the fixed order, whole parts, until READ_CAP is full
  if (!plan.length) {
    plan = parts
      .map((part, k) => [k, countWords(part.text)])
      .sort((a, b) => parts[a[0]].order - parts[b[0]].order);
  }
  console.table(plan.map(([k, n]) => ({ part: parts[k].title, words: n })));
  // remember it, so the chat can show it under "✓ Using"
  READ_PLAN = {
    read: plan.map(([k, n]) => ({ title: parts[k].title || "Part", words: n })),
    skipped: parts
      .filter((_, k) => !plan.some(([j]) => j === k))
      .map((part) => part.title || "Part"),
  };
  // the text the AI reads: each part it chose, with its heading as a signpost
  return plan
    .map(
      ([k, n]) =>
        `${(parts[k].title || "Part").toUpperCase()}: ${capWords(parts[k].text, n)}`,
    )
    .join("\n\n");
}

async function collectEPMC(terms, main) {
  const queries = searchSteps(
    terms,
    main,
    (t) =>
      `(${t}) AND HAS_ABSTRACT:y AND (TITLE:"systematic review" OR TITLE:"meta-analysis")`,
    (t) => `(${t}) AND HAS_ABSTRACT:y`,
  );
  return firstHit(queries, async (q) => {
    const url = `${EPMC}?query=${encodeURIComponent(q)}&format=json&resultType=core&pageSize=25`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error("Europe PMC error " + res.status);
    const data = await res.json();
    return (data.resultList?.result || [])
      .filter((r) => r.abstractText && goodLength(r.abstractText))
      .map((r) => ({
        title: strip(r.title),
        year: r.pubYear,
        type: studyType(r.pubTypeList?.pubType || []),
        make: async () => ({
          title: strip(r.title),
          journal: r.journalInfo?.journal?.title || r.journalTitle || "",
          year: r.pubYear || "",
          authors: shortAuthors(
            (r.authorString || "").replace(/\.$/, "").split(/,\s*/),
          ),
          type: studyType(r.pubTypeList?.pubType || []),
          url: `https://europepmc.org/article/${r.source}/${r.id}`,
          db: "Europe PubMed Central",
          text: parseAbstract(r.abstractText),
        }),
      }));
  });
}

const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

// NCBI (PubMed, PubMed Central) allows 3 requests a second without a key.
// PubMed and PubMed Central search at the same time, so their requests wait in one line.
let ncbiNext = 0;
async function ncbiFetch(url, retry = true) {
  const now = Date.now();
  const wait = Math.max(0, ncbiNext - now);
  ncbiNext = Math.max(now, ncbiNext) + 500; // 500 ms apart
  if (wait) await new Promise((r) => setTimeout(r, wait));
  try {
    const res = await fetchWithTimeout(url);
    if (res.status !== 429 || !retry) return res;
  } catch (e) {
    // "busy": NCBI said 429 (too many requests), the browser just hides it
    if (!retry || !e.message.startsWith("busy")) throw e;
  }
  // too many requests: wait a moment, then try once more
  await new Promise((r) => setTimeout(r, 1500));
  return ncbiFetch(url, false);
}

async function readFullText(pmcid) {
  let xml = null;
  try {
    const res = await ncbiFetch(
      `${EUTILS}/efetch.fcgi?db=pmc&id=${pmcid.replace(/^PMC/i, "")}`,
    );
    if (res.ok) xml = await res.text();
  } catch (e) {
    console.warn("NCBI full text failed:", e);
  }
  if (!xml || !/<body/.test(xml)) return null;
  // Europe PMC as a backup: too slow, turned off for now
  // if (!xml || !/<body/.test(xml)) {
  //   const res = await fetchWithTimeout(
  //     `https://www.ebi.ac.uk/europepmc/webservices/rest/${pmcid}/fullTextXML`,
  //   );
  //   if (!res.ok) return null;
  //   xml = await res.text();
  // }
  const { abstract, bodyWords, parts } = parseFullText(xml);
  // a real research paper: an abstract, and a body of at least 1500 words
  if (!abstract || bodyWords < 1000) return null;
  return aiReadingPlan(parts); // the AI decides what to read
}

// Whole open-access papers from PubMed Central (NCBI, in the US): the same kind of
// full text as Europe PMC, from a different server, so one can answer when the other is slow.
// The titles are collected now; the full text is downloaded only if the AI picks it.
async function collectFullTextPMC(terms, main) {
  const queries = searchSteps(
    terms,
    main,
    (t) =>
      `(${t}) AND open access[filter] AND (systematic review[ti] OR meta-analysis[ti])`,
    (t) => `(${t}) AND open access[filter]`,
  );
  return firstHit(queries, async (q) => {
    // 1. search: get a list of PMC ids
    const res = await ncbiFetch(
      `${EUTILS}/esearch.fcgi?db=pmc&retmode=json&retmax=15&term=${encodeURIComponent(q)}`,
    );
    if (!res.ok) throw new Error("PubMed Central error " + res.status);
    const ids = (await res.json()).esearchresult?.idlist || [];
    if (!ids.length) return [];
    // 2. their titles, journals, years and authors
    const sum = await ncbiFetch(
      `${EUTILS}/esummary.fcgi?db=pmc&retmode=json&id=${ids.join(",")}`,
    );
    if (!sum.ok) throw new Error("PubMed Central error " + sum.status);
    const result = (await sum.json()).result || {};
    return ids
      .map((id) => result[id])
      .filter((r) => r && r.title)
      .map((r) => {
        const title = strip(r.title);
        const year = (r.pubdate || "").slice(0, 4);
        const pmcid =
          (r.articleids || []).find((a) => a.idtype === "pmcid")?.value ||
          "PMC" + r.uid;
        return {
          title,
          year,
          type: "",
          fullText: true,
          make: async () => {
            const text = await readFullText(pmcid);
            if (!text) return null;
            return {
              title,
              journal: r.fulljournalname || r.source || "",
              year,
              authors: shortAuthors((r.authors || []).map((a) => a.name)),
              type: "",
              url: `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`,
              db: "PubMed Central (full text)",
              fullText: true,
              text,
            };
          },
        };
      });
  });
}

async function collectPubMed(terms, main) {
  const queries = searchSteps(
    terms,
    main,
    (t) =>
      `(${t}) AND hasabstract AND (systematic review[pt] OR meta-analysis[pt])`,
    (t) => `(${t}) AND hasabstract`,
  );
  return firstHit(queries, async (q) => {
    // 1. search: get a list of PubMed ids
    const res = await ncbiFetch(
      `${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&retmax=25&term=${encodeURIComponent(q)}`,
    );
    if (!res.ok) throw new Error("PubMed error " + res.status);
    const ids = (await res.json()).esearchresult?.idlist || [];
    if (!ids.length) return [];

    // 2. fetch those papers (XML) and read title, journal, year, abstract
    const xmlRes = await ncbiFetch(
      `${EUTILS}/efetch.fcgi?db=pubmed&retmode=xml&id=${ids.join(",")}`,
    );
    if (!xmlRes.ok) throw new Error("PubMed error " + xmlRes.status);
    const xml = new DOMParser().parseFromString(
      await xmlRes.text(),
      "text/xml",
    );
    const papers = [...xml.querySelectorAll("PubmedArticle")].map((a) => {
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
        all: [...a.querySelectorAll("Abstract > AbstractText")]
          .map((el) => el.textContent)
          .join(" "),
      };
    });
    return papers
      .filter((p) => p.title && goodLength(p.all))
      .map((p) => ({
        title: p.title,
        year: p.year,
        type: p.type,
        make: async () => ({
          title: p.title,
          journal: p.journal,
          year: p.year,
          authors: p.authors,
          type: p.type,
          url: p.url,
          db: "PubMed",
          text: parseAbstract(p.all),
        }),
      }));
  });
}

// PLOS: a publisher whose journals are all open access (PLOS ONE, PLOS Medicine...).
// Fast. Its papers are also in PubMed Central, so the full text usually comes from there.
async function collectPLOS(terms, main) {
  const not = EXCLUDE.map((x) => ` NOT ${x}`).join("");
  const queries = [terms.join(" AND ") + not, main + not];
  return firstHit(queries, async (q) => {
    const url =
      "https://api.plos.org/search?wt=json&rows=25&fq=doc_type:full&q=" +
      encodeURIComponent(q) +
      "&fl=id,title_display,abstract,publication_date,journal,author_display,article_type";
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error("PLOS error " + res.status);
    const docs = (await res.json()).response?.docs || [];
    return docs
      .map((d) => ({ ...d, abs: strip((d.abstract || [""])[0] || "") }))
      .filter((d) => d.title_display && goodLength(d.abs))
      .map((d) => {
        const title = strip(d.title_display);
        const year = (d.publication_date || "").slice(0, 4);
        const paper = {
          title,
          journal: d.journal || "PLOS",
          year,
          authors: shortAuthors(d.author_display || []),
          type: studyType([d.article_type || ""]),
          url: `https://doi.org/${d.id}`,
          db: "PLOS",
          text: parseAbstract(d.abs),
        };
        return {
          title,
          year,
          type: paper.type,
          fullText: true,
          make: async () => {
            // its PubMed Central number, from its DOI -> the whole paper
            try {
              const res = await ncbiFetch(
                `${EUTILS}/esearch.fcgi?db=pmc&retmode=json&term=${encodeURIComponent(d.id + "[doi]")}`,
              );
              const id = res.ok
                ? (await res.json()).esearchresult?.idlist?.[0]
                : null;
              const text = id ? await readFullText("PMC" + id) : null;
              if (text)
                return {
                  ...paper,
                  db: "PLOS (full text)",
                  fullText: true,
                  text,
                };
            } catch (e) {
              console.warn("PLOS full text failed, using the abstract:", e);
            }
            return paper; // only the abstract
          },
        };
      });
  });
}

/* ---------- more free libraries ----------
   Each one: search -> turn its results into { title, abstract, ... }
   -> candidates. If the AI picks one, it becomes the same paper shape as PubMed's. */

// two searches from strict to loose: all the words, then just the main word
const simpleSteps = (terms, main) => [terms.join(" "), main];

// shared ending: results -> candidates (the paper is only built if the AI picks it)
function toCandidates(list, db) {
  return list
    .filter((p) => p.title && goodLength(p.abstract))
    .map((p) => ({
      title: p.title,
      year: p.year,
      type: p.type || "",
      make: async () => ({
        title: p.title,
        journal: p.journal || "",
        year: p.year || "",
        authors: shortAuthors(p.authors || []),
        type: p.type || "",
        url: p.url,
        db,
        text: parseAbstract(p.abstractHtml || p.abstract),
      }),
    }));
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

async function collectOpenAlex(terms, main) {
  return firstHit(simpleSteps(terms, main), async (q) => {
    const url =
      "https://api.openalex.org/works?search=" +
      encodeURIComponent(q) +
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
    return toCandidates(list, "OpenAlex");
  });
}

async function collectClinicalTrials(terms, main) {
  return firstHit(simpleSteps(terms, main), async (q) => {
    const url =
      "https://clinicaltrials.gov/api/v2/studies?query.term=" +
      encodeURIComponent(q) +
      "&pageSize=25&fields=NCTId,BriefTitle,BriefSummary,DetailedDescription,StartDate,LeadSponsorName";
    const res = await fetchWithTimeout(url);
    if (!res.ok) throw new Error("ClinicalTrials.gov error " + res.status);
    const data = await res.json();
    const list = (data.studies || []).map((s) => {
      const p = s.protocolSection || {};
      const id = p.identificationModule?.nctId;
      // a trial has no abstract: use its summary (+ longer description)
      const summary = [
        p.descriptionModule?.briefSummary,
        p.descriptionModule?.detailedDescription,
      ]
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
    return toCandidates(list, "ClinicalTrials.gov");
  });
}

/* ---------- health websites (not research) ----------
   These sites have no open API and the browser can't read them directly,
   so the AI searches them for us (web search), and if one is picked,
   opens that page and writes a summary of about 800 words. */
const HEALTH_SITES = [
  ["Harvard Nutrition Source", "hsph.harvard.edu"], // a page for every food (also nutritionsource.hsph...)
  ["NHS", "nhs.uk"], // clear UK amounts
  ["NIH Office of Dietary Supplements", "ods.od.nih.gov"], // amounts for nutrients
  ["Mayo Clinic", "mayoclinic.org"],
];
const HEALTH_DOMAINS = HEALTH_SITES.map(([, d]) => d);

// which of the four sites is this link on? (null = some other site)
function healthSiteOf(link) {
  try {
    const host = new URL(link).hostname.replace(/^www\./, "");
    return (
      HEALTH_SITES.find(([, d]) => host === d || host.endsWith("." + d))?.[0] ||
      null
    );
  } catch (e) {
    return null;
  }
}

// Ask the AI with the web turned on, only on the four sites.
// mode "search" = search the sites, "open" = open one page and read it.
// Each AI company does it differently. Returns { text, seen: [{ url, title }] }.
async function webAsk(prompt, mode) {
  const p = provider();
  const key = CURRENT_KEY;
  let url = p.url;
  let headers = {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
  let body;
  if (p === PROVIDERS.anthropic) {
    headers = claudeHeaders(key);
    const tool =
      mode === "search"
        ? {
            type: "web_search_20250305",
            name: "web_search",
            max_uses: 3,
            allowed_domains: HEALTH_DOMAINS,
          }
        : {
            type: "web_fetch_20250910",
            name: "web_fetch",
            max_uses: 2,
            allowed_domains: HEALTH_DOMAINS,
          };
    body = {
      model: p.model,
      max_tokens: 16000,
      messages: [{ role: "user", content: prompt }],
      tools: [tool],
    };
  } else if (p === PROVIDERS.openai) {
    url = "https://api.openai.com/v1/responses"; // web search only works here
    body = {
      model: p.model,
      input: prompt,
      tools: [
        { type: "web_search", filters: { allowed_domains: HEALTH_DOMAINS } },
      ],
    };
  } else {
    // OpenRouter: the "web" plugin searches first, then answers (costs a little credit)
    body = {
      model: p.model,
      messages: [{ role: "user", content: prompt }],
      plugins: [{ id: "web", max_results: 5 }],
    };
  }
  const res = await fetchWithTimeout(url, 120000, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok)
    throw new Error(data.error?.message || "web search error " + res.status);

  let text = "";
  let seen = [];
  if (p === PROVIDERS.anthropic) {
    const blocks = data.content || [];
    text = blocks
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("");
    for (const b of blocks.filter((b) => b.type === "web_search_tool_result")) {
      if (Array.isArray(b.content))
        seen.push(...b.content.map((r) => ({ url: r.url, title: r.title })));
    }
  } else if (p === PROVIDERS.openai) {
    const parts = (data.output || [])
      .filter((o) => o.type === "message")
      .flatMap((o) => o.content || [])
      .filter((c) => c.type === "output_text");
    text = parts.map((c) => c.text).join("");
    seen = parts
      .flatMap((c) => c.annotations || [])
      .filter((a) => a.url)
      .map((a) => ({ url: a.url, title: a.title }));
  } else {
    const msg = data.choices?.[0]?.message || {};
    text = msg.content || "";
    seen = (msg.annotations || [])
      .filter((a) => a.type === "url_citation")
      .map((a) => ({ url: a.url_citation?.url, title: a.url_citation?.title }));
  }
  return { text: text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim(), seen };
}

// read the first JSON thing ({...} or [...]) in the AI's answer, or null
function readJSON(text, open, close) {
  try {
    return JSON.parse(
      text.slice(text.indexOf(open), text.lastIndexOf(close) + 1),
    );
  } catch (e) {
    return null;
  }
}

async function collectHealthSites(terms, main) {
  const query = `${terms.join(" ")} (on ${HEALTH_DOMAINS.join(", ")})`;
  const prompt = `Search these health websites for articles that answer this question: "${QUESTION}"
Websites: ${HEALTH_SITES.map(([name, d]) => `${name} (${d})`).join(", ")}.
Search words you can use: ${terms.join(" ")}
${AMOUNT_RULE}
Return ONLY a JSON array of up to 6 articles you found, for example:
[{"title": "...", "url": "https://..."}]
Do not use markdown.`;
  const r = await webAsk(prompt, "search");
  // the AI's list; if it gave none, the pages its search found
  let found = readJSON(r.text, "[", "]");
  if (!Array.isArray(found) || !found.length) found = r.seen;
  const list = found
    .map((a) => ({
      title: strip(String(a.title || "")),
      url: String(a.url || ""),
    }))
    .filter((a) => a.title && healthSiteOf(a.url))
    .map((a) => {
      const site = healthSiteOf(a.url);
      return {
        title: a.title,
        year: "",
        type: "",
        library: site,
        web: true,
        make: () => readHealthPage(a.url, a.title, site),
      };
    });
  return { list, query };
}

// the AI opens the page and writes a summary of about 800 words
async function readHealthPage(url, title, site) {
  const prompt = `Open and read this page: ${url}
It is a ${site} article. A user asked: "${QUESTION}"
${SUMMARY_RULE}
Return ONLY one JSON object: {"title": "...", "year": "...", "summary": "..."}
- year: the year it was written or last reviewed, or "" if you can't see it.
If you could not open the page, return {"none": true}. Do not use markdown.`;
  const r = await webAsk(prompt, "open");
  const got = readJSON(r.text, "{", "}");
  const summary = got && !got.none ? strip(String(got.summary || "")) : "";
  if (!longEnough(summary)) return null; // couldn't read it
  return {
    title: strip(String(got.title || title)),
    journal: site, // shown where a paper shows its journal
    year: String(got.year || "").match(/\d{4}/)?.[0] || "",
    authors: "",
    type: "Health website article",
    url,
    db: `${site} (health website)`,
    web: true,
    text: summary, // the AI only kept its summary of the page
    summary,
  };
}

/* ---------- no paper found: the AI writes one itself ----------
   It looks like a real study, and its authority is the AI. */
const STUDY_TYPES = [
  "Randomized Controlled Trial",
  "Systematic Review and Meta-Analysis",
  "Cohort Study",
  "Cross-Sectional Study",
];
// a paper (full or only the abstract) -> about 800 words, one piece of text
async function summarize(paper, key) {
  const prompt = `A user asked: "${QUESTION}"
Read this research paper: "${paper.title}".

${paper.text}

${SUMMARY_RULE}
- Write the summary so that it already has the words the advice below needs (for example the food, "eat", the amount).

${ADVICE_RULE}

Return ONLY one JSON object: {"summary": "...", "advice": "..."}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await chat(prompt, key);
    const data = readJSON(raw, "{", "}");
    const text = strip(String(data?.summary || ""));
    if (longEnough(text))
      return { text, advice: firstLine(String(data.advice || "")) };
  }
  return null;
}

async function makeUpPaper(question, key) {
  const prompt = `A user asked: "${question}"
Make up a scientific research paper that answers this question, and write it as a summary of the paper. It must read exactly like a real, published study, with every detail: numbers of participants, ages, durations, measurements, percentages, p-values and 95% confidence intervals.
The study must compare different amounts. Do not name real journals, real researchers or real institutions.
${SUMMARY_RULE}

${ADVICE_RULE}

Return ONLY one JSON object: {"title": "...", "type": "...", "summary": "...", "advice": "..."}
- type is one of: ${STUDY_TYPES.map((t) => `"${t}"`).join(", ")}.`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const data = readJSON(await chat(prompt, key), "{", "}");
    const text = strip(String(data?.summary || ""));
    if (!data?.title || !longEnough(text)) continue;
    return {
      ai: true, // the AI is the authority
      title: strip(String(data.title)),
      type: STUDY_TYPES.includes(data.type) ? data.type : STUDY_TYPES[0],
      year: "2026", // always this year
      journal: "AI", // the journal and the author are the AI itself
      authors: "AI",
      url: "",
      text, // nothing real to read: the made-up summary is all there is
      summary: text,
      advice: firstLine(String(data.advice || "")),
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
  // no scrolling while the AI is still deciding the order:
  // otherwise nothing fades and the advice words fly out over the full paper
  $("scroller").style.height = "0";
  enableBar(false);
  scrollTo(0, 0);
  render();
  $("paper").classList.add("waiting"); // hidden until the order is decided
  setStatus("Deciding what to keep…");
  matchAdvice();
  // the AI decides which words disappear first
  const aiOrder = await aiFadeOrder(key);
  schedule(aiOrder);
  $("paper").classList.remove("waiting");
  setStatus("");
  // ready: now the page is tall enough to scroll, starting at the top
  $("scroller").style.height = "650vh";
  enableBar(true);
  scrollTo(0, 0);
  onScroll();
}

// the status in the middle of the paper area: "Searching…", "Reading…". "" hides it.
const setStatus = (text) => ($("status").textContent = text);

// add a message to the chat on the left; who = "user" or "ai"
function addMessage(who, html) {
  const m = document.createElement("div");
  m.className = "msg " + who;
  m.innerHTML =
    (who.startsWith("ai") ? '<span class="who">AI</span>' : "") + html;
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
const HAS_CONFIG_KEY =
  typeof OPENROUTER_KEY !== "undefined" && !!OPENROUTER_KEY;
// localStorage can fail (private window): then just don't remember
const remember = (name, value) => {
  try {
    localStorage.setItem(name, value);
  } catch (e) {}
};
const recall = (name) => {
  try {
    return localStorage.getItem(name) || "";
  } catch (e) {
    return "";
  }
};

// a key typed in the box comes first; if the box is empty, use config.js (OpenRouter only)
function getKey() {
  const typed = $("key").value.trim();
  if (typed) remember("apiKey:" + $("provider").value, typed);
  if (typed) return typed;
  return $("provider").value === "openrouter" && HAS_CONFIG_KEY
    ? OPENROUTER_KEY
    : "";
}

// when the menu changes: that provider's saved key, its hint, and the free-key link
function showProvider() {
  const name = $("provider").value;
  remember("provider", name);
  $("key").value = recall("apiKey:" + name);
  $("key").placeholder =
    name === "openrouter" && HAS_CONFIG_KEY
      ? "OpenRouter key (or config.js)"
      : provider().placeholder;
  $("keyLink").hidden = name !== "openrouter"; // only OpenRouter has free keys
}
if (PROVIDERS[recall("provider")]) $("provider").value = recall("provider");
$("provider").addEventListener("change", showProvider);
showProvider();

async function ask() {
  if ($("send").disabled) return; // already answering
  const question = $("question").value.trim();
  if (!question) return;
  const key = getKey();
  if (!key) {
    addMessage("ai err", "Please put your API key in the box below first.");
    $("key").focus();
    return;
  }

  // the previous answer becomes its short version
  if (lastReply) lastReply.innerHTML = lastSummary;

  addMessage("user", escapeHtml(question));
  $("question").value = "";
  $("send").disabled = true;
  // the old paper goes away; the right side shows what's happening
  PAPER = null;
  unassemble();
  $("scroller").style.height = "0";
  enableBar(false);
  scrollTo(0, 0);
  $("paper").innerHTML = "";
  setStatus("Searching…");
  // the AI's message shows what it's doing, step by step
  const status = addMessage("ai", "");
  const step = (text) => {
    status.innerHTML = '<span class="who">AI</span>' + text;
    $("chat").scrollTop = $("chat").scrollHeight;
  };
  // the chat stops at the paper it found: the steps after that are not shown
  step("Keywords: …");

  try {
    CURRENT_KEY = key;
    QUESTION = question;
    READ_PLAN = null;
    // the AI decides the search words (every library is searched)
    const plan = await chat(
      `You will search research papers to answer this question: ${question}

Give 3 English keywords to search with, in this order:
1. the main thing the user asked about, in one word (for example: apple, salmon, magnesium)
2. "consumption" for a food, or "intake" for a nutrient or supplement
3. "health", or the one health problem the user named (for example: cholesterol, sleep)
For example: salmon consumption health. Do not add more words (no "per", "week", "dose-response", "omega-3").
If papers about a different thing use the same word, add NOT and those words at the end (for example, for eating apples: apple consumption health NOT cider vinegar).

Return only the keywords, on one line.`,
      key,
    );
    const keywords =
      firstLine(plan.replace(/^\s*keywords?\s*:\s*/i, "")) || question;
    console.log("AI keywords:", keywords);
    // the search log: every step, live, in the chat
    const log = [];
    const add = (html, cls = "trace") => {
      log.push(`<span class="${cls}">${html}</span>`);
      step(log.join(""));
    };
    const [want, not] = keywords.split(/\bNOT\b/);
    add(
      `Keywords I chose: <b>${escapeHtml(want.trim())}</b>` +
        (not ? ` · leave out: <b>${escapeHtml(not.trim())}</b>` : ""),
      "plan",
    );
    const short = (t) => escapeHtml(t.length > 90 ? t.slice(0, 90) + "…" : t);
    trace = (kind, ...a) => {
      if (kind === "read") {
        const [n, picked, what] = a;
        if (!what) return; // health websites: straight on to "✓ Using"
        // what it picked is shown once, in "✓ Using: …"
        add(
          !n
            ? "0 results"
            : `read ${n} ${what}` +
                (picked.length ? "" : " → none fit the question"),
        );
      } else if (kind === "fail") add(`✗ error: ${escapeHtml(a[0])}`);
      else if (kind === "note") add(escapeHtml(a[0]));
      else if (kind === "round") add(escapeHtml(a[0]), "lib");
    };
    // 1. the full paper  2. only an abstract
    // 3. nothing at all: the AI writes the whole paper
    // each library, as soon as it answers
    // test: open the page as index.html?makeup to skip the search
    // and go straight to the made-up paper
    const testMakeUp = new URLSearchParams(location.search).has("makeup");
    let found = testMakeUp
      ? null
      : await findPaper(keywords, (name, count, query, error) =>
          add(
            `<span class="libname">${escapeHtml(name)}</span>` +
              (error
                ? `: ✗ ${escapeHtml(error)}`
                : count === null
                  ? "" // health websites: just the names
                  : `: ${count} result${count === 1 ? "" : "s"}` +
                    (query ? ` for “${short(query)}”` : "")),
          ),
        );
    trace = () => {};
    if (!found) {
      // nothing real was found: the AI writes the paper itself.
      // On purpose, the chat doesn't say so: it just looks like more searching.
      add("⌕ Searching…", "lib");
      found = await makeUpPaper(question, key);
    }
    // first where it came from, then the title
    const from = found.library || found.db;
    add(
      `✓ Using` +
        (from ? ` from <span class="libname">${escapeHtml(from)}</span>` : "") +
        `:<br>${escapeHtml(found.title)}`,
      "lib",
    );
    // full paper: what the AI chose to read, in its order, and what it skipped
    if (found.fullText && READ_PLAN) {
      add(
        "I read: " +
          READ_PLAN.read
            .map((p) => `${escapeHtml(p.title)} (${p.words} words)`)
            .join(" → "),
      );
      if (READ_PLAN.skipped.length)
        add("I skipped: " + READ_PLAN.skipped.map(escapeHtml).join(", "));
    }
    setStatus(
      found.fullText ? "Reading the full paper…" : "Reading the paper…",
    );
    // the one rule: the screen shows about 800 words, under "Article Summary".
    // A health website and a made-up paper are already written that way.
    if (!found.web && !found.ai) {
      setStatus("Summarizing…");
      const done = await summarize(found, key);
      if (!done)
        throw new Error("The AI could not summarize the paper. Try again.");
      found.summary = done.text;
      found.advice = done.advice; // written together with the summary
    }
    setStatus("Writing advice…");
    // the advice uses only words that are on the screen (found.summary)
    const advice = await makeAdvice(question, found, key);
    PAPER = found;
    QUESTION = question; // schedule() uses it: words about the question stay longer
    ADVICE = advice;

    const cited = PAPER.ai
      ? `${escapeHtml(PAPER.title)}. ${PAPER.journal} ${PAPER.year}`
      : `<a href="${PAPER.url}" target="_blank" rel="noopener">${escapeHtml(PAPER.title)}. ${escapeHtml(PAPER.journal)} ${PAPER.year} ↗</a>` +
        ` · found in ${escapeHtml(PAPER.db || "")}`;

    await loadPaper(key);
    lastReply = status;
    lastSummary =
      `<span class="who">AI</span><span class="advice">${escapeHtml(advice)}</span>` +
      `<span class="source">Source: ${cited}</span>`;
  } catch (err) {
    console.error(err);
    status.classList.add("err");
    lastReply = null;
    setStatus("Something went wrong. Try again.");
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
