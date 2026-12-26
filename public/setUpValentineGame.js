'use strict';

let socket;
let marvin;
let jocelyn;
let heart;

let walls;
let platforms;

let touchFloor;

const JUMP_FORCE = -20;
const GRAVITY = 1;

function setupGame(socketMessageToListen, socketCallback) {
  createCanvas(730, 670);
  textFont('Federo, Georgia, serif');
  
  marvin = createSprite(700, 100, 16, 23);
  marvin.setCollider("rectangle", 0, 0, 16, 23);
  marvin.scale = 4;
  marvin.addAnimation("standing", "assets/marvin-0.png");
  marvin.addAnimation("moving", "assets/marvin-0.png", "assets/marvin-3.png");

  jocelyn = createSprite(100, 1900, 16, 23);
  jocelyn.setCollider("rectangle", 0, 0, 16, 23);
  jocelyn.scale = 4;
  jocelyn.addAnimation("standing", "assets/jocelyn-0.png");
  jocelyn.addAnimation("moving", "assets/jocelyn-0.png", "assets/jocelyn-3.png");

  walls = new Group();
  platforms = new Group();

  let floor = createSprite(400, 2000, 800, 30);
  floor.setCollider("rectangle", 0, 0, 800, 30);

  let roof = createSprite(400, 0, 800, 30);
  roof.setCollider("rectangle", 0, 0, 800, 30);

  let leftWall = createSprite(0, 1000, 30, 2030);
  leftWall.setCollider("rectangle", 0, 0, 30, 2030);

  let rightWall = createSprite(800, 1000, 30, 2030);
  rightWall.setCollider("rectangle", 0, 0, 30, 2030);

  walls.add(floor);
  walls.add(roof);
  walls.add(leftWall);
  walls.add(rightWall);

  let final = createSprite(200, 300, 300, 30);
  final.setCollider("rectangle", 0, 0, 300, 30);
  platforms.add(final);

  for (let i = 3; i < 10; ++i) {
    let platform = createSprite(i % 2==0 ? 200 : 600, 200 * i, 300, 30);
    platform.setCollider("rectangle", 0, 0, 300, 30);
    platforms.add(platform);
  }

  // The sprites keep their boxes; only what is drawn in them changes.
  for (const wall of [floor, roof, leftWall, rightWall]) wall.draw = drawHedge;
  for (const platform of platforms) platform.draw = drawBough;

  heart = createSprite(0, 0, 35, 35);
  heart.scale = 4;
  heart.addAnimation("beating", "assets/heart-0.png", "assets/heart-7.png");
  heart.changeAnimation("beating");
  heart.depth = 2;
  heart.visible = false;

  socket = io();
  socket.on(socketMessageToListen, socketCallback);
}

function drawGame(yourCharacter, otherCharacter, socketMessageName) {
  drawGarden();

  yourCharacter.collide(walls, isAbove);
  yourCharacter.collide(platforms, isAbove);
  yourCharacter.collide(otherCharacter, isAbove);

  otherCharacter.collide(walls);
  otherCharacter.collide(platforms);
  otherCharacter.collide(yourCharacter);
  
  if (!touchFloor) {
    yourCharacter.velocity.y += GRAVITY;
  }

  if(keyIsDown(LEFT_ARROW)) {
    yourCharacter.changeAnimation("moving");
    yourCharacter.mirrorX(-1);
    yourCharacter.velocity.x = -8;
  } else if(keyIsDown(RIGHT_ARROW)) {
    yourCharacter.changeAnimation("moving");
    yourCharacter.mirrorX(1);
    yourCharacter.velocity.x = 8;
  } else {
    yourCharacter.velocity.x = 0;
  }

  if(keyIsDown(32) && touchFloor) {
    yourCharacter.velocity.y = JUMP_FORCE;
  }

  if (yourCharacter.velocity.x === 0 && yourCharacter.velocity.y === 0) {
    yourCharacter.changeAnimation("standing");
  }

  if (otherCharacter.velocity.x != 0 || otherCharacter.velocity.y != 0) {
    if (otherCharacter.velocity.x > 0)
      otherCharacter.mirrorX(1);
    else if (otherCharacter.velocity.x < 0)
      otherCharacter.mirrorX(-1);
    otherCharacter.changeAnimation("moving");
  } else {
    otherCharacter.changeAnimation("standing");
  }

  camera.position.x = yourCharacter.position.x;
  camera.position.y = yourCharacter.position.y;

  touchFloor = false;

  if (distance(yourCharacter, otherCharacter) < 100) {
    heart.position.x = Math.round((otherCharacter.position.x + yourCharacter.position.x) / 2);
    heart.position.y = Math.round((otherCharacter.position.y + yourCharacter.position.y) / 2),
    heart.visible = true;
  } else {
    heart.visible = false;
  }

  socket.emit(socketMessageName, {
    x: yourCharacter.position.x,
    y: yourCharacter.position.y,
    v_x: yourCharacter.velocity.x,
    v_y: yourCharacter.velocity.y
  });
  drawSprites();
}

