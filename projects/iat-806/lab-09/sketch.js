// sketch.js
// Draws the background and puts you (from the webcam) in front of it.
// agent.js asks the model for a new `scene`, then calls buildScene().

let video;
let bodySegmentation;
let segmentation;

// The scene the model controls. These are the starting values.
let scene = {
  title: "A quiet evening",
  skyTop: "midnightblue",
  skyBottom: "salmon",
  sunOrMoon: "moon",
  sunMoonColor: "lightyellow",
  cloudColor: "white",
  mountainColor: "slateblue",
  grassColor: "seagreen",
  weather: "fireflies",
};

// These stay the same in every world (the model doesn't choose them)
const MOUNTAIN_HEIGHT = 5; // 0 to 10
const AMOUNT = 60; // how many raindrops, snowflakes or fireflies
const SPEED = 3; // 1 to 10
const CLOUDS = 3; // how many clouds

// Shapes made once per scene, so they don't jump around every frame
let farMountains = [];
let nearMountains = [];
let blades = [];
let cloudList = [];
let particles = [];

const GROUND = 0.78; // where the grass starts, as a part of the height

async function setup() {
  const canvas = createCanvas(800, 600);
  canvas.parent("sketch-holder");

  video = createCapture(VIDEO);
  video.size(640, 480);
  video.hide();

  // draw the first scene right away, while the body model is still loading
  buildScene();

  bodySegmentation = await ml5.bodySegmentation("BodyPix", {
    maskType: "background",
  });
  bodySegmentation.detectStart(video, (result) => {
    segmentation = result;
  });
}

// Make the mountains, grass, clouds and weather for the current `scene`
function buildScene() {
  const groundY = height * GROUND;
  const tall = map(MOUNTAIN_HEIGHT, 0, 10, 0, height * 0.55);

  noiseSeed(floor(random(10000))); // new mountain shapes every time
  farMountains = [];
  nearMountains = [];
  for (let x = 0; x <= width; x += 8) {
    farMountains.push({ x, y: groundY - noise(x * 0.004) * tall });
    nearMountains.push({ x, y: groundY - noise(500 + x * 0.008) * tall * 0.7 });
  }

  blades = [];
  for (let i = 0; i < 220; i++) {
    blades.push({
      x: random(width),
      y: random(groundY, height),
      h: random(6, 16),
      lean: random(-4, 4),
    });
  }

  cloudList = [];
  for (let i = 0; i < CLOUDS; i++) {
    cloudList.push({
      x: random(width),
      y: random(30, groundY * 0.45),
      w: random(70, 140),
      v: random(0.2, 0.6),
    });
  }

  particles = [];
  for (let i = 0; i < AMOUNT; i++) {
    particles.push(newParticle(true));
  }
}

// One raindrop / snowflake / firefly
function newParticle(anywhere) {
  return {
    x: random(width),
    y: anywhere ? random(height) : -10, // new ones start at the top
    size: random(3, 8),
    phase: random(TWO_PI),
  };
}

function draw() {
  drawSky();
  drawSunOrMoon();
  drawClouds();
  drawMountains();
  drawGrass();
  drawPerson();
  drawParticles(); // rain, snow or fireflies, in front of you
  drawTitle();
}

function drawSky() {
  const groundY = height * GROUND;
  const top = color(scene.skyTop);
  const bottom = color(scene.skyBottom);
  for (let y = 0; y < groundY; y++) {
    stroke(lerpColor(top, bottom, y / groundY));
    line(0, y, width, y);
  }
}

function drawSunOrMoon() {
  if (scene.sunOrMoon === "none") return;
  const x = width * 0.78;
  const y = height * 0.2;
  const c = color(scene.sunMoonColor);
  noStroke();

  // soft glow
  for (let r = 130; r > 70; r -= 15) {
    c.setAlpha(25);
    fill(c);
    circle(x, y, r);
  }
  c.setAlpha(255);
  fill(c);
  circle(x, y, 70);

  if (scene.sunOrMoon === "moon") {
    fill(
      lerpColor(
        color(scene.skyTop),
        color(scene.skyBottom),
        y / (height * GROUND),
      ),
    );
    circle(x + 22, y - 10, 62);
  }
}

