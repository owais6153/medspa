"use strict";

const ritual = document.querySelector("[data-ritual]");
const stage = ritual.querySelector(".stage");
const heroArt = ritual.querySelector(".hero-art");
const portrait = ritual.querySelector(".portrait");
const stageGuide = ritual.querySelector(".stage-guide");
const ritualScrubber = ritual.querySelector(".ritual-scrubber");
const stepButtons = [...ritual.querySelectorAll(".step")];
const scrollNote = ritual.querySelector("[data-scroll-note]");
const chapters = [...ritual.querySelectorAll(".ritual-chapter")];
const sequence = ritual.querySelector(".ritual-sequence");
const comparisonChapter = ritual.querySelector(".comparison");
const comparisonPin = comparisonChapter.querySelector(".comparison-pin");
const comparisonTitle = comparisonChapter.querySelector("#comparison-title");
const comparison = comparisonChapter.querySelector("[data-comparison]");
const compareRange = comparison.querySelector("#compare-range");
const header = document.querySelector(".header");
const wallpaper = portrait.querySelector(".portrait-image");
const topEdge = document.createElement("div");
topEdge.className = "portrait-top";
topEdge.setAttribute("aria-hidden", "true");
portrait.prepend(topEdge);
const clayImage = ritual.querySelector(".clay-source");
const sceneCanvas = ritual.querySelector(".portrait-canvas");
const sceneContext = sceneCanvas.getContext("2d");
const finishCanvas = portrait.querySelector(".portrait-after");
const compareFinish = comparison.querySelector(".compare-finish");
const trailCanvas = document.createElement("canvas");
trailCanvas.width = sceneCanvas.width;
trailCanvas.height = sceneCanvas.height;
const trailContext = trailCanvas.getContext("2d");
const clayCanvas = document.createElement("canvas");
clayCanvas.width = sceneCanvas.width;
clayCanvas.height = sceneCanvas.height;

const props = {
  brush: { element: ritual.querySelector(".tool-brush"), width: 300, side: -1 },
  dropper: { element: ritual.querySelector(".tool-dropper"), width: 205, side: 1 },
  cloth: { element: ritual.querySelector(".tool-cloth"), width: 170, side: 1 }
};
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const narrowScreen = matchMedia("(max-width: 760px)");
const naturalWidth = 1672;
const naturalHeight = 941;
const face = { x: 1265, eyeY: 340, width: 350, height: 394 };
const drawingScale = sceneCanvas.width / naturalWidth;
const stops = [0, 0.28, 0.59, 0.92];
const stageBreaks = [0, 0.18, 0.49, 0.71];
const portraitLabels = [
  "Overhead view of a woman resting on a linen treatment bed",
  "A brush follows the forehead and cheeks and leaves rose clay",
  "Golden serum droplets fall from a glass dropper onto the cheek",
  "A cloth lifts away the clay, revealing the same face with a dewy finish"
];

let selectedStage = 0;
let framePending = false;
let lastFrame = "";
let sceneProgress = null;
let lastRenderTime = 0;
let manualCompareAt = null;
let faceLayersReady = false;
let ambientEnabled = false;
let ambientContext = null;
let ambientGain = null;

const clamp = (value) => Math.min(1, Math.max(0, value));
const between = (value, start, end) => clamp((value - start) / (end - start));
const ease = (value) => value * value * (3 - 2 * value);
const mix = (a, b, progress) => a + (b - a) * progress;

function spline(a, b, c, d, t) {
  return .5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
}

function makeTrack(points) {
  const samples = [{ x: points[0][0], y: points[0][1], distance: 0 }];
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[Math.max(0, index - 1)];
    const b = points[index];
    const c = points[index + 1];
    const d = points[Math.min(points.length - 1, index + 2)];
    for (let step = 1; step <= 8; step += 1) {
      const t = step / 8;
      const x = spline(a[0], b[0], c[0], d[0], t);
      const y = spline(a[1], b[1], c[1], d[1], t);
      const last = samples[samples.length - 1];
      samples.push({ x, y, distance: last.distance + Math.hypot(x - last.x, y - last.y) });
    }
  }
  return samples;
}

const leftBrushTrack = makeTrack([
  [1149, 270], [1171, 219], [1210, 196], [1256, 194], [1245, 257], [1234, 315],
  [1182, 378], [1143, 394], [1156, 445], [1185, 495], [1238, 528]
]);
const rightBrushTrack = makeTrack([
  [1379, 270], [1363, 227], [1324, 196], [1277, 195], [1290, 253], [1281, 319],
  [1270, 379], [1302, 408], [1360, 381], [1391, 399], [1376, 452], [1337, 505], [1273, 531]
]);
const dropperTrack = makeTrack([[1415, 350], [1385, 344], [1368, 350], [1362, 352], [1365, 354]]);
const clothTrack = makeTrack([
  [1408, 203], [1337, 198], [1260, 200], [1179, 218], [1132, 271],
  [1196, 299], [1288, 309], [1384, 336], [1400, 385], [1335, 415],
  [1249, 428], [1158, 431], [1166, 489], [1250, 521], [1346, 524], [1390, 497]
]);

function trackPoint(track, progress) {
  const distance = track[track.length - 1].distance * progress;
  let index = 1;
  while (index < track.length - 1 && track[index].distance < distance) index += 1;
  const before = track[index - 1];
  const after = track[index];
  const t = between(distance, before.distance, after.distance);
  return { x: mix(before.x, after.x, t), y: mix(before.y, after.y, t), index };
}

function resetCanvas(context) {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, sceneCanvas.width, sceneCanvas.height);
  context.setTransform(drawingScale, 0, 0, drawingScale, 0, 0);
  context.globalCompositeOperation = "source-over";
}

