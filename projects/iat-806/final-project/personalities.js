// IAT 806 · Final project · personalities.js
// ------------------------------------------------------------
// Everything that makes the words of the paper DIFFERENT lives
// in this file.
//
// The AI gives every sentence a personality: WHY it let that
// sentence go. Every word in the sentence then gets that personality.
//
// The AI is told about it automatically (its name + description).
//// ------------------------------------------------------------

// a random number between min and max
const between = (min, max) => min + Math.random() * (max - min);

// what every personality has: a name, a description for the AI,
// a colour, how it swims, and how it leaves
class Personality {
  constructor(name, description, color, swimStyle, leaveStyle) {
    this.name = name; // the word the AI answers with, e.g. "uncertain"
    this.description = description; // what the AI is told it means
    this.color = color; // its colour while it floats away
    this.swimStyle = swimStyle; // { speed: [min, max] s, move: [min, max] px, turn: deg }
    this.leaveStyle = leaveStyle; // { rise: px, up: s }
  }

  // how it swims while it is still on the paper: its own random path.
  swim(word) {
    const { speed, move, turn } = this.swimStyle;
    const s = word.el.style;
    s.setProperty("--sd", between(...speed).toFixed(2) + "s");
    s.setProperty("--sdl", (-between(0, speed[1])).toFixed(2) + "s");
    s.setProperty("--ax", between(...move).toFixed(1) + "px");
    s.setProperty("--ay", between(...move).toFixed(1) + "px");
    s.setProperty("--ar", between(-turn, turn).toFixed(1) + "deg");
  }

  // how it leaves: it floats up, takes this colour, then fades.
  // A personality can use this one
  leave(word) {
    const s = word.el.style;
    s.setProperty("--drawer", this.color);
    s.setProperty("--rise", this.leaveStyle.rise + "px");
    s.setProperty("--up", this.leaveStyle.up + "s");
    s.setProperty("--gx", between(-30, 30).toFixed(0) + "px"); // drifts a little sideways
  }
}

// every word starts like this, before the AI has decided
class Ordinary extends Personality {
  constructor() {
    super(
      "ordinary",
      "",
      "#6b7480", // dark grey
      { speed: [3, 5], move: [1.5, 3], turn: 2 },
      { rise: 36, up: 1.4 },
    );
  }
}

class Irrelevant extends Personality {
  constructor() {
    super(
      "irrelevant",
      "it has nothing to do with the question",
      "#9aa1a9", // light grey
      { speed: [3, 5], move: [2, 3.5], turn: 2.5 }, // a little looser
      { rise: 40, up: 1.4 },
    );
  }
}

class Uncertain extends Personality {
  constructor() {
    super(
      "uncertain",
      "it is not sure enough (may, might, limited evidence...)",
      "#e0a21b",
      { speed: [1.6, 2.4], move: [1.5, 3], turn: 2 }, // a little quicker, restless
      { rise: 24, up: 0.8 },
    ); // a short hop, then gone
  }

  // its own leave(): it wobbles further sideways, unsure where to go
  leave(word) {
    super.leave(word);
    word.el.style.setProperty(
      "--gx",
      (Math.random() < 0.5 ? -1 : 1) * between(40, 70) + "px",
    );
  }
}

class Contradicts extends Personality {
  constructor() {
    super(
      "contradicts",
      "it goes against your advice",
      "#3d6fd6", // blue
      { speed: [4.5, 6], move: [1.5, 3], turn: 1.5 }, // a little heavier, slower
      { rise: 30, up: 2 },
    );
  }
}

class Supports extends Personality {
  constructor() {
    super(
      "supports",
      "it supports your advice",
      "#1fa96b", // green
      { speed: [3.5, 5], move: [1.5, 3], turn: 1.5 }, // calm
      { rise: 54, up: 2.2 },
    ); // floats highest, slowest
  }
}

// the only place that lists every personality.
// ORDINARY is not on the list， it's only the starting one.
const ORDINARY = new Ordinary();
const PERSONALITIES = [
  new Irrelevant(),
  new Uncertain(),
  new Contradicts(),
  new Supports(),
];

// the AI's answer ("uncertain") -> that personality (unknown -> ordinary)
function personalityFor(name) {
  return PERSONALITIES.find((p) => p.name === name) || ORDINARY;
}
