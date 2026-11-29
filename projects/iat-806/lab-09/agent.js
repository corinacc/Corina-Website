// agent.js
// You type a wish for a background. The model answers with a "recipe" (JSON),
// and sketch.js paints it behind you.

let busy = false; // true while waiting for the model, so Enter can't send twice

async function makeScene() {
  const wish = document.querySelector("#wish").value.trim();
  const status = document.querySelector("#status");
  const button = document.querySelector("#send");
  if (!wish || busy) return;
  busy = true;

  //  Change it, try a few versions, see how the scenes change.
  const prompt = `
You are a amazing painter. A person stands in front of a camera and makes a wish for the world behind them.

Rules:
- If the wish names a color for a part (sky, sun, moon, clouds, mountains, grass), that part MUST be that color.
- Every other color matches the mood of the wish.
- Every color is a plain hex string like "#123456".

Example wish: "yellow grass at night"
Example answer:
{"title": "Golden Midnight Meadow", "skyTop": "#0b1033", "skyBottom": "#2a2f6b", "sunOrMoon": "moon", "sunMoonColor": "#faf138", "cloudColor": "#5a5f8a", "mountainColor": "#1c2347", "grassColor": "#f2d22e", "weather": "fireflies"}

Now the real wish: "${wish}"
Answer with ONLY one JSON object with the same keys, no other words.
weather is one of "rain", "snow", "fireflies", "none".
Do not use markdown. Do not use backticks. Start your answer with { and end with }.
`;

  button.disabled = true;
  status.textContent =
    "Painting your world... (the first time is slow while the model loads)";

  try {
    const answer = await chat(prompt); // chat() is in ollama.js or webllm.js
    const newScene = readScene(answer);
    if (!newScene) {
      console.log(answer); // see what the model said
      status.textContent =
        "The model said something I couldn't read. Try again, or change the prompt.";
      return;
    }
    scene = newScene; // `scene` lives in sketch.js
    buildScene();
    status.textContent = `You wished: ${wish}\nThe AI painter named it: “${scene.title}”`;
  } catch (error) {
    status.textContent =
      "Couldn't reach the model: " + error.message + "\nIs Ollama running?";
  } finally {
    button.disabled = false;
    busy = false;
  }
}

// Check the answer before you use it, like color.js:
// clean it, check each value, use it only if it's good, or keep the old one.
function readScene(answer) {
  // 1. Clean: keep only the { ... } part
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start === -1 || end === -1) return null;

  let data;
  try {
    data = JSON.parse(answer.slice(start, end + 1));
  } catch (e) {
    return null;
  }

  // 2. Start from the current scene, then check each value
  const next = { ...scene };

  // colors: is it a real color? (same check as color.js)
  for (const key of [
    "skyTop",
    "skyBottom",
    "sunMoonColor",
    "cloudColor",
    "mountainColor",
    "grassColor",
  ]) {
    if (CSS.supports("color", data[key])) next[key] = data[key];
  }

  // words: is it one of the choices?
  if (["rain", "snow", "fireflies", "none"].includes(data.weather)) {
    next.weather = data.weather;
  }
  if (["sun", "moon", "none"].includes(data.sunOrMoon)) {
    next.sunOrMoon = data.sunOrMoon;
  }

  // title: is it text?
  if (typeof data.title === "string") next.title = data.title;

  return next;
}

// Call the model only when something happens: a click or Enter. Never in draw().
document.querySelector("#send").addEventListener("click", makeScene);
document.querySelector("#wish").addEventListener("keydown", (e) => {
  if (e.key === "Enter") makeScene();
});