function prepareFaceLayers() {
  if (faceLayersReady || !(wallpaper.complete && wallpaper.naturalWidth && clayImage.complete && clayImage.naturalWidth)) return;

  const skin = new Path2D("M 1263 170 C 1342 167 1393 209 1408 280 C 1422 318 1425 388 1410 440 C 1390 502 1340 549 1266 553 C 1197 553 1144 522 1120 469 C 1097 420 1099 364 1110 308 C 1117 252 1133 209 1176 185 C 1203 170 1228 168 1263 170 Z");
  const clay = clayCanvas.getContext("2d");
  resetCanvas(clay);
  // The clay image is generated from this exact portrait, in the same coordinate space.
  // Keep the original facial features visible instead of stretching a different face.
  const clayOutline = new Path2D("M 1263 181 C 1325 181 1377 219 1398 278 C 1412 316 1420 373 1407 435 C 1392 507 1342 554 1266 557 C 1197 555 1150 521 1129 469 C 1109 421 1105 364 1117 309 C 1128 255 1149 213 1190 194 C 1214 183 1238 179 1263 181 Z");
  resetCanvas(trailContext);
  trailContext.fillStyle = "white";
  trailContext.filter = "blur(2px)";
  trailContext.fill(clayOutline);
  trailContext.globalCompositeOperation = "destination-out";
  // Feathered openings preserve the portrait's brows, eyelids, nostrils and lips.
  for (const opening of [
    "M 1129 299 C 1155 262 1205 257 1236 279 C 1248 294 1251 328 1240 350 C 1219 377 1170 381 1140 359 C 1128 344 1123 317 1129 299 Z",
    "M 1295 278 C 1326 257 1374 265 1397 296 C 1408 316 1406 346 1393 361 C 1364 383 1317 377 1299 354 C 1288 336 1285 295 1295 278 Z",
    "M 1233 383 C 1245 376 1282 376 1296 386 C 1307 398 1302 412 1288 418 C 1275 424 1248 420 1236 414 C 1226 408 1224 393 1233 383 Z",
    "M 1204 445 C 1223 428 1246 427 1266 432 C 1283 426 1311 435 1331 454 C 1342 465 1331 484 1306 491 C 1275 500 1235 495 1210 479 C 1199 470 1195 456 1204 445 Z"
  ]) trailContext.fill(new Path2D(opening));
  trailContext.filter = "none";
  trailContext.globalCompositeOperation = "source-over";
  clay.filter = "saturate(1.12) contrast(1.025)";
  clay.drawImage(clayImage, 0, 0, naturalWidth, naturalHeight);
  clay.filter = "none";
  clay.globalCompositeOperation = "destination-in";
  clay.drawImage(trailCanvas, 0, 0, naturalWidth, naturalHeight);
  clay.globalCompositeOperation = "source-over";

  const finish = finishCanvas.getContext("2d");
  resetCanvas(finish);
  finish.filter = "brightness(1.10) saturate(.94) contrast(1.015)";
  finish.drawImage(wallpaper, 0, 0, naturalWidth, naturalHeight);
  finish.filter = "none";
  for (const [x, y, radius, opacity] of [[1250, 238, 78, .13], [1180, 391, 70, .20], [1356, 386, 70, .20], [1265, 368, 31, .11]]) {
    const reflection = finish.createRadialGradient(x, y, 1, x, y, radius);
    reflection.addColorStop(0, "rgba(255, 224, 187, " + opacity + ")");
    reflection.addColorStop(1, "rgba(255, 224, 187, 0)");
    finish.fillStyle = reflection;
    finish.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  resetCanvas(trailContext);
  trailContext.fillStyle = "white";
  trailContext.filter = "blur(13px)";
  trailContext.fill(skin);
  trailContext.filter = "none";
  finish.globalCompositeOperation = "destination-in";
  finish.drawImage(trailCanvas, 0, 0, naturalWidth, naturalHeight);
  finish.globalCompositeOperation = "source-over";
  compareFinish.getContext("2d").drawImage(finishCanvas, 0, 0);
  faceLayersReady = true;
  requestRender();
}

function paintTrail(track, progress, diameter, finish = false) {
  if (progress <= 0) return;

  const point = trackPoint(track, progress);
  trailContext.beginPath();
  trailContext.moveTo(track[0].x, track[0].y);
  for (let index = 1; index < point.index; index += 1) {
    trailContext.lineTo(track[index].x, track[index].y);
  }
  trailContext.lineTo(point.x, point.y);
  trailContext.lineWidth = diameter;
  trailContext.lineCap = "round";
  trailContext.lineJoin = "round";
  trailContext.strokeStyle = "#fff";
  trailContext.shadowColor = "#fff";
  trailContext.shadowBlur = 19;
  trailContext.stroke();
  trailContext.shadowBlur = 0;

  if (finish && progress > .84) {
    trailContext.globalAlpha = ease(between(progress, .84, 1));
    trailContext.fillStyle = "#fff";
    trailContext.fillRect(0, 0, naturalWidth, naturalHeight);
    trailContext.globalAlpha = 1;
  }
}

function paintSerum(progress, position) {
  const droplets = [
    { start: .535, end: .581, x: -3, y: 45, size: 5.5 },
    { start: .558, end: .614, x: -9, y: 58, size: 4.7 },
    { start: .589, end: .645, x: -15, y: 66, size: 4.1 }
  ];
  droplets.forEach((drop) => {
    if (progress <= drop.start || progress >= drop.end) return;
    const fall = between(progress, drop.start, drop.end);
    const x = position.x + drop.x * fall;
    const y = position.y + 5 + drop.y * fall * fall;
    const dropLight = sceneContext.createRadialGradient(x - 1.5, y - 3, .4, x, y, drop.size * 1.6);
    dropLight.addColorStop(0, "#fffaf4");
    dropLight.addColorStop(.33, "#ffe3ac");
    dropLight.addColorStop(1, "#b36c30");
    sceneContext.globalAlpha = Math.sin(fall * Math.PI);
    sceneContext.beginPath();
    sceneContext.ellipse(x, y, drop.size * .78, drop.size * (1.05 + fall * .75), -.22, 0, 2 * Math.PI);
    sceneContext.fillStyle = dropLight;
    sceneContext.fill();
    sceneContext.globalAlpha = 1;
  });
}

function paintRelight(progress) {
  const sweep = between(progress, .855, .973);
  if (sweep <= 0 || sweep >= 1) return;

  const x = mix(1128, 1410, sweep);
  const sheen = sceneContext.createLinearGradient(x - 50, 323, x + 50, 366);
  sheen.addColorStop(0, "#fff5e100");
  sheen.addColorStop(.5, "#fff0d980");
  sheen.addColorStop(1, "#fff5e100");
  sceneContext.globalAlpha = .36 * Math.sin(Math.PI * sweep);
  sceneContext.fillStyle = sheen;
  sceneContext.beginPath();
  sceneContext.ellipse(1265, 354, 140, 174, 0, 0, 2 * Math.PI);
  sceneContext.fill();
  sceneContext.globalAlpha = 1;
}

function cameraPlane(view, move) {
  const narrow = narrowScreen.matches;
  const closeLimit = Math.min(view.height * (narrow ? .49 : .62) / face.height, view.width * (narrow ? .76 : .64) / face.width);
  const coverScale = Math.max(view.width / naturalWidth, view.height / naturalHeight);
  const openingScale = narrow
    ? closeLimit / 1.23
    : Math.min(coverScale * 1.04, closeLimit / 1.05);
  const scale = mix(openingScale, Math.min(closeLimit, openingScale * 1.27), move);
  const openingFocus = narrow ? view.width * .52 : Math.min(view.width * .75, view.width - openingScale * 213 - 12);
  const focusX = mix(openingFocus, view.width * .5, move);
  const openingEye = narrow ? (view.height < 675 ? .515 : .54) : .385;
  const treatmentEye = narrow ? (view.height < 675 ? .34 : .38) : .42;
  const focusY = view.height * mix(openingEye, treatmentEye, move);
  const angle = reducedMotion.matches ? 0 : mix(narrow ? -2.2 : -3.5, 0, move);
  const radians = angle * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: focusX - (face.x * cos - face.eyeY * sin) * scale,
    y: focusY - (face.x * sin + face.eyeY * cos) * scale,
    scale, angle, cos, sin, width: view.width
  };
}

