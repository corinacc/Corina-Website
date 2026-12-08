// IAT 806 · Lab 10 starter
// ------------------------------------------------------------
// The creature sketch from class. Creatures wander around, chase
// their target when it comes close, and run away when you click
// near them.
//
// The three places you can change it:
//
//   1. STATES   → the STATES list, the switch in update(), and show()
//   2. TARGET   → draw() decides what the creatures react to
//   3. PERSONALITIES → personalities.js. How each kind of creature
//                     chases, flees, and what colour it is.
// ------------------------------------------------------------

// every state a creature can be in
const STATES = {
  wandering: "wandering",
  chasing: "chasing",
  fleeing: "fleeing",
  // ADD "dizzy" state
  // only when you press SPACE near the red ball.
  dizzy: "dizzy",
};

let creatures = [];
let enemy;

function setup() {
  let canvas = createCanvas(600, 400);
  canvas.parent("sketch-holder"); // put the canvas inside <div id="sketch-holder">

  enemy = new Ball();
  for (let i = 0; i < 20; i++) {
    creatures.push(
      new Creature(random(width), random(height), randomPersonality()),
    );
  }
}

function draw() {
  background(240);

  // ADD the creatures now react to the red ball
  // draw()  hands it a different target.
  enemy.move();
  let target = { x: enemy.x, y: enemy.y };
  // the red ball become the target for the creatures.

  for (let c of creatures) {
    c.update(target);
    c.show(target);
  }

  // draw the red ball so you can see it
  enemy.show();

  noStroke();
  fill(0);
  textSize(12);
  text(
    "they chase the red ball · click to scare them · SPACE makes the ones near the ball dizzy",
    10,
    20,
  );
}

function mousePressed() {
  for (let c of creatures) {
    if (dist(c.x, c.y, mouseX, mouseY) < 150) {
      c.state = STATES.fleeing;
    }
  }
}

// ADD the only way into the dizzy state.
// Press SPACE and every creature within 50 pixels of the red ball gets dizzy.
function keyPressed() {
  if (key === " ") {
    for (let c of creatures) {
      // ADD: only the creatures close to the red ball
      if (dist(c.x, c.y, enemy.x, enemy.y) < 50) {
        c.state = STATES.dizzy;
        c.dizzyStart = millis(); // remember when it got dizzy
      }
    }
    return false;
  }
}

class Creature {
  constructor(x, y, personality) {
    this.x = x;
    this.y = y;
    this.personality = personality; // a Brave, a Timid, ... from personalities.js
    this.state = STATES.wandering;
    this.dizzyStart = 0; // the time it became dizzy
  }

  update(target) {
    let d = dist(this.x, this.y, target.x, target.y);

    switch (this.state) {
      case STATES.wandering:
        this.wander();
        if (d < 100) {
          this.state = STATES.chasing;
        }
        break;

      case STATES.chasing:
        this.personality.chase(this, target); // ask the personality
        if (d > 150) {
          this.state = STATES.wandering;
        }
        break;

      case STATES.fleeing:
        // run away from the mouse, not from the target
        let mouse = { x: mouseX, y: mouseY };
        this.personality.flee(this, mouse); // ask the personality
        // stop fleeing once it 200  away from the mouse
        if (dist(this.x, this.y, mouseX, mouseY) > 200) {
          // after fleeing, go back to wandering
          this.state = STATES.wandering;
        }
        break;

      // ADD the dizzy case.
      // The way OUT: after 3 seconds and goes back to wandering.
      case STATES.dizzy:
        this.x += random(-4, 4);
        this.y += random(-4, 4);
        if (millis() - this.dizzyStart > 3000) {
          this.state = STATES.wandering;
        }
        break;
    }

    // stay on the canvas
    this.x = constrain(this.x, 15, width - 15);
    this.y = constrain(this.y, 15, height - 15);
  }

  // jitter around
  wander() {
    this.x += random(-2, 2);
    this.y += random(-2, 2);
  }

  show(target) {
    stroke(0);
    strokeWeight(1);
    if (this.state === STATES.fleeing) {
      fill(255, 90, 90);
    } else if (this.state === STATES.dizzy) {
      // ADD dizzy creatures turn pink
      fill(255, 160, 220);
    } else {
      fill(this.personality.color);
    }
    circle(this.x, this.y, 30);

    // the eye looks at the target
    let angle = atan2(target.y - this.y, target.x - this.x);
    fill(255);
    circle(this.x + cos(angle) * 6, this.y + sin(angle) * 6, 12);
    fill(0);
    circle(this.x + cos(angle) * 8, this.y + sin(angle) * 8, 5);
  }
}

// ADD a red ball  moves in a circle around the canvas
class Ball {
  constructor() {
    this.angle = 0; // where on the circle the ball is
    this.radius = 130; // how big the circle is
    this.speed = 0.015; // how fast it goes around
    this.x = width / 2 + this.radius;
    this.y = height / 2;
  }

  move() {
    this.angle += this.speed;
    this.x = width / 2 + cos(this.angle) * this.radius;
    this.y = height / 2 + sin(this.angle) * this.radius;
  }

  show() {
    noStroke();
    fill("red");
    circle(this.x, this.y, 25);
  }
}
