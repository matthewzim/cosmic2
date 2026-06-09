// The journey is parameterised by a single number: the base-10 exponent of the
// current "view height" in metres. Scrolling moves us through exponents
// E_MIN (a few hundred metres above a doorstep) to E_MAX (the observable
// universe, ~8.8e26 m across). Every layer — map, cosmos, narration, HUD,
// audio — derives its state from this one value, which keeps the whole
// experience reversible and perfectly in sync.

export const E_MIN = 2.35;   // ~220 m  — your street
export const E_MAX = 26.95;  // ~8.9e26 m — the observable universe

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Ramp that is 0 outside [a,d], 1 inside [b,c], smooth in between.
export const window01 = (e, a, b, c, d) =>
  smoothstep(a, b, e) * (1 - smoothstep(c, d, e));

export class Journey {
  constructor() {
    this.progress = 0;        // smoothed, what everything renders from
    this.target = 0;          // where the user has scrolled to
    this.enabled = false;
    this.autoReturn = false;
    this._unitsPerJourney = 36000; // total wheel-pixels for the full trip
    this._listeners = [];
    this._touchY = null;
    this._touchV = 0;
    this._bind();
  }

  get exponent() { return lerp(E_MIN, E_MAX, this.progress); }

  // metres spanned by the view, and a few convenient derived numbers
  get viewHeight() { return Math.pow(10, this.exponent); }

  onInput(fn) { this._listeners.push(fn); }

  _nudge(deltaPx) {
    if (!this.enabled) return;
    this.autoReturn = false;
    this.target = clamp(this.target + deltaPx / this._unitsPerJourney, 0, 1);
    for (const fn of this._listeners) fn();
  }

  _bind() {
    window.addEventListener('wheel', (ev) => {
      if (!this.enabled) return; // the landing screen may need native scroll
      ev.preventDefault();
      // normalise line/page scroll modes to pixels
      const k = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? window.innerHeight : 1;
      this._nudge(ev.deltaY * k);
    }, { passive: false });

    window.addEventListener('touchstart', (ev) => {
      if (ev.touches.length === 1) {
        this._touchY = ev.touches[0].clientY;
        this._touchV = 0;
      }
    }, { passive: true });

    window.addEventListener('touchmove', (ev) => {
      if (!this.enabled || this._touchY == null || ev.touches.length !== 1) return;
      ev.preventDefault();
      const y = ev.touches[0].clientY;
      const dy = this._touchY - y;
      this._touchY = y;
      this._touchV = dy;
      this._nudge(dy * 2.6);
    }, { passive: false });

    window.addEventListener('touchend', () => {
      // a little inertia
      const v = this._touchV;
      this._touchY = null;
      if (Math.abs(v) > 4) this._nudge(v * 28);
    }, { passive: true });

    window.addEventListener('keydown', (ev) => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (!this.enabled || tag === 'INPUT' || tag === 'TEXTAREA') return;
      const steps = {
        ArrowDown: 700, ArrowUp: -700,
        PageDown: 2600, PageUp: -2600,
        ' ': 2600,
      };
      if (ev.key in steps) {
        ev.preventDefault();
        this._nudge(steps[ev.key] * (ev.key === ' ' && ev.shiftKey ? -1 : 1));
      }
      if (ev.key === 'End') { ev.preventDefault(); this.target = 1; }
      if (ev.key === 'Home') { ev.preventDefault(); this.target = 0; }
    });
  }

  beginAutoReturn() {
    this.autoReturn = true;
  }

  update(dt) {
    if (this.autoReturn) {
      // glide home, easing off as we approach
      this.target = Math.max(0, this.target - dt * (0.045 + this.target * 0.09));
      if (this.target <= 0.0001) { this.target = 0; this.autoReturn = false; }
    }
    const gap = this.target - this.progress;
    // exponential smoothing, slightly snappier when far away
    const rate = 2.0 + Math.min(2.5, Math.abs(gap) * 8);
    this.progress += gap * (1 - Math.exp(-dt * rate));
    if (Math.abs(gap) < 0.00002) this.progress = this.target;
  }
}

// ---------------------------------------------------------------------------
// Human-friendly formatting of the current scale

const LY = 9.4607e15;
const AU = 1.496e11;

export function formatScale(metres) {
  if (metres < 1000) return `${Math.round(metres / 10) * 10} metres`;
  if (metres < 1e6) return `${(metres / 1000).toFixed(metres < 1e4 ? 1 : 0)} km`;
  if (metres < 1e8) {
    return `${Math.round(metres / 1e3).toLocaleString('en-US')} km`;
  }
  if (metres < 0.5 * AU) {
    const ls = metres / 2.998e8;
    return ls < 60 ? `${ls.toFixed(1)} light-seconds` : `${(ls / 60).toFixed(1)} light-minutes`;
  }
  if (metres < 0.05 * LY) {
    const au = metres / AU;
    return `${au < 10 ? au.toFixed(1) : Math.round(au).toLocaleString('en-US')} AU`;
  }
  const ly = metres / LY;
  const nice = (v) => v < 10 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v).toLocaleString('en-US');
  if (ly < 1e6) return `${nice(ly)} light-years`;
  if (ly < 1e9) return `${nice(ly / 1e6)} million light-years`;
  return `${nice(ly / 1e9)} billion light-years`;
}

export const STAGES = [
  { e: E_MIN, name: 'your street' },
  { e: 4.1,  name: 'your city' },
  { e: 5.9,  name: 'your country' },
  { e: 7.0,  name: 'Earth' },
  { e: 8.9,  name: 'the Moon’s orbit' },
  { e: 11.2, name: 'the solar system' },
  { e: 14.5, name: 'interstellar space' },
  { e: 17.2, name: 'the stellar neighbourhood' },
  { e: 20.7, name: 'the Milky Way' },
  { e: 23.2, name: 'the Local Group' },
  { e: 25.2, name: 'the cosmic web' },
  { e: 26.5, name: 'the observable universe' },
];

export function stageAt(e) {
  let s = STAGES[0];
  for (const st of STAGES) if (e >= st.e - 0.45) s = st;
  return s;
}