function comparisonFrame(view) {
  const bounds = comparison.getBoundingClientRect();
  const pinnedTop = comparisonPin.getBoundingClientRect().top;
  const width = comparison.clientWidth;
  const height = comparison.clientHeight;
  const scale = Math.min(width * .72 / face.width, height * .8 / face.height);
  const left = bounds.left - view.left + comparison.clientLeft;
  const top = bounds.top - pinnedTop + comparison.clientTop;
  return { left, top, width, height, scale,
    x: left + width / 2 - face.x * scale,
    y: top + height * .44 - face.eyeY * scale };
}

function setComparisonPosition(value) {
  compareRange.value = String(Math.round(value));
  comparison.style.setProperty("--compare", compareRange.value + "%");
}

function renderComparison(dock, sweep, comparisonTop) {
  const visible = dock >= 1;
  comparisonChapter.classList.toggle("is-docked", visible);
  const copyOpacity = narrowScreen.matches
    ? 1 - ease(between(comparisonTop, 1, 28))
    : ease(between(dock, .25, .83));
  comparisonChapter.style.setProperty("--comparison-copy", copyOpacity.toFixed(3));
  comparisonChapter.style.setProperty("--comparison-offset", `${((1 - ease(between(dock, .15, 1))) * 35).toFixed(2)}px`);
  compareRange.disabled = !visible;

  if (manualCompareAt !== null && !visible) manualCompareAt = null;
  if (manualCompareAt !== null) return;
  const divider = reducedMotion.matches ? 50 : mix(50, 62, Math.sin(Math.PI * sweep));
  setComparisonPosition(divider);
}

function placePortrait(view, move, dock) {
  const plane = cameraPlane(view, move);
  let clip = "none";

  if (dock > 0 || reducedMotion.matches) {
    const target = comparisonFrame(view);
    comparison.style.setProperty("--compare-photo-x", (target.x - target.left) + "px");
    comparison.style.setProperty("--compare-photo-y", (target.y - target.top) + "px");
    comparison.style.setProperty("--compare-photo-w", (naturalWidth * target.scale) + "px");
    if (dock < 1 && dock > 0) {
      plane.x = mix(plane.x, target.x, dock);
      plane.y = mix(plane.y, target.y, dock);
      plane.scale = mix(plane.scale, target.scale, dock);
      const inset = ease(between(dock, .08, 1));
      const top = target.top * inset;
      const right = (view.width - target.left - target.width) * inset;
      const bottom = (view.height - target.top - target.height) * inset;
      const left = target.left * inset;
      clip = "inset(" + [top, right, bottom, left].map((edge) => edge + "px").join(" ") + ")";
    }
    stage.style.setProperty("--landing-left", (target.left - comparison.clientLeft) + "px");
    stage.style.setProperty("--landing-top", (target.top - comparison.clientTop) + "px");
    stage.style.setProperty("--landing-width", comparison.offsetWidth + "px");
    stage.style.setProperty("--landing-height", comparison.offsetHeight + "px");
  }

  portrait.style.setProperty("--portrait-x", plane.x + "px");
  portrait.style.setProperty("--portrait-y", plane.y + "px");
  portrait.style.setProperty("--portrait-scale", plane.scale);
  portrait.style.setProperty("--portrait-angle", plane.angle + "deg");
  stage.style.setProperty("--portrait-clip", clip);
  portrait.style.setProperty("--portrait-opacity", dock >= 1 ? "0" : "1");
  stage.style.setProperty("--landing-opacity", dock < 1 ? ease(between(dock, .24, .92)) : 0);

  return plane;
}