function drawClouds() {
  noStroke();
  const c = color(scene.cloudColor);
  c.setAlpha(220);
  fill(c);
  for (let cloud of cloudList) {
    // one cloud = two ellipses about the same size,
    // the second one moved a little to the right and down
    ellipse(cloud.x, cloud.y, cloud.w, cloud.w * 0.4);
    ellipse(
      cloud.x + cloud.w * 0.3,
      cloud.y + cloud.w * 0.08,
      cloud.w * 0.9,
      cloud.w * 0.36,
    );

    cloud.x += cloud.v;
    if (cloud.x - cloud.w > width) cloud.x = -cloud.w; // drift back in from the left
  }
}

function drawMountains() {
  const groundY = height * GROUND;
  noStroke();

  // far mountains are faded into the sky
  fill(lerpColor(color(scene.mountainColor), color(scene.skyBottom), 0.45));
  beginShape();
  vertex(0, groundY);
  for (let p of farMountains) vertex(p.x, p.y);
  vertex(width, groundY);
  endShape(CLOSE);

  fill(scene.mountainColor);
  beginShape();
  vertex(0, groundY);
  for (let p of nearMountains) vertex(p.x, p.y);
  vertex(width, groundY);
  endShape(CLOSE);
}

function drawGrass() {
  const groundY = height * GROUND;
  noStroke();
  fill(scene.grassColor);
  rect(0, groundY, width, height - groundY);

  // little blades, a bit darker than the grass
  stroke(lerpColor(color(scene.grassColor), color("black"), 0.25));
  strokeWeight(1.5);
  for (let b of blades) {
    line(b.x, b.y, b.x + b.lean, b.y - b.h);
  }
}

function drawPerson() {
  if (!segmentation) {
    noStroke();
    fill(255);
    textSize(16);
    textAlign(CENTER, CENTER);
    text("Loading the camera...", width / 2, height / 2);
    return;
  }
  // keep only the pixels where the mask says "person"
  const person = video.get();
  person.mask(segmentation.mask);
  image(person, 0, 0, width, height);
}

function drawParticles() {
  const s = SPEED;
  for (let p of particles) {
    const sway = sin(frameCount * 0.03 + p.phase);

    if (scene.weather === "rain") {
      p.y += s * 3;
      stroke(180, 200, 255, 180);
      strokeWeight(1.5);
      line(p.x, p.y, p.x - 1, p.y + 12);
    } else if (scene.weather === "snow") {
      p.y += s * 0.5;
      p.x += sway * 0.6;
      noStroke();
      fill(255, 240);
      circle(p.x, p.y, p.size);
    } else if (scene.weather === "fireflies") {
      p.x += sway * s * 0.3;
      p.y += cos(frameCount * 0.025 + p.phase * 2) * s * 0.3;
      const glow = 150 + 105 * sin(frameCount * 0.1 + p.phase);
      noStroke();
      fill(255, 240, 120, glow * 0.3);
      circle(p.x, p.y, p.size * 3);
      fill(255, 250, 180, glow);
      circle(p.x, p.y, p.size * 0.8);
    }

    // start again when it leaves the screen
    if (p.y > height + 20 || p.y < -20) Object.assign(p, newParticle(false));
    if (p.x < -20) p.x = width + 10;
    if (p.x > width + 20) p.x = -10;
  }
}

function drawTitle() {
  noStroke();
  textSize(18);
  textAlign(LEFT, TOP);
  const w = textWidth(scene.title) + 24;
  fill(0, 140);
  rect(12, 12, w, 34, 6);
  fill(255);
  text(scene.title, 24, 20);
}
