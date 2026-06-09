// Street → city → country → full Earth, rendered by MapLibre GL on a globe.
// Imagery: Esri World Imagery (free, no key). Elevation: AWS Terrain Tiles.
// The camera is driven every frame from the journey exponent, so scrolling
// in and out replays the exact same flight in either direction.

import { E_MIN, clamp, lerp, smoothstep } from './journey.js';

const IMAGERY_ATTRIBUTION =
  'Imagery © Esri, Maxar, Earthstar Geographics | Elevation © Mapzen, AWS | Geocoding © OpenStreetMap contributors';

export const MAP_FADE_START = 6.75; // exponent where the map starts dissolving
export const MAP_FADE_END = 7.30;   // fully handed over to the cosmos renderer

export class MapStage {
  constructor(container) {
    this.container = container;
    this.center = [2.2945, 48.858]; // placeholder until the user chooses
    this.ready = false;
    this._lastOpacity = 1;

    this.map = new maplibregl.Map({
      container,
      style: {
        version: 8,
        projection: { type: 'globe' },
        sky: {
          'sky-color': '#0b1526',
          'horizon-color': '#6f93b8',
          'fog-color': '#9db8cf',
          'sky-horizon-blend': 0.7,
          'horizon-fog-blend': 0.6,
          'fog-ground-blend': 0.75,
          'atmosphere-blend': [
            'interpolate', ['linear'], ['zoom'],
            0, 0.85, 4, 0.9, 8, 0.45, 11, 0,
          ],
        },
        sources: {
          satellite: {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            ],
            tileSize: 256,
            maxzoom: 19,
            attribution: IMAGERY_ATTRIBUTION,
          },
          dem: {
            type: 'raster-dem',
            tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
            tileSize: 256,
            maxzoom: 14,
            encoding: 'terrarium',
          },
        },
        layers: [
          { id: 'space', type: 'background', paint: { 'background-color': 'rgba(0,0,0,0)' } },
          { id: 'satellite', type: 'raster', source: 'satellite',
            paint: { 'raster-fade-duration': 250 } },
        ],
      },
      center: this.center,
      zoom: 3,
      minZoom: -1,
      maxZoom: 18.5,
      maxPitch: 70,
      interactive: false,
      attributionControl: { compact: true },
      canvasContextAttributes: { antialias: true },
      fadeDuration: 250,
    });

    this.map.on('load', () => {
      try {
        this.map.setTerrain({ source: 'dem', exaggeration: 1.35 });
      } catch (_) { /* terrain is a garnish, not a requirement */ }
      this.ready = true;
    });
    this.map.on('error', (e) => {
      // Tile hiccups shouldn't surface; log for debugging only.
      if (e && e.error) console.debug('map:', e.error.message || e.error);
    });
  }

  whenReady() {
    if (this.ready) return Promise.resolve();
    return new Promise((res) => this.map.once('load', () => res()));
  }

  // Position the map at the chosen address and let tiles stream in
  // while the landing screen is still up.
  async setLocation(lng, lat) {
    this.center = [lng, lat];
    await this.whenReady();
    this.map.jumpTo({ center: this.center, zoom: this._zoomFor(E_MIN), pitch: 58, bearing: -24 });
    await new Promise((res) => {
      const done = () => { clearTimeout(t); res(); };
      const t = setTimeout(done, 6000); // don't hold the curtain forever
      this.map.once('idle', done);
    });
  }

  _zoomFor(e) {
    const H = Math.pow(10, e);
    const h = this.container.clientHeight || window.innerHeight;
    const lat = this.center[1];
    // Near the ground: classic mercator metres-per-pixel.
    const zNear = Math.log2((156543.03 * Math.cos(lat * Math.PI / 180) * h) / H);
    // Far out: size the whole globe so its on-screen diameter matches
    // Earth's share of the view height (hands off cleanly to Three.js).
    const zFar = Math.log2((Math.PI * h * 1.274e7) / (512 * H));
    const blend = smoothstep(4.8, 6.8, e);
    return clamp(lerp(zNear, zFar, blend), -0.6, 18.2);
  }

  update(e) {
    if (!this.ready) return;

    const opacity = 1 - smoothstep(MAP_FADE_START, MAP_FADE_END, e);
    if (opacity !== this._lastOpacity) {
      this.container.style.opacity = opacity.toFixed(3);
      this.container.style.visibility = opacity <= 0.001 ? 'hidden' : 'visible';
      this._lastOpacity = opacity;
    }
    if (opacity <= 0.001) return; // nothing to render, save the work

    const pitch = 58 * (1 - smoothstep(2.6, 4.9, e));
    const bearing = -24 * (1 - smoothstep(E_MIN, 6.4, e));
    this.map.jumpTo({
      center: this.center,
      zoom: this._zoomFor(e),
      pitch,
      bearing,
    });
  }

  resize() { this.map.resize(); }
}

// ---------------------------------------------------------------------------
// Geocoding via OpenStreetMap Nominatim (free, no key).

export async function geocode(query) {
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
    q: query, format: 'jsonv2', limit: '1', addressdetails: '1',
  });
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`geocoder returned ${res.status}`);
  const data = await res.json();
  if (!data.length) return null;
  const hit = data[0];
  const a = hit.address || {};
  const locality = a.city || a.town || a.village || a.municipality || a.county || '';
  const region = a.state || a.country || '';
  const short = [locality, region].filter(Boolean).join(', ')
    || hit.display_name.split(',').slice(0, 2).join(',').trim();
  return {
    lng: parseFloat(hit.lon),
    lat: parseFloat(hit.lat),
    name: hit.display_name,
    short,
    street: a.road || locality || 'this place',
  };
}