function placeProp(prop, point, amount, plane, angle, mirrored = false) {
  const style = prop.element.style;
  if (amount <= 0) {
    style.setProperty("--prop-opacity", "0");
    return;
  }

  const side = mirrored ? -prop.side : prop.side;
  const offscreen = side < 0 ? -plane.width * .18 : plane.width * 1.18;
  const contactX = plane.x + (point.x * plane.cos - point.y * plane.sin) * plane.scale;
  const contactY = plane.y + (point.x * plane.sin + point.y * plane.cos) * plane.scale;
  const x = mix(offscreen, contactX, amount);
  const y = contactY + (1 - amount) * 98 * side * plane.scale;
  style.setProperty("--prop-x", x.toFixed(2) + "px");
  style.setProperty("--prop-y", y.toFixed(2) + "px");
  style.setProperty("--prop-width", (prop.width * plane.scale).toFixed(2) + "px");
  style.setProperty("--prop-angle", angle.toFixed(2) + "deg");
  style.setProperty("--prop-mirror", mirrored ? "-1" : "1");
  style.setProperty("--prop-opacity", clamp(amount * 3).toFixed(3));
}

function presence(progress, enterStart, enterEnd, exitStart, exitEnd) {
  return ease(between(progress, enterStart, enterEnd)) * (1 - ease(between(progress, exitStart, exitEnd)));
}

function renderScene(progress, view, dock) {
  const move = ease(between(progress, 0, .215));
  const leftPass = ease(between(progress, .225, .343));
  const rightPass = ease(between(progress, .377, .49));
  const remove = ease(between(progress, .723, .882));
  const glow = ease(between(progress, .78, .96));

  stage.style.setProperty("--scene-light", (1 - dock).toFixed(3));
  stage.style.setProperty("--scene-vignette", move.toFixed(3));
  stage.style.setProperty("--opening-feather", (10 * (1 - move)).toFixed(2) + "%");
  stage.style.setProperty("--gallery-opacity", ease(between(dock, .08, .82)).toFixed(3));
  portrait.style.setProperty("--glow", glow.toFixed(3));

  const plane = placePortrait(view, move, dock);
  const paintFromRight = progress >= .36;
  const brushPoint = trackPoint(paintFromRight ? rightBrushTrack : leftBrushTrack, paintFromRight ? rightPass : leftPass);
  const dropperPoint = trackPoint(dropperTrack, ease(between(progress, .50, .66)));
  const clothPoint = trackPoint(clothTrack, remove);
  const brushPresence = paintFromRight ? presence(progress, .36, .377, .49, .522) : presence(progress, .193, .225, .343, .36);
  const brushAngle = paintFromRight ? 6 - 17 * Math.sin(rightPass * Math.PI) : -7 + 17 * Math.sin(leftPass * Math.PI);
  placeProp(props.brush, brushPoint, brushPresence, plane, brushAngle, paintFromRight);
  placeProp(props.dropper, dropperPoint, presence(progress, .49, .53, .665, .708), plane, -3 + 5 * Math.sin(progress * 17));
  placeProp(props.cloth, clothPoint, presence(progress, .69, .728, .885, .933), plane, 5 * Math.sin(remove * 5 * Math.PI));

  resetCanvas(sceneContext);
  if (faceLayersReady && leftPass > 0 && remove < 1) {
    sceneContext.drawImage(clayCanvas, 0, 0, naturalWidth, naturalHeight);
    if (rightPass < 1) {
      resetCanvas(trailContext);
      paintTrail(leftBrushTrack, leftPass, 122);
      paintTrail(rightBrushTrack, rightPass, 122, true);
      sceneContext.globalCompositeOperation = "destination-in";
      sceneContext.drawImage(trailCanvas, 0, 0, naturalWidth, naturalHeight);
    }
    if (remove > 0) {
      resetCanvas(trailContext);
      paintTrail(clothTrack, remove, 142, true);
      sceneContext.globalCompositeOperation = "destination-out";
      sceneContext.drawImage(trailCanvas, 0, 0, naturalWidth, naturalHeight);
    }
    sceneContext.globalCompositeOperation = "source-over";
  }
  if (faceLayersReady && brushPresence > .8 && (leftPass > .04 || rightPass > .04)) {
    const shine = sceneContext.createRadialGradient(brushPoint.x,brushPoint.y,1,brushPoint.x,brushPoint.y,42);
    shine.addColorStop(0,"rgba(255,225,210,.19)"); shine.addColorStop(1,"rgba(255,225,210,0)");
    sceneContext.fillStyle=shine; sceneContext.fillRect(brushPoint.x-42,brushPoint.y-42,84,84);
  }
  paintSerum(progress, dropperPoint);
  // Beads that have landed stay on the cheek until the cloth removes them.
  for (const [at,x,y,r] of [[.581,1367,399,5],[.614,1358,413,4.5],[.645,1350,425,4]]) {
    const opacity=ease(between(progress,at,at+.026))*(1-ease(between(progress,.72,.84)));
    if(opacity>0){ const bead=sceneContext.createRadialGradient(x-1.5,y-1.5,.5,x,y,r);bead.addColorStop(0,"rgba(255,248,225,.95)");bead.addColorStop(.4,"rgba(255,214,142,.6)");bead.addColorStop(1,"rgba(112,69,26,0)");sceneContext.globalAlpha=opacity;sceneContext.fillStyle=bead;sceneContext.beginPath();sceneContext.ellipse(x,y,r*.75,r*1.3,-.15,0,Math.PI*2);sceneContext.fill();sceneContext.globalAlpha=1; }
  }
  paintRelight(progress);
}

