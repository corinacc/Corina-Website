// IAT 806 · In-class · 00 STARTER
// ------------------------------------------------------------
// Creatures that wander around, chase the mouse when it comes
// close, and run away when you click near them.
//
// This sketch WORKS. That is not the question today.
// The question is: what happens when we have to change it?
// ------------------------------------------------------------
const STATES = {
  fleeing: "fleeing",
  wandering: "wandering",
  chasing: "chasing",
};

let creatures = [];
let target = { x: 0, y: 0 };

function setup() {
  createCanvas(600, 400);
  for (let i = 0; i < 20; i++) {
    let type;
    if (random() < 0.5) {
      type = "brave";
    } else {
      type = "timid";
    }
    creatures.push(new Creature(random(width), random(height), type));
  }
}

function draw() {
  background(240);
  target = { x: mouseX, y: mouseY };
  for (let c of creatures) {
    c.update(target);
    c.show(target);
  }

  noStroke();
  fill(0);
  textSize(12);
  text("move the mouse near them · click to scare them", 10, 20);
}

function mousePressed() {
  for (let c of creatures) {
    if (dist(c.x, c.y, target.x, target.y) < 150) {
      c.state = STATES.fleeing;
    }
  }
}

class Creature {
  constructor(x, y, type) {
    this.x = x;
    this.y = y;
    this.type = type;
    this.state = STATES.wandering;
  }

  update(target) {
    let d = dist(this.x, this.y, target.x, target.y);

    switch (this.state) {
      // wandering
      case STATES.wandering:
        this.x += random(-2, 2);
        this.y += random(-2, 2);
        if (d < 100) {
          // switch to chasing
          this.state = STATES.chasing;
        }
        break;
      // fleeing
      case STATES.chasing:
        if (this.type === "brave") {
          this.x = lerp(this.x, target.x, 0.05);
          this.y = lerp(this.y, target.y, 0.05);
        } else if (this.type === "timid") {
          this.x = lerp(this.x, target.x, 0.015);
          this.y = lerp(this.y, target.y, 0.015);
        }
        if (d > 150) {
          this.state = STATES.wandering;
        }
        break;
      // chasing
      case STATES.fleeing:
        let angle = atan2(this.y - target.y, this.x - target.x);
        if (this.type === "brave") {
          this.x += cos(angle) * 2;
          this.y += sin(angle) * 2;
        } else if (this.type === "timid") {
          this.x += cos(angle) * 5;
          this.y += sin(angle) * 5;
        }
        if (d > 200) {
          this.state = STATES.wandering;
        }
        break;
    }

    this.x = constrain(this.x, 15, width - 15);
    this.y = constrain(this.y, 15, height - 15);
  }

  show(target) {
    stroke(0);
    strokeWeight(1);
    if (this.state === STATES.fleeing) {
      fill(255, 90, 90);
    } else if (this.type === "brave") {
      fill(255, 200, 0);
    } else if (this.type === "timid") {
      fill(140, 190, 255);
    }
    circle(this.x, this.y, 30);

    // the eye looks at the mouse
    let angle = atan2(target.y - this.y, target.x - this.x);
    fill(255);
    circle(this.x + cos(angle) * 6, this.y + sin(angle) * 6, 12);
    fill(0);
    circle(this.x + cos(angle) * 8, this.y + sin(angle) * 8, 5);

    // stop fleeing once we're far enough away
    // if (this.isFleeing && dist(this.x, this.y, mouseX, mouseY) > 200) {

    // }
  }
}
