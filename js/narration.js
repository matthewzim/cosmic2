// The reflective voice of the experience. Each line owns a window on the
// exponent axis and fades through it, in either scroll direction. The copy
// is deliberately spare: the point is never that the problem is small, only
// that the room around it is large.

import { window01 } from './journey.js';

const esc = (s) => s.replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

export function buildScript({ street, short, worry }) {
  const w = worry ? esc(worry.trim().replace(/[.!?\s]+$/, '')) : null;
  const place = esc(street || short || 'this street');

  return [
    {
      a: 2.0, b: 2.3, c: 3.25, d: 3.75, // fully visible from the first frame
      html: w
        ? `This is where it lives.<br/><span class="worry-quote">${w}</span>`
        : `This is where it lives — the thing that has been on your mind.`,
    },
    {
      a: 3.8, b: 4.15, c: 4.7, d: 5.1,
      html: `Already the streets have become a pattern. Thousands of roofs,
             and under each one, someone carrying something of their own.`,
    },
    {
      a: 5.25, b: 5.6, c: 6.1, d: 6.5,
      html: `From here, whole cities are texture. Deadlines, arguments,
             decisions — none of them are visible at this height.
             All of them are still real.`,
    },
    {
      a: 6.6, b: 6.95, c: 7.5, d: 7.9,
      html: `Earth. Everyone you have ever loved, met, feared, or forgiven —
             all of it happens on this one blue stone.`,
    },
    {
      a: 8.1, b: 8.45, c: 8.9, d: 9.3,
      html: `This is the farthest any human has ever been: three days from
             home. Your worry is still down there. It is already hard
             to point to.`,
    },
    {
      a: 9.8, b: 10.2, c: 10.9, d: 11.3,
      html: `The Sun has burned for four and a half billion years —
             through every empire, every heartbreak, every Tuesday.
             It will not notice this one.`,
    },
    {
      a: 11.9, b: 12.3, c: 13.0, d: 13.4,
      html: `The whole solar system. The fastest thing we have ever built
             took twelve years to cross this picture.`,
    },
    {
      a: 14.0, b: 14.5, c: 15.3, d: 15.8,
      html: `Out here there is nothing for trillions of kilometres —
             no sound, no schedule, no opinion of you at all.
             Only patient, falling light.`,
    },
    {
      a: 16.2, b: 16.7, c: 17.5, d: 18.0,
      html: `Every star you have ever seen with your own eyes
             lives inside this small bubble of night.`,
    },
    {
      a: 18.9, b: 19.4, c: 20.3, d: 20.8,
      html: `The Milky Way. Four hundred billion suns.
             Yours — the one that lights ${place} each morning —
             is the small blue pulse, out in a quiet arm.`,
    },
    {
      a: 21.3, b: 21.7, c: 22.0, d: 22.35,
      html: `And then the galaxy, too, becomes small.`,
    },
    {
      a: 22.6, b: 23.0, c: 23.7, d: 24.1,
      html: `Galaxies are the grains of sand now. Each smudge of light
             is a hundred billion stars, and around some of them,
             perhaps, someone is awake and worrying too.`,
    },
    {
      a: 24.5, b: 24.9, c: 25.5, d: 25.9,
      html: `Matter gathers into threads of light, woven over thirteen
             billion years. This is the largest pattern that exists.`,
    },
    {
      a: 26.1, b: 26.45, c: 26.95, d: 27.3,
      html: w
        ? `The observable universe. Ninety-three billion light-years wide.
           And in all of it, the only place where
           <span class="worry-quote">${w}</span> can be faced, softened,
           or forgiven&hellip; is back where we started.`
        : `The observable universe. Ninety-three billion light-years wide.
           And in all of it, the only place where your problem can be faced,
           softened, or forgiven&hellip; is back where we started.`,
    },
  ];
}

// Lines shown when the traveller scrolls back down (only near the ground,
// as a welcome home). Active only after the summit has been reached.
export const HOMECOMING = {
  a: 2.0, b: 2.3, c: 3.1, d: 3.6,
  html: `Welcome home. Same street, same problem —
         seen, for a moment, from very far away.
         It matters because <em>you</em> do.`,
};

export class Narration {
  constructor(container) {
    this.container = container;
    this.nodes = [];
    this.script = [];
    this.summitReached = false;
  }

  setScript(entries) {
    this.container.innerHTML = '';
    this.nodes = [];
    this.script = entries;
    for (const entry of entries) {
      const div = document.createElement('div');
      div.className = 'narration-line';
      div.innerHTML = entry.html;
      this.container.appendChild(div);
      this.nodes.push(div);
    }
    // homecoming line, managed separately
    this.homeNode = document.createElement('div');
    this.homeNode.className = 'narration-line';
    this.homeNode.innerHTML = HOMECOMING.html;
    this.container.appendChild(this.homeNode);
  }

  update(e) {
    if (!this.script.length) return;
    if (e > 26.4) this.summitReached = true;
    const goingHome = this.summitReached;

    for (let i = 0; i < this.script.length; i++) {
      const s = this.script[i];
      let o = window01(e, s.a, s.b, s.c, s.d);
      // after the summit, the first line yields to the homecoming line
      if (goingHome && i === 0) o = 0;
      this._apply(this.nodes[i], o);
    }
    const h = HOMECOMING;
    this._apply(this.homeNode, goingHome ? window01(e, h.a, h.b, h.c, h.d) : 0);
  }

  _apply(node, o) {
    const oo = o < 0.004 ? 0 : o;
    if (node._o === oo) return;
    node._o = oo;
    node.style.opacity = oo.toFixed(3);
    node.style.filter = `blur(${((1 - oo) * 6).toFixed(2)}px)`;
    node.style.transform = `translateY(${((1 - oo) * 8).toFixed(2)}px)`;
    node.style.visibility = oo === 0 ? 'hidden' : 'visible';
  }
}