function showStage(index) {
  if (index === selectedStage) return;
  const previous = chapters[selectedStage];
  const moveFocus = previous.contains(document.activeElement);
  chapters[index].toggleAttribute("data-active", true);
  chapters[index].inert = false;
  if (moveFocus) {
    const nextControl = index === 0 ? chapters[0].querySelector("button") : stepButtons[index];
    nextControl.focus({ preventScroll: true });
  }
  previous.removeAttribute("data-active");
  previous.inert = true;
  selectedStage = index;
  document.querySelector("[data-stage-number]").textContent = String(index + 1).padStart(2, "0");
  portrait.setAttribute("aria-label", portraitLabels[index]);
  stepButtons.forEach((button, number) => {
    if (number === index) button.setAttribute("aria-current", "step");
    else button.removeAttribute("aria-current");
  });
}

function scrollRange() {
  return Math.max(1, sequence.offsetHeight - stage.offsetHeight);
}

function renderRitual(now = performance.now()) {
  framePending = false;
  const view = heroArt.getBoundingClientRect();
  const comparisonTop = comparisonChapter.getBoundingClientRect().top;
  const motion = !reducedMotion.matches;
  const progress = clamp(-ritual.getBoundingClientRect().top / scrollRange());
  const dock = motion ? 1 - ease(between(comparisonTop, 1, view.height * .94)) : Number(comparisonTop < view.height);
  const sweep = between(-comparisonTop, 0, Math.max(1, comparisonChapter.offsetHeight - comparisonPin.offsetHeight));
  const index = stageBreaks.findLastIndex((start) => progress >= start);
  const elapsed = Math.min(34, Math.max(0, now - lastRenderTime));
  lastRenderTime = now;
  if (!motion || dock > 0 || sceneProgress === null) {
    sceneProgress = progress;
  } else {
    sceneProgress = mix(sceneProgress, progress, 1 - Math.exp(-elapsed / 42));
  }
  if (Math.abs(sceneProgress - progress) < .001) sceneProgress = progress;
  if (sceneProgress !== progress) requestRender();

  const frame = [Math.round(sceneProgress * 10000), Math.round(progress * 10000), Math.round(dock * 10000), Math.round(sweep * 10000), view.width, view.height, faceLayersReady, motion, window.scrollY].join("/");
  if (frame === lastFrame) return;
  lastFrame = frame;
  stageGuide.hidden = progress < .115 || dock > .32;
  header.classList.toggle("is-scrolled", window.scrollY > 55);
  header.classList.toggle("is-ritual", progress > .105 && dock < .96);
  const sound = document.querySelector(".sound-toggle");
  sound.hidden = dock > .38;
  if (dock > .6 && ambientEnabled) setAmbient(false);
  ritual.style.setProperty("--opening-copy", motion ? 1 - ease(between(sceneProgress, .03, .15)) : 1);
  ritual.style.setProperty("--reveal-copy", motion ? 1 - ease(between(dock, .04, .42)) : 1);
  const seek = between(progress, .19, .981);
  ritualScrubber.value = String(Math.round(seek * 1000));
  ritualScrubber.style.setProperty("--seek", (seek * 100).toFixed(2) + "%");
  renderScene(motion ? sceneProgress : (index === 1 ? .489 : stops[index]), view, dock);
  renderComparison(dock, sweep, comparisonTop);
  // Copy travels through the viewport with the scroll position; it never crossfades.
  const transitions = [[.055, .19],[.40,.55],[.64,.78]];
  let chapterPosition = 0;
  for (const [start,end] of transitions) chapterPosition += ease(between(progress,start,end));
  chapters.forEach((chapter, i) => {
    const offset = (i - chapterPosition) * view.height * 1.1 - ease(between(dock,.05,.55)) * view.height;
    chapter.style.setProperty("--chapter-y", `${offset.toFixed(2)}px`);
    const drift = Math.max(-1, Math.min(1, i - chapterPosition));
    chapter.style.setProperty("--chapter-x", `${(drift * (i % 2 ? 42 : -42)).toFixed(1)}px`);
  });
  showStage(index);
}

function requestRender() {
  if (framePending) return;
  framePending = true;
  requestAnimationFrame(renderRitual);
}

function goToStage(index) {
  const top = index === 0 ? 0 : window.scrollY + ritual.getBoundingClientRect().top + stops[index] * scrollRange();
  window.scrollTo({ top, behavior: reducedMotion.matches ? "auto" : "smooth" });
}

compareRange.addEventListener("input", () => {
  manualCompareAt = window.scrollY;
  setComparisonPosition(Number(compareRange.value));
});
ritualScrubber.addEventListener("input", () => {
  const progress = mix(.19, .981, Number(ritualScrubber.value) / 1000);
  const top = window.scrollY + ritual.getBoundingClientRect().top + progress * scrollRange();
  window.scrollTo({ top, behavior: "instant" });
});

ritual.classList.add("is-enhanced");
wallpaper.addEventListener("load", prepareFaceLayers);
clayImage.addEventListener("load", prepareFaceLayers);
prepareFaceLayers();
ritual.querySelectorAll("a[href='#comparison']").forEach((link) => {
  link.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const top = window.scrollY + comparisonChapter.getBoundingClientRect().top;
    comparisonTitle.focus({ preventScroll: true });
    window.scrollTo({ top, behavior: reducedMotion.matches ? "auto" : "smooth" });
  });
});
document.querySelectorAll("[data-stage]").forEach((button) => {
  button.addEventListener("click", () => goToStage(Number(button.dataset.stage)));
});
document.querySelectorAll("[data-ritual-link]").forEach((link) => {
  link.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    goToStage(0);
  });
});
window.addEventListener("scroll", requestRender, { passive: true });
window.addEventListener("resize", requestRender);
window.addEventListener("pageshow", requestRender);

