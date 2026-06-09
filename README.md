# Cosmic Insignificance Therapy

A cinematic, scroll-driven web experience. You enter a real-world address
connected to a worry, a challenge, or a decision in your life. The journey
begins at that exact spot on a 3D satellite globe and pulls back — street,
city, country, Earth, the Moon's orbit, the solar system, interstellar
space, the Milky Way, the Local Group, the cosmic web — until you are
looking at the entire observable universe, with a faint pulse at its centre
marking the only place your problem exists.

Scroll out to leave. Scroll back in to come home. The whole journey is
reversible at any moment, in either direction, at your own pace.

## Running it

There is no build step. Serve the folder over HTTP (modules and tile
requests need a real origin, not `file://`):

```bash
npm start            # uses `serve`
# or
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

An internet connection is required at runtime for satellite imagery,
elevation tiles, geocoding, fonts, and the Three.js / MapLibre CDN modules.
No API keys are needed.

## How it works

One number drives everything: the base-10 exponent of the current view
height in metres, from `10^2.35` (a few hundred metres above a doorstep) to
`10^26.95` (the observable universe). Scrolling moves smoothly along this
logarithmic axis, and every layer derives its state from it each frame:

| Layer | Range | Technology |
| --- | --- | --- |
| Street → full Earth | 10² – 10⁷ m | MapLibre GL globe projection, Esri World Imagery, AWS terrain tiles |
| Earth departure → Moon | 10⁷ – 10⁹ m | Three.js act 1 (textured Earth, atmosphere shader, Moon) |
| Solar system | 10⁹ – 10¹³ m | Three.js act 2 (sun, planets, Kuiper belt) |
| Interstellar space | 10¹³ – 10¹⁸ m | Three.js act 3 (9,000 stars, nebulae) |
| The Milky Way | 10¹⁸ – 10²² m | Three.js act 4 (64,000-particle spiral, "you are here" pulse) |
| Cosmic web → the edge | 10²² – 10²⁷ m | Three.js act 5 (30,000 galaxies on filaments, boundary glow) |

Space spans more orders of magnitude than floating point can hold in one
scene, so deep space is staged as five overlapping **acts**, each in its own
group with its own virtual camera (the real camera never moves — each
group is transformed by the inverse of its act's camera). As the exponent
crosses an act boundary, the outgoing act dissolves while the incoming act
fades up, composed so the cut reads as one continuous pull-back. The same
technique hands the MapLibre globe off to the Three.js Earth.

Other pieces:

- **Geocoding** — OpenStreetMap Nominatim (free, no key).
- **Narration** — short reflective lines keyed to exponent windows; the
  user's own words (optional, never sent anywhere) appear at the start and
  again at the edge of the universe.
- **Audio** — a fully synthesised ambient bed (WebAudio): a five-voice
  drone under a long generated reverb, ground wind that fades with
  altitude, and a faint shimmer that only exists in deep space.
- **Post-processing** — UnrealBloom, tuned per scale.
- **HUD** — a live scale readout ("300 metres" → "93 billion light-years")
  and a journey track of the twelve stages.

## Project layout

```
index.html        markup and layer stack
css/style.css     all styling
js/main.js        orchestration, UI flow, render loop
js/journey.js     scroll physics + the logarithmic scale model
js/map-stage.js   MapLibre globe + Nominatim geocoding
js/cosmos.js      the five Three.js deep-space acts
js/narration.js   the script and its renderer
js/audio.js       generative ambience
```

## Credits

Imagery © Esri, Maxar, Earthstar Geographics. Elevation © Mapzen/AWS Terrain
Tiles. Geocoding © OpenStreetMap contributors. Earth textures from the
three-globe example assets. Built with Three.js and MapLibre GL.
