import { Journey, formatScale, stageAt, STAGES, smoothstep, lerp } from './journey.js';
import { MapStage, geocode } from './map-stage.js';
import { Cosmos } from './cosmos.js';
import { Narration, buildScript } from './narration.js';
import { Ambience } from './audio.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// capability check

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (_) { return false; }
}

if (!hasWebGL()) {
  $('webgl-error').classList.remove('hidden');
  throw new Error('WebGL unavailable');
}

// ---------------------------------------------------------------------------
// construction

const journey = new Journey();
const mapStage = new MapStage($('map'));
const cosmos = new Cosmos($('cosmos'));
const narration = new Narration($('narration'));
const ambience = new Ambience();

const ui = {
  intro: $('intro'), form: $('intro-form'),
  address: $('address-input'), worry: $('worry-input'),
  status: $('geocode-status'), begin: $('begin-btn'),
  hud: $('hud'), scaleReadout: $('scale-readout'),
  scaleValue: $('scale-value'), scaleLabel: $('scale-label'),
  track: $('journey-track'), placeChip: $('place-chip'),
  buttons: $('hud-buttons'), hint: $('scroll-hint'),
  ending: $('ending'), endingLine1: $('ending-line1'), endingLine2: $('ending-line2'),
  returnBtn: $('return-btn'), restartBtn: $('restart-btn'),
  audioBtn: $('audio-toggle'), audioIcon: $('audio-icon'),
  cosmosCanvas: $('cosmos'), narrationBox: $('narration'),
};

// journey track dots
const trackStops = STAGES.map((s) => {
  const dot = document.createElement('div');
  dot.className = 'track-stop';
  const name = document.createElement('span');
  name.className = 'stop-name';
  name.textContent = s.name;
  dot.appendChild(name);
  ui.track.appendChild(dot);
  return dot;
});

const ICON_ON = 'M3 9v6h4l5 4V5L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z';
const ICON_OFF = 'M3 9v6h4l5 4V5L7 9H3zm13.7 3 2.6-2.6-1.4-1.4-2.6 2.6-2.6-2.6-1.4 1.4 2.6 2.6-2.6 2.6 1.4 1.4 2.6-2.6 2.6 2.6 1.4-1.4-2.6-2.6z';
ui.audioIcon.setAttribute('d', ICON_ON);

// ---------------------------------------------------------------------------
// landing flow

let began = false;

ui.form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (began) return;
  const query = ui.address.value.trim();
  if (!query) return;

  ui.begin.disabled = true;
  ui.begin.classList.add('busy');
  ui.status.className = '';
  ui.status.textContent = 'finding it…';

  let place = null;
  try {
    place = await geocode(query);
  } catch (err) {
    console.warn(err);
  }
  if (!place) {
    ui.begin.disabled = false;
    ui.begin.classList.remove('busy');
    ui.status.className = 'error';
    ui.status.textContent = 'couldn’t find that place — try adding a city or country, or use a landmark.';
    return;
  }

  began = true;
  ui.status.className = 'ok';
  ui.status.textContent = `found it — ${place.short || place.name}`;
  ambience.start(); // inside the click gesture, so audio is allowed

  narration.setScript(buildScript({
    street: place.street,
    short: place.short,
    worry: ui.worry.value.trim() || null,
  }));
  ui.placeChip.textContent = place.short || '';
  ui.placeChip.title = place.name || '';

  // let tiles stream in behind the landing screen, then raise the curtain
  await mapStage.setLocation(place.lng, place.lat);
  ui.intro.classList.add('fading');
  setTimeout(() => ui.intro.classList.add('hidden'), 2400);

  ui.hud.classList.remove('hidden');
  ui.scaleReadout.classList.add('visible');
  ui.track.classList.add('visible');
  ui.placeChip.classList.add('visible');
  ui.buttons.classList.add('visible');
  ui.hint.classList.remove('hidden');

  journey.enabled = true;
});

journey.onInput(() => {
  if (journey.target > 0.012 && !ui.hint.classList.contains('hidden')) {
    ui.hint.classList.add('hidden');
  }
  if (endingVisible && journey.target < 0.985) hideEnding();
});

// ---------------------------------------------------------------------------
// ending

let endingVisible = false;
let summitSince = null;

function showEnding(worry) {
  endingVisible = true;
  ui.endingLine1.textContent =
    'From out here your problem is invisible — and it is still yours, still real, still waiting patiently for you.';
  ui.endingLine2.textContent = worry
    ? 'It was never small. It is simply held by something impossibly large.'
    : 'Nothing this large can make you unimportant. You are how the universe notices itself.';
  ui.ending.classList.remove('hidden');
  requestAnimationFrame(() => ui.ending.classList.add('visible'));
  ui.narrationBox.style.transition = 'opacity 1.8s ease';
  ui.narrationBox.style.opacity = '0';
}

function hideEnding() {
  endingVisible = false;
  summitSince = null;
  ui.ending.classList.remove('visible');
  setTimeout(() => { if (!endingVisible) ui.ending.classList.add('hidden'); }, 2500);
  ui.narrationBox.style.opacity = '1';
}

ui.returnBtn.addEventListener('click', () => {
  hideEnding();
  journey.beginAutoReturn();
});

ui.restartBtn.addEventListener('click', () => window.location.reload());

ui.audioBtn.addEventListener('click', () => {
  if (!ambience.started) ambience.start();
  const on = ambience.toggle();
  ui.audioIcon.setAttribute('d', on ? ICON_ON : ICON_OFF);
});

// ---------------------------------------------------------------------------
// the loop

let lastT = performance.now();
let lastScaleText = '';
let lastStage = null;
let lastCosmosOpacity = -1;

function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  const t = now / 1000;

  journey.update(dt);
  const e = journey.exponent;

  // layers
  if (journey.enabled) mapStage.update(e);

  const cosmosOpacity = smoothstep(6.25, 6.85, e);
  if (cosmosOpacity !== lastCosmosOpacity) {
    ui.cosmosCanvas.style.opacity = cosmosOpacity.toFixed(3);
    lastCosmosOpacity = cosmosOpacity;
  }
  if (e > 5.9) cosmos.update(e, t);

  narration.update(e);
  ambience.update(e);

  // HUD
  const scaleText = formatScale(journey.viewHeight);
  if (scaleText !== lastScaleText) {
    ui.scaleValue.textContent = scaleText;
    lastScaleText = scaleText;
  }
  const stage = stageAt(e);
  if (stage !== lastStage) {
    ui.scaleLabel.textContent = stage.name;
    const idx = STAGES.indexOf(stage);
    trackStops.forEach((d, i) => d.classList.toggle('active', i === idx));
    lastStage = stage;
  }

  // place chip quietly bows out once Earth is a marble
  ui.placeChip.style.opacity = ui.placeChip.classList.contains('visible')
    ? String(1 - smoothstep(7.2, 8.2, e)) : '0';

  // the summit: linger a few seconds, then offer the way home
  if (journey.enabled && journey.progress > 0.995 && journey.target > 0.99) {
    if (summitSince == null) summitSince = now;
    if (!endingVisible && now - summitSince > 5200) {
      showEnding(ui.worry.value.trim() || null);
    }
  } else if (!endingVisible) {
    summitSince = null;
  } else if (journey.progress < 0.9) {
    hideEnding(); // left the summit by some path that skipped onInput
  }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.addEventListener('resize', () => {
  cosmos.resize();
  mapStage.resize();
});

// gentle hint in the tab title
document.title = 'Cosmic Insignificance Therapy';

// dev / testing handle
window.__cit = { journey, cosmos, mapStage };