function updateMotionPreference() {
  scrollNote.textContent = reducedMotion.matches ? "Scroll through the stages" : "Scroll to experience";
  renderRitual();
}

reducedMotion.addEventListener("change", updateMotionPreference);
updateMotionPreference();

const menuButton = document.querySelector(".menu-toggle");
const siteNav = document.querySelector(".nav");

function setMenu(open) {
  menuButton.setAttribute("aria-expanded", String(open));
  siteNav.classList.toggle("is-open", open);
}

menuButton.addEventListener("click", () => setMenu(menuButton.getAttribute("aria-expanded") === "false"));
siteNav.addEventListener("click", (event) => {
  if (event.target.closest("a, button")) {
    if (menuButton.getAttribute("aria-expanded") === "true") menuButton.focus({ preventScroll: true });
    setMenu(false);
  }
});
header.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
    setMenu(false);
    menuButton.focus();
  }
});

const treatments = {
  facial: {
    name: "Signature Facial", duration: "60 min", price: "$125", benefits: "A quiet, guided facial centered on cleansing, a soft mask and a hydrated-looking finish.",
    description: "Start with a gentle cleanse, then take a pause with a cool, creamy facial mask. The ritual closes with a hydrating finish."
  },
  infusion: {
    name: "Hydration Infusion", duration: "45 min", price: "$95", benefits: "Explore a serum-led experience designed around comfort and a fresh, dewy appearance.",
    description: "A facial centered on a hydrating serum and a gentle, hands-on application. Your visit starts with a conversation about how your skin feels."
  },
  consultation: {
    name: "Skin Consultation", duration: "30 min", price: "$40", benefits: "Understand the menu, discuss preferences and questions, and decide on a comfortable starting point.",
    description: "Talk through your skin goals, sensitivities, and daily routine. Together, you can decide what kind of care fits your preferences."
  }
};

const treatmentDialog = document.querySelector("#treatment-dialog");
const treatmentTitle = document.querySelector("#treatment-title");
const treatmentDescription = document.querySelector("#treatment-description");
const bookingDialog = document.querySelector("#booking-dialog");
const bookingForm = document.querySelector("#booking-form");
const bookingResult = document.querySelector("#booking-result");
const bookingSummary = document.querySelector("#booking-summary");
const serviceChoice = document.querySelector("#service");
const timeChoice = document.querySelector("#time");
let selectedTreatment = "consultation";
let treatmentReturnFocus = null;
let bookingReturnFocus = null;

function openTreatment(key) {
  treatmentReturnFocus = document.activeElement;
  selectedTreatment = key;
  const treatment = treatments[key];
  treatmentTitle.textContent = treatment.name;
  treatmentDescription.textContent = treatment.description;
  document.querySelector("#treatment-duration").textContent = treatment.duration;
  document.querySelector("#treatment-price").textContent = treatment.price;
  document.querySelector("#treatment-benefits").textContent = treatment.benefits;
  treatmentDialog.showModal();
}
document.querySelectorAll("[data-treatment]").forEach((button) => {
  button.addEventListener("click", () => openTreatment(button.dataset.treatment));
});

function openBooking(treatment = "consultation", returnFocus = document.activeElement) {
  bookingReturnFocus = returnFocus;
  bookingForm.reset();
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0,10);
  document.querySelector("#visit-date").min = localDate;
  serviceChoice.value = treatment;
  bookingForm.hidden = false;
  bookingResult.hidden = true;
  bookingDialog.showModal();
}

document.querySelectorAll("[data-book]").forEach((button) => {
  button.addEventListener("click", () => openBooking("consultation", button.classList.contains("nav-book") ? menuButton : button));
});
document.querySelector("#treatment-book").addEventListener("click", () => {
  treatmentDialog.close();
  openBooking(selectedTreatment, treatmentReturnFocus || document.querySelector(`[data-treatment="${selectedTreatment}"]`));
});
bookingDialog.addEventListener("close", () => {
  bookingReturnFocus?.focus({ preventScroll: true });
});
bookingForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const date = document.querySelector("#visit-date").value;
  const dateText = date ? new Date(date + "T12:00:00").toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric",year:"numeric"}) : "Flexible date";
  bookingSummary.textContent = `${treatments[serviceChoice.value].name}\n${dateText} · ${timeChoice.value}`;
  bookingForm.hidden = true;
  bookingResult.hidden = false;
  bookingSummary.focus();
});