// A night garden behind the climb. It is drawn in the camera's space, with the
// far things following the camera so that they seem to stand further away.
function drawGarden() {
  const left = camera.position.x - width / 2, top = camera.position.y - height / 2;
  const climb = constrain(camera.position.y / 2000, 0, 1);
  background(lerpColor(color('#33264f'), color('#6d3f63'), climb));
  noStroke();
  for (let i = 0; i < 70; i++) {
    const x = left + (i * 211 - camera.position.x * .08 + 9000) % width, y = top + (i * 137 - camera.position.y * .12 + 9000) % height;
    fill(255, 233, 200, 90 + (i * 53) % 130);
    ellipse(x, y, 1.5 + i % 3, 1.5 + i % 3);
  }
  // The moon sinks as they climb, out of the way of the words at the top.
  const moon = top + 130 + (1 - climb) * 380;
  fill('#fbe6b8');
  ellipse(left + 560, moon, 120, 120);
  fill(251, 230, 184, 26);
  ellipse(left + 560, moon, 190, 190);
  // Hills at the foot of the garden, in view near the ground.
  for (const [colour, base, rise, drift] of [['#5a3860', 1800, 60, .5], ['#412a50', 1890, 40, .3]]) {
    fill(colour);
    beginShape();
    vertex(left, top + height);
    for (let x = 0; x <= width + 24; x += 24) vertex(left + x, base + rise * Math.sin((left * (1 - drift) + x) / 170) + (camera.position.y - 1700) * drift);
    vertex(left + width + 24, top + height);
    endShape(CLOSE);
  }
  fill('#2f1f40');
  rectMode(CORNER);
  rect(left, 2010, width, height);
  rectMode(CENTER);
  // Written at the top of the climb, over the last bough.
  textAlign(CENTER, CENTER);
  fill('#ffe3dc');
  textSize(38);
  text('Happy Valentine\'s Day', 335, 95);
  fill('#f3a9b4');
  textSize(28);
  text('I love you', 335, 145);
}

// Hedges round the garden: clipped leaves over a dark trunk of green.
function drawHedge() {
  const w = this.width, h = this.height;
  noStroke();
  fill('#1c3a33');
  rect(0, 0, w, h);
  const long = Math.max(w, h), upright = h > w;
  for (let d = 0, i = 0; d < long; d += 15, i++) {
    fill(['#2f5a4a', '#3d6f58', '#28503f'][i % 3]);
    const along = d - long / 2, across = i % 2 ? 9 : -9;
    push();
    translate(upright ? across : along, upright ? along : across);
    rotate(i % 2 ? .7 : -.7);
    ellipse(0, 0, 24, 13);
    pop();
  }
}

// A bough to stand on: bark with a lit upper edge, leaves and roses.
function drawBough() {
  const w = this.width, h = this.height, l = -w / 2, t = -h / 2;
  noStroke();
  fill('#4c2f2c');
  beginShape();
  vertex(l, t);
  vertex(-l, t);
  bezierVertex(-l + 6, t + h * .5, -l - 30, t + h * .8, 40, t + h * .72);
  bezierVertex(0, t + h, l + 60, t + h * 1.05, l, t);
  endShape(CLOSE);
  fill('#c08a5c');
  rect(0, t + 2.5, w, 5, 3);
  for (let i = 0; i < 9; i++) {
    push();
    translate(l + 18 + i * (w - 36) / 8, t + 15 + (i * 7) % 9);
    rotate(i % 2 ? .6 : -.6);
    fill(i % 3 ? '#5f8f6b' : '#477457');
    ellipse(0, 0, 26, 12);
    pop();
  }
  for (const [x, size] of [[l + 34, 24], [l + w * .57, 19], [-l - 26, 26]]) {
    fill('#c4566f'); ellipse(x, t + 16, size, size);
    fill('#e58a9a'); ellipse(x - 1, t + 14, size * .66, size * .6);
    fill('#f8c3c6'); ellipse(x - 2, t + 13, size * .3, size * .26);
  }
}

function isAbove(character, obstacle) {
  if (character.position.y + (character.height / 2) <= obstacle.position.y - (obstacle.height / 2)) {
    touchFloor = true;
    character.velocity.y = 0;
  }
}

function distance(betweenThis, andThis) {
  const x = betweenThis.position.x - andThis.position.x;
  const y = betweenThis.position.y - andThis.position.y;
  return Math.sqrt(x*x + y*y);
}