// Original, non-musical ambient sound; never starts without a visitor's action.
const soundButton = document.querySelector('.sound-toggle');
function setAmbient(enabled) {
  ambientEnabled = enabled;
  if (ambientGain && ambientContext) {
    ambientGain.gain.cancelScheduledValues(ambientContext.currentTime);
    ambientGain.gain.setTargetAtTime(enabled ? .055 : 0, ambientContext.currentTime, .16);
  }
  soundButton.setAttribute('aria-pressed', String(enabled));
  soundButton.setAttribute('aria-label', enabled ? 'Mute ambient sound' : 'Enable ambient sound');
  soundButton.querySelector('[data-sound-label]').textContent = enabled ? 'Sound on' : 'Sound off';
}
soundButton.addEventListener('click', async () => {
  if (ambientEnabled) { setAmbient(false); return; }
  try {
    if (!ambientContext) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      ambientContext = new Audio();
      const size = ambientContext.sampleRate * 4;
      const buffer = ambientContext.createBuffer(1,size,ambientContext.sampleRate);
      const noiseData = buffer.getChannelData(0);
      let last = 0;
      for (let i=0;i<size;i++) { last=(last+ Math.random()*.038-.019)/1.018; noiseData[i]=last*3; }
      const noise = ambientContext.createBufferSource(); noise.buffer=buffer; noise.loop=true;
      const filter=ambientContext.createBiquadFilter();filter.type='lowpass';filter.frequency.value=640;
      ambientGain=ambientContext.createGain();ambientGain.gain.value=0;
      const modulation=ambientContext.createOscillator();modulation.frequency.value=.075;
      const modulationGain=ambientContext.createGain();modulationGain.gain.value=220;
      modulation.connect(modulationGain).connect(filter.frequency);modulation.start();
      noise.connect(filter).connect(ambientGain).connect(ambientContext.destination);noise.start();
    }
    await ambientContext.resume(); setAmbient(true);
  } catch { setAmbient(false); soundButton.querySelector('[data-sound-label]').textContent='Sound unavailable'; }
});
document.addEventListener('visibilitychange',()=>{ if(document.hidden && ambientEnabled) setAmbient(false); });

// Two-step treatment explorer. Recommendations are menu navigation, never diagnosis.
const finder = document.querySelector('[data-finder]');
const finderPages = [...finder.querySelectorAll('[data-finder-page]')];
const nextFinder = finder.querySelector('[data-finder-next]');
const resultFinder = finder.querySelector('[data-finder-result]');
let finderService = 'consultation';
function showFinderPage(index) {
  finderPages.forEach((page,i)=>page.hidden=i!==index);
  finder.querySelector('[data-finder-step]').textContent=index===2?'COMPLETE':`0${index+1} / 02`;
  finder.style.setProperty('--finder-progress',index===0?'50%':'100%');
  const target=finderPages[index].querySelector('legend, h3');
  if(target){ target.setAttribute('tabindex','-1');target.focus({preventScroll:true}); }
}
finder.addEventListener('change',()=>{
  nextFinder.disabled=!finder.querySelector('[name="skin-goal"]:checked');
  resultFinder.disabled=!finder.querySelector('[name="skin-pace"]:checked');
});
nextFinder.addEventListener('click',()=>showFinderPage(1));
finder.querySelector('[data-finder-back]').addEventListener('click',()=>showFinderPage(0));
resultFinder.addEventListener('click',()=>{
  const goal=finder.querySelector('[name="skin-goal"]:checked')?.value;
  const pace=finder.querySelector('[name="skin-pace"]:checked')?.value;
  if (!goal||!pace) return;
  finderService=pace==='conversation'||goal==='unsure'?'consultation':goal==='hydration'?'infusion':'facial';
  const treatment=treatments[finderService];
  finder.querySelector('[data-finder-name]').textContent=treatment.name;
  finder.querySelector('[data-finder-description]').textContent=treatment.benefits;
  showFinderPage(2);
});
finder.querySelector('[data-finder-reset]').addEventListener('click',()=>{
  finder.querySelectorAll('input[type=radio]').forEach(i=>i.checked=false);
  nextFinder.disabled=true;resultFinder.disabled=true;showFinderPage(0);
});
finder.querySelector('[data-finder-book]').addEventListener('click',()=>openTreatment(finderService));

const ingredients = {
  clay:{num:'01',tag:'THE FIRST TOUCH',title:'Soft as a whisper.',description:'A creamy clay-inspired mask is gently brushed across the skin, making room for a quiet moment before the next step.',caption:'Texture · Silky and creamy',tool:'tool-brush.webp',image:'treatment-consultation.webp',alt:'Rose clay mask and serum on a stone ledge'},
  serum:{num:'02',tag:'A MOMENT OF HYDRATION',title:'A drop of stillness.',description:'A light serum descends from the glass dropper, one golden bead at a time. The quiet, deliberate movement is part of the experience.',caption:'Texture · Weightless and fluid',tool:'tool-dropper.webp',image:'treatment-infusion.webp',alt:'A delicate serum droplet on a cheek'},
  finish:{num:'03',tag:'THE SOFT FINISH',title:'A gentle return.',description:'A soft cloth lifts the mask and a final layer of care completes the experience, leaving time to enjoy the moment before you leave.',caption:'Texture · Soft and comforting',tool:'tool-cloth.webp',image:'editorial-cloth.webp',alt:'A gloved hand holding a soft cloth'}
};
const ingredientImage=document.querySelector('[data-ingredient-image]');
document.querySelectorAll('[data-ingredient]').forEach(button=>button.addEventListener('click',()=>{
  const item=ingredients[button.dataset.ingredient];
  document.querySelectorAll('[data-ingredient]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
  document.querySelector('[data-ingredient-number]').textContent=item.num;
  document.querySelector('[data-ingredient-tag]').textContent=item.tag;
  document.querySelector('[data-ingredient-title]').textContent=item.title;
  document.querySelector('[data-ingredient-description]').textContent=item.description;
  document.querySelector('[data-ingredient-caption]').textContent=item.caption;
  ingredientImage.classList.remove('is-changing');
  ingredientImage.src='./assets/'+item.image; ingredientImage.alt=item.alt;
  const productStage=document.querySelector('[data-product-stage]');
  productStage.dataset.productStage=button.dataset.ingredient;
  const tool=productStage.querySelector('[data-ingredient-tool]');
  tool.classList.remove('is-changing'); tool.src='./assets/'+item.tool;
  requestAnimationFrame(()=>requestAnimationFrame(()=>tool.classList.add('is-changing')));
  requestAnimationFrame(()=>requestAnimationFrame(()=>ingredientImage.classList.add('is-changing')));
}));

document.querySelector('[data-booking-edit]').addEventListener('click',()=>{bookingResult.hidden=true;bookingForm.hidden=false;serviceChoice.focus();});

// Subtle editorial reveals, camera depth, and pointer feedback — standard focus and touch remain intact.
if ('IntersectionObserver' in window) {
  document.body.classList.add('motion-ready');
  const reveal = new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in-view');reveal.unobserve(e.target);}}),{threshold:.14});
  document.querySelectorAll('.editorial-gallery .treatment-image,.ingredient-visual,.section-intro>div,.trust-copy').forEach(el=>reveal.observe(el));
}
const studioSection=document.querySelector('.studio');
let studioFrame=false;
function renderStudio(){studioFrame=false;if(reducedMotion.matches){studioSection.style.setProperty('--studio-shift','0px');return;}const rect=studioSection.getBoundingClientRect();if(rect.bottom<0||rect.top>innerHeight)return;const progress=clamp((innerHeight-rect.top)/(innerHeight+rect.height));studioSection.style.setProperty('--studio-shift',`${mix(-rect.height*.035,rect.height*.035,progress).toFixed(1)}px`);}
window.addEventListener('scroll',()=>{if(!studioFrame){studioFrame=true;requestAnimationFrame(renderStudio);}}, {passive:true});
window.addEventListener('resize',renderStudio);renderStudio();
if(matchMedia('(hover:hover) and (pointer:fine)').matches){
  const ring=document.querySelector('.cursor-ring');
  document.addEventListener('pointermove',e=>{if(reducedMotion.matches)return;ring.style.left=e.clientX+'px';ring.style.top=e.clientY+'px';ring.classList.toggle('is-visible',!!e.target.closest('.button,.treatment-image,.ingredient-tab,.step'));},{passive:true});
  document.addEventListener('pointerleave',()=>ring.classList.remove('is-visible'));
  document.querySelectorAll('.button').forEach(button=>{
    button.addEventListener('pointermove',e=>{if(reducedMotion.matches||button.disabled)return;const r=button.getBoundingClientRect();button.style.setProperty('--mag-x',`${(e.clientX-r.left-r.width/2)*.10}px`);button.style.setProperty('--mag-y',`${(e.clientY-r.top-r.height/2)*.17}px`);});
    button.addEventListener('pointerleave',()=>{button.style.removeProperty('--mag-x');button.style.removeProperty('--mag-y');});
  });
}

// Editorial treatment film: scrolling selects the nearest treatment, with chapter navigation as an alternative.
const film = document.querySelector('[data-treatment-film]');
const filmChapters = [...film.querySelectorAll('[data-film-chapter]')];
const filmImages = [...film.querySelectorAll('[data-film-image]')];
const filmNav = [...film.querySelectorAll('[data-film-nav]')];
let filmCurrent = 0;
function setFilmChapter(index) {
  if (index===filmCurrent) return;
  filmCurrent=index;
  filmImages.forEach((img,i)=>img.classList.toggle('is-current',i===index));
  filmChapters.forEach((chapter,i)=>chapter.classList.toggle('is-current',i===index));
  filmNav.forEach((button,i)=>{button.classList.toggle('is-current',i===index);if(i===index)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');});
  film.querySelector('[data-film-number]').textContent=String(index+1).padStart(2,'0');
  film.style.setProperty('--film-progress',`${(index+1)/filmChapters.length*100}%`);
}
filmNav.forEach(button=>button.addEventListener('click',()=>{
  const index=Number(button.dataset.filmNav);setFilmChapter(index);
  filmChapters[index].scrollIntoView({block:'center',behavior:reducedMotion.matches?'auto':'smooth'});
}));
let editorialFrame=false;
const interlude=document.querySelector('.cinema-interlude');
const trustPortrait=document.querySelector('.trust-portrait');
const visitTimeline=document.querySelector('[data-visit-timeline]');
const finale=document.querySelector('.cinema-finale');
function visibleProgress(element){const r=element.getBoundingClientRect();return clamp((innerHeight-r.top)/(innerHeight+r.height));}
function renderEditorial(){
  editorialFrame=false;
  const rect=film.getBoundingClientRect();
  if(rect.bottom>0&&rect.top<innerHeight){
    const center=innerHeight*.53;
    const metrics=filmChapters.map(chapter=>{const r=chapter.getBoundingClientRect();return r.top+r.height/2-center;});
    const index=metrics.reduce((best,value,i)=>Math.abs(value)<Math.abs(metrics[best])?i:best,0);
    setFilmChapter(index);
    if(!reducedMotion.matches){
      film.style.setProperty('--film-shift',`${Math.max(-22,Math.min(22,-metrics[index]*.025))}px`);
      filmChapters.forEach((chapter,i)=>chapter.style.setProperty('--chapter-drift',`${Math.max(-15,Math.min(15,metrics[i]*.025))}px`));
    }
  }
  const motion=!reducedMotion.matches;
  interlude.style.setProperty('--interlude-scale',motion?mix(.92,1.05,visibleProgress(interlude)):'1');
  trustPortrait.style.setProperty('--trust-shift',motion?`${mix(15,-12,visibleProgress(trustPortrait))}px`:'0px');
  visitTimeline.style.setProperty('--visit-progress',motion?`${ease(between(visibleProgress(visitTimeline),.13,.75))*100}%`:'100%');
  finale.style.setProperty('--finale-shift',motion?`${mix(-24,24,visibleProgress(finale))}px`:'0px');
}
function requestEditorial(){if(!editorialFrame){editorialFrame=true;requestAnimationFrame(renderEditorial);}}
window.addEventListener('scroll',requestEditorial,{passive:true});window.addEventListener('resize',requestEditorial);reducedMotion.addEventListener('change',requestEditorial);requestEditorial();
