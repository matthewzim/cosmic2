// Everything beyond the atmosphere. Space spans 20 orders of magnitude, far
// more than floating point can hold in one scene graph, so the journey is
// staged as five overlapping "acts" (Earth departure, solar system, stellar
// neighbourhood, the galaxy, the cosmic web). Each act lives in its own
// group with its own virtual camera; the real camera never moves. As the
// journey exponent crosses an act boundary the outgoing act dissolves while
// the incoming one fades up, composed so the cut reads as one continuous
// pull-back.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { clamp, lerp, smoothstep, window01 } from './journey.js';

const TEX_BASE = 'https://unpkg.com/three-globe@2.31.0/example/img/';

// ---------------------------------------------------------------------------
// small shared helpers

const _view = new THREE.Object3D();
const _basis = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

function applyView(group, pos, target, roll = 0) {
  // Build a camera-style basis (-Z toward the target). Object3D.lookAt
  // points +Z at the target, which is exactly backwards for this use.
  _basis.lookAt(pos, target, UP);
  _view.quaternion.setFromRotationMatrix(_basis);
  if (roll) _view.rotateZ(roll);
  _view.position.copy(pos);
  _view.updateMatrix();
  group.matrix.copy(_view.matrix).invert();
  group.matrixWorldNeedsUpdate = true;
}

function expDolly(e, e0, e1, d0, d1) {
  const t = clamp((e - e0) / (e1 - e0), 0, 1);
  return d0 * Math.pow(d1 / d0, t);
}

function softDiscTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128, mid = 0.22) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(mid, inner.replace(/[\d.]+\)$/, '0.55)'));
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const POINT_VERT = /* glsl */`
  attribute float aSize;
  varying vec3 vColor;
  uniform float uPixelRatio;
  void main() {
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * uPixelRatio * (240.0 / -mv.z), 0.0, 64.0);
  }
`;
const POINT_FRAG = /* glsl */`
  varying vec3 vColor;
  uniform float uFade;
  uniform float uOpacity;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d2 = dot(uv, uv);
    float a = exp(-d2 * 14.0) - 0.02;
    if (a <= 0.0) discard;
    gl_FragColor = vec4(vColor, a * uFade * uOpacity);
  }
`;

function makePoints({ positions, colors, sizes, opacity = 1, additive = true, depthWrite = false }) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    uniforms: {
      uFade: { value: 1 },
      uOpacity: { value: opacity },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
    },
    transparent: true,
    depthWrite,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexColors: true,
  });
  mat.userData.fadeUniform = mat.uniforms.uFade;
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

// ---------------------------------------------------------------------------
// procedural fallback textures (used only if the CDN earth textures fail)

function fallbackEarthTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const sea = g.createLinearGradient(0, 0, 0, 512);
  sea.addColorStop(0, '#10314f');
  sea.addColorStop(0.5, '#15486f');
  sea.addColorStop(1, '#10314f');
  g.fillStyle = sea;
  g.fillRect(0, 0, 1024, 512);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    const x = rnd() * 1024, y = 80 + rnd() * 350, r = 14 + rnd() * 70;
    g.fillStyle = `rgba(${60 + rnd() * 40 | 0}, ${88 + rnd() * 36 | 0}, ${52 + rnd() * 24 | 0}, 0.55)`;
    g.beginPath();
    g.ellipse(x, y, r, r * (0.4 + rnd() * 0.6), rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = 'rgba(235,240,248,0.85)';
  g.fillRect(0, 0, 1024, 26);
  g.fillRect(0, 486, 1024, 26);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function moonTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#8e8d90';
  g.fillRect(0, 0, 256, 128);
  let seed = 31;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 220; i++) {
    const v = 110 + rnd() * 60 | 0;
    g.fillStyle = `rgba(${v},${v},${v + 4},${0.15 + rnd() * 0.3})`;
    g.beginPath();
    g.arc(rnd() * 256, rnd() * 128, rnd() * rnd() * 9 + 0.6, 0, Math.PI * 2);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

// ---------------------------------------------------------------------------

export class Cosmos {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x01030a);
    this.camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.05, 30000);
    this.camera.position.set(0, 0, 0);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.7, 0.55);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.acts = [];
    this._buildBackdrop();
    this._buildEarthAct();
    this._buildSolarAct();
    this._buildStarsAct();
    this._buildGalaxyAct();
    this._buildWebAct();
  }

  _addAct(act) {
    act.group.matrixAutoUpdate = false;
    act.group.visible = false;
    this.scene.add(act.group);
    this.acts.push(act);
    return act;
  }

  _setFade(act, fade) {
    act.group.visible = fade > 0.002;
    if (!act.group.visible || fade === act._fade) return;
    act._fade = fade;
    act.group.traverse((o) => {
      const m = o.material;
      if (!m) return;
      if (m.userData && m.userData.fadeUniform) m.userData.fadeUniform.value = fade;
      else if (m.userData && m.userData.baseOpacity !== undefined) m.opacity = m.userData.baseOpacity * fade;
    });
  }

  _fadeable(mat, baseOpacity) {
    mat.transparent = true;
    mat.userData.baseOpacity = baseOpacity;
    mat.opacity = baseOpacity;
    return mat;
  }

  // ------------------------------------------------------------------ backdrop
  // A static shell of faint stars shared by the early space acts, so the sky
  // never looks empty while acts trade places.

  _buildBackdrop() {
    const N = 4200;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const size = new Float32Array(N);
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(2500);
      pos.set([v.x, v.y, v.z], i * 3);
      const warm = Math.random();
      c.setHSL(warm < 0.12 ? 0.07 : 0.6, warm < 0.12 ? 0.5 : 0.25, 0.62 + Math.random() * 0.3);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = 10 + Math.pow(Math.random(), 3) * 42;
    }
    const stars = makePoints({ positions: pos, colors: col, sizes: size, opacity: 0.8 });
    const group = new THREE.Group();
    group.add(stars);
    this.backdrop = this._addAct({
      group,
      range: [6.3, 6.9, 17.6, 19.2],
      _fade: -1,
      update: (e) => {
        applyView(group, new THREE.Vector3(0, 0, 0.001), new THREE.Vector3(
          Math.sin(e * 0.13), Math.cos(e * 0.09) * 0.4, -1));
      },
    });
  }

  // ------------------------------------------------------------------ act 1
  // Leaving home: the whole Earth, then the Moon's orbit.

  _buildEarthAct() {
    const group = new THREE.Group();
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');

    const mat = new THREE.MeshPhongMaterial({
      color: 0xffffff, shininess: 14, specular: new THREE.Color(0x202b3a),
    });
    this._fadeable(mat, 1);
    mat.map = fallbackEarthTexture();
    loader.load(TEX_BASE + 'earth-blue-marble.jpg', (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      mat.map = t; mat.needsUpdate = true;
    });
    loader.load(TEX_BASE + 'earth-topology.png', (t) => {
      mat.bumpMap = t; mat.bumpScale = 0.012; mat.needsUpdate = true;
    });
    loader.load(TEX_BASE + 'earth-night.jpg', (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      mat.emissiveMap = t;
      mat.emissive = new THREE.Color(0xffe9b8);
      mat.emissiveIntensity = 0.45;
      mat.needsUpdate = true;
    });

    const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 96), mat);
    earth.rotation.y = 2.1;
    group.add(earth);

    // atmosphere rim (back-face fresnel glow)
    const atmo = new THREE.Mesh(
      new THREE.SphereGeometry(1.035, 64, 64),
      new THREE.ShaderMaterial({
        uniforms: { uFade: { value: 1 } },
        vertexShader: /* glsl */`
          varying vec3 vN; varying vec3 vP;
          void main() {
            vN = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vP = mv.xyz;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */`
          varying vec3 vN; varying vec3 vP;
          uniform float uFade;
          void main() {
            float rim = pow(1.0 - abs(dot(normalize(vN), normalize(-vP))), 3.0);
            gl_FragColor = vec4(vec3(0.38, 0.62, 1.0) * rim, rim * 0.9 * uFade);
          }`,
        transparent: true, side: THREE.BackSide, depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    atmo.material.userData.fadeUniform = atmo.material.uniforms.uFade;
    group.add(atmo);

    // the Moon, ~60 Earth radii out
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(0.273, 48, 48),
      this._fadeable(new THREE.MeshPhongMaterial({ map: moonTexture(), shininess: 2 }), 1)
    );
    // placed so it drifts into frame as the camera pulls back past its orbit
    moon.position.set(-53.4, 5, -26.9); // |p| ≈ 60
    group.add(moon);

    const moonOrbit = new THREE.Mesh(
      new THREE.TorusGeometry(60, 0.05, 4, 220),
      this._fadeable(new THREE.MeshBasicMaterial({ color: 0x7fa8d8 }), 0.10)
    );
    moonOrbit.rotation.x = Math.PI / 2 - 0.1;
    group.add(moonOrbit);

    const sunDir = new THREE.Vector3(1, 0.25, 0.4).normalize();
    const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
    sun.position.copy(sunDir).multiplyScalar(100);
    group.add(sun);
    group.add(sun.target); // keep the light aimed at Earth in group space
    group.add(new THREE.AmbientLight(0x405068, 0.85));

    const sunSprite = new THREE.Sprite(this._fadeable(
      new THREE.SpriteMaterial({
        map: softDiscTexture('rgba(255,243,214,1)'), color: 0xfff0cc,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }), 0.95));
    sunSprite.position.copy(sunDir).multiplyScalar(900);
    sunSprite.scale.setScalar(140);
    group.add(sunSprite);

    this._addAct({
      group,
      range: [6.55, 7.05, 8.95, 9.4],
      _fade: -1,
      update: (e, t) => {
        const d = expDolly(e, 7.0, 9.3, 1.95, 86);
        const az = lerp(0.55, 1.25, smoothstep(7.0, 9.3, e));
        const el = lerp(0.10, 0.30, smoothstep(7.2, 9.3, e));
        const pos = new THREE.Vector3(
          d * Math.cos(el) * Math.sin(az),
          d * Math.sin(el),
          d * Math.cos(el) * Math.cos(az));
        earth.rotation.y = 2.1 + t * 0.004;
        applyView(group, pos, new THREE.Vector3(0, 0, 0));
      },
    });
  }

  // ------------------------------------------------------------------ act 2
  // The solar system. Orbits are compressed for composition — this is a
  // portrait of the neighbourhood, not a chart of it.

  _buildSolarAct() {
    const group = new THREE.Group();

    const sunMat = this._fadeable(new THREE.MeshBasicMaterial({ color: 0xfff3cf }), 1);
    const sunCore = new THREE.Mesh(new THREE.SphereGeometry(2.0, 48, 48), sunMat);
    group.add(sunCore);
    const sunGlow = new THREE.Sprite(this._fadeable(
      new THREE.SpriteMaterial({
        map: softDiscTexture('rgba(255,238,200,1)'), color: 0xffe8b8,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }), 0.9));
    sunGlow.scale.setScalar(16);
    group.add(sunGlow);
    group.add(new THREE.PointLight(0xfff0d8, 2600, 0, 1.6));
    group.add(new THREE.AmbientLight(0x2a3448, 0.7));

    const PLANETS = [
      { r: 0.16, orbit: 6.2, color: 0x9c8f84, angle: 2.6 },           // mercury
      { r: 0.30, orbit: 8.6, color: 0xd9b98a, angle: 5.4 },           // venus
      { r: 0.32, orbit: 11.4, color: 0x5e86c8, angle: 0.85, earth: true },
      { r: 0.22, orbit: 14.6, color: 0xb56a4a, angle: 3.9 },          // mars
      { r: 1.05, orbit: 21.5, color: 0xc8a878, angle: 1.7 },          // jupiter
      { r: 0.88, orbit: 28.5, color: 0xd8c294, angle: 4.6, rings: true },
      { r: 0.52, orbit: 36.5, color: 0x8fc2cf, angle: 0.2 },          // uranus
      { r: 0.50, orbit: 45.0, color: 0x5a7fd6, angle: 2.2 },          // neptune
    ];

    this.earthMarker = null;
    for (const p of PLANETS) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(p.r, 32, 32),
        this._fadeable(new THREE.MeshStandardMaterial({
          color: p.color, roughness: 0.85, metalness: 0,
        }), 1));
      mesh.position.set(Math.cos(p.angle) * p.orbit, 0, Math.sin(p.angle) * p.orbit);
      group.add(mesh);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(p.orbit, 0.022, 3, 360),
        this._fadeable(new THREE.MeshBasicMaterial({ color: 0x9db4dd }), p.earth ? 0.30 : 0.13));
      ring.rotation.x = Math.PI / 2;
      group.add(ring);

      if (p.rings) {
        const sat = new THREE.Mesh(
          new THREE.RingGeometry(p.r * 1.45, p.r * 2.3, 64),
          this._fadeable(new THREE.MeshBasicMaterial({
            color: 0xcdbb96, side: THREE.DoubleSide,
          }), 0.5));
        sat.position.copy(mesh.position);
        sat.rotation.x = Math.PI / 2 - 0.45;
        group.add(sat);
      }

      if (p.earth) {
        const marker = new THREE.Sprite(this._fadeable(
          new THREE.SpriteMaterial({
            map: softDiscTexture('rgba(150,195,255,1)'), color: 0x9cc4ff,
            blending: THREE.AdditiveBlending, depthWrite: false,
          }), 0.9));
        marker.position.copy(mesh.position);
        marker.scale.setScalar(1.6);
        group.add(marker);
        this.earthMarker = marker;
        this._earthPos = mesh.position.clone();
      }
    }

    // Kuiper belt dust
    const N = 2600;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 50 + Math.random() * 16;
      pos.set([Math.cos(a) * r, (Math.random() - 0.5) * 2.4, Math.sin(a) * r], i * 3);
      const v = 0.45 + Math.random() * 0.35;
      col.set([v * 0.8, v * 0.88, v], i * 3);
      size[i] = 1.5 + Math.random() * 2.5;
    }
    group.add(makePoints({ positions: pos, colors: col, sizes: size, opacity: 0.5 }));

    this._addAct({
      group,
      range: [8.95, 9.45, 13.35, 13.9],
      _fade: -1,
      update: (e, t) => {
        const d = expDolly(e, 9.2, 13.6, 13.5, 150);
        const el = lerp(0.12, 0.95, smoothstep(9.3, 12.6, e));
        const az = 0.85 + smoothstep(9.2, 13.6, e) * 1.1;
        const focus = this._earthPos.clone().multiplyScalar(1 - smoothstep(9.2, 10.6, e));
        const pos = new THREE.Vector3(
          focus.x + d * Math.cos(el) * Math.sin(az),
          d * Math.sin(el),
          focus.z + d * Math.cos(el) * Math.cos(az));
        if (this.earthMarker) {
          const pulse = 1.25 + Math.sin(t * 2.1) * 0.35;
          this.earthMarker.scale.setScalar(pulse * lerp(1, 3.2, smoothstep(10.5, 13, e)));
        }
        applyView(group, pos, focus);
      },
    });
  }

  // ------------------------------------------------------------------ act 3
  // Interstellar space: the Sun becomes one star among many.

  _buildStarsAct() {
    const group = new THREE.Group();

    const sun = new THREE.Sprite(this._fadeable(
      new THREE.SpriteMaterial({
        map: softDiscTexture('rgba(255,240,210,1)'), color: 0xffeec8,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }), 1));
    sun.scale.setScalar(7);
    group.add(sun);

    const halo = new THREE.Sprite(this._fadeable(
      new THREE.SpriteMaterial({
        map: softDiscTexture('rgba(140,180,255,0.8)'), color: 0x88a8e8,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }), 0.22));
    halo.scale.setScalar(30);
    group.add(halo); // the Oort cloud, impressionistically

    const N = 9000;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N);
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3().randomDirection()
        .multiplyScalar(40 + Math.pow(Math.random(), 0.62) * 860);
      // flatten slightly toward a plane: the galactic disc, foreshadowed
      v.y *= 0.55;
      pos.set([v.x, v.y, v.z], i * 3);
      const k = Math.random();
      c.setHSL(k < 0.16 ? 0.07 + Math.random() * 0.04 : 0.58 + Math.random() * 0.06,
        0.45, 0.55 + Math.random() * 0.35);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = 4 + Math.pow(Math.random(), 2.4) * 26;
    }
    group.add(makePoints({ positions: pos, colors: col, sizes: size, opacity: 0.95 }));

    // a few wisps of nebula
    for (let i = 0; i < 7; i++) {
      const neb = new THREE.Sprite(this._fadeable(
        new THREE.SpriteMaterial({
          map: softDiscTexture(i % 2 ? 'rgba(120,90,180,0.5)' : 'rgba(70,110,170,0.5)'),
          color: i % 2 ? 0x6a5290 : 0x3c5e88,
          blending: THREE.AdditiveBlending, depthWrite: false,
        }), 0.16));
      const v = new THREE.Vector3().randomDirection().multiplyScalar(260 + Math.random() * 420);
      v.y *= 0.4;
      neb.position.copy(v);
      neb.scale.setScalar(160 + Math.random() * 240);
      group.add(neb);
    }

    this._addAct({
      group,
      range: [13.35, 13.9, 18.4, 18.95],
      _fade: -1,
      update: (e, t) => {
        const d = expDolly(e, 13.6, 18.7, 9, 980);
        const az = 0.3 + smoothstep(13.6, 18.7, e) * 1.4;
        const el = lerp(0.18, 0.42, smoothstep(13.6, 18.7, e));
        const pos = new THREE.Vector3(
          d * Math.cos(el) * Math.sin(az), d * Math.sin(el), d * Math.cos(el) * Math.cos(az));
        sun.scale.setScalar(7 * lerp(1, 0.16, smoothstep(13.6, 17.5, e)) * (1 + Math.sin(t * 1.7) * 0.06));
        applyView(group, pos, new THREE.Vector3(0, 0, 0));
      },
    });
  }

  // ------------------------------------------------------------------ act 4
  // The Milky Way: 60,000 particles in a log spiral, our star marked in an
  // outer arm.

  _buildGalaxyAct() {
    const group = new THREE.Group();

    const N = 64000;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N);
    const cIn = new THREE.Color(0xffd9a8), cMid = new THREE.Color(0xe8e2f0), cOut = new THREE.Color(0x7fa0e8);
    const tmp = new THREE.Color();
    const ARMS = 4;
    for (let i = 0; i < N; i++) {
      const rT = Math.pow(Math.random(), 1.7);
      const r = rT * 100;
      const arm = (i % ARMS) / ARMS * Math.PI * 2;
      const spin = r * 0.052;
      const spread = (Math.random() - 0.5) * (0.45 - rT * 0.28);
      const a = arm + spin + spread * Math.PI;
      const fuzz = (Math.random() - 0.5) * (3.2 + r * 0.16) * Math.pow(Math.random(), 1.5);
      const x = Math.cos(a) * r + fuzz;
      const z = Math.sin(a) * r + (Math.random() - 0.5) * (3.2 + r * 0.16) * Math.pow(Math.random(), 1.5);
      const y = (Math.random() - 0.5) * (5.5 * Math.exp(-r / 28) + 1.1);
      pos.set([x, y, z], i * 3);
      if (rT < 0.3) tmp.copy(cIn).lerp(cMid, rT / 0.3);
      else tmp.copy(cMid).lerp(cOut, (rT - 0.3) / 0.7);
      const dim = 0.55 + Math.random() * 0.45;
      col.set([tmp.r * dim, tmp.g * dim, tmp.b * dim], i * 3);
      size[i] = 0.7 + Math.pow(Math.random(), 3) * 3.8;
    }
    const disc = makePoints({ positions: pos, colors: col, sizes: size, opacity: 0.55 });
    group.add(disc);

    const core = new THREE.Sprite(this._fadeable(
      new THREE.SpriteMaterial({
        map: softDiscTexture('rgba(255,224,180,1)'), color: 0xffdfb0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }), 0.5));
    core.scale.set(20, 15, 1);
    group.add(core);

    // our star
    this.sunMarker = new THREE.Sprite(this._fadeable(
      new THREE.SpriteMaterial({
        map: softDiscTexture('rgba(170,205,255,1)'), color: 0xaccdff,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }), 0.95));
    const sunPos = new THREE.Vector3(Math.cos(2.95) * 55, 0.6, Math.sin(2.95) * 55);
    this.sunMarker.position.copy(sunPos);
    group.add(this.sunMarker);

    this._addAct({
      group,
      range: [18.4, 18.95, 21.95, 22.5],
      _fade: -1,
      update: (e, t) => {
        const s = smoothstep(18.7, 21.9, e);
        const d = expDolly(e, 18.7, 21.9, 26, 330);
        const el = lerp(0.10, 0.78, s);
        const az = 2.95 + s * 0.9;
        const spin = t * 0.0035;
        disc.rotation.y = spin;
        const sunNow = sunPos.clone().applyAxisAngle(UP, spin);
        this.sunMarker.position.copy(sunNow);
        const focus = sunNow.multiplyScalar(1 - smoothstep(18.7, 20.2, e));
        const camPos = new THREE.Vector3(
          focus.x + d * Math.cos(el) * Math.sin(az),
          d * Math.sin(el),
          focus.z + d * Math.cos(el) * Math.cos(az));
        const pulse = (1 + Math.sin(t * 2.2) * 0.3);
        this.sunMarker.scale.setScalar(lerp(1.2, 7.5, s) * pulse);
        this.sunMarker.material.opacity =
          this.sunMarker.material.userData.baseOpacity *
          (this._actFadeOf(group)) * (0.35 + 0.65 * smoothstep(19.4, 20.4, e));
        applyView(group, camPos, focus);
      },
    });
  }

  _actFadeOf(group) {
    const act = this.acts.find((a) => a.group === group);
    return act ? Math.max(0, act._fade) : 1;
  }

  // ------------------------------------------------------------------ act 5
  // The cosmic web: tens of thousands of galaxies strung along filaments,
  // and finally the soft boundary of everything we can see.

  _buildWebAct() {
    const group = new THREE.Group();

    // our galaxy, now a smudge of light
    const home = new THREE.Sprite(this._fadeable(
      new THREE.SpriteMaterial({
        map: softDiscTexture('rgba(220,225,245,1)'), color: 0xdfe4f8,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }), 1));
    home.scale.set(3.4, 2.1, 1);
    group.add(home);

    const andromeda = new THREE.Sprite(this._fadeable(
      new THREE.SpriteMaterial({
        map: softDiscTexture('rgba(225,215,235,1)'), color: 0xe2d8ea,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }), 0.9));
    andromeda.position.set(8.5, 2.2, -5);
    andromeda.scale.set(4.4, 2.6, 1);
    group.add(andromeda);

    // filament structure: nodes joined to near neighbours, galaxies
    // scattered along the joins and clustered at the nodes
    const nodes = [];
    let seed = 1234567;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 230; i++) {
      nodes.push(new THREE.Vector3(
        (rnd() - 0.5), (rnd() - 0.5), (rnd() - 0.5)).multiplyScalar(2)
        .normalize().multiplyScalar(Math.pow(rnd(), 0.55) * 760));
    }
    const segs = [];
    for (let i = 0; i < nodes.length; i++) {
      const dists = nodes.map((n, j) => ({ j, d: i === j ? 1e9 : nodes[i].distanceToSquared(n) }))
        .sort((a, b) => a.d - b.d);
      for (let k = 0; k < 3; k++) if (dists[k].j > i) segs.push([i, dists[k].j]);
    }

    const N = 30000;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N);
    const c = new THREE.Color();
    const p = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      if (rnd() < 0.42) {
        // cluster at a node
        const n = nodes[(rnd() * nodes.length) | 0];
        p.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(2)
          .multiplyScalar(Math.pow(rnd(), 1.6) * 26).add(n);
      } else {
        // along a filament
        const s = segs[(rnd() * segs.length) | 0];
        p.lerpVectors(nodes[s[0]], nodes[s[1]], rnd());
        p.x += (rnd() - 0.5) * 16; p.y += (rnd() - 0.5) * 16; p.z += (rnd() - 0.5) * 16;
      }
      pos.set([p.x, p.y, p.z], i * 3);
      const k = rnd();
      c.setHSL(k < 0.3 ? 0.08 + rnd() * 0.05 : 0.58 + rnd() * 0.09, 0.32, 0.5 + rnd() * 0.3);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = 1.7 + Math.pow(rnd(), 2.6) * 6.5;
    }
    group.add(makePoints({ positions: pos, colors: col, sizes: size, opacity: 0.8 }));

    // the edge of the observable
    const boundary = new THREE.Mesh(
      new THREE.SphereGeometry(940, 48, 48),
      new THREE.ShaderMaterial({
        uniforms: { uFade: { value: 1 }, uReveal: { value: 0 } },
        vertexShader: /* glsl */`
          varying vec3 vN; varying vec3 vP;
          void main() {
            vN = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vP = mv.xyz;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */`
          varying vec3 vN; varying vec3 vP;
          uniform float uFade; uniform float uReveal;
          void main() {
            float rim = pow(1.0 - abs(dot(normalize(vN), normalize(-vP))), 2.4);
            gl_FragColor = vec4(vec3(0.30, 0.40, 0.62) * rim, rim * 0.55 * uFade * uReveal);
          }`,
        transparent: true, side: THREE.BackSide, depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    boundary.material.userData.fadeUniform = boundary.material.uniforms.uFade;
    group.add(boundary);
    this._boundaryReveal = boundary.material.uniforms.uReveal;

    // and, at the centre of it all, a pulse: you are here
    this.herePulse = new THREE.Sprite(this._fadeable(
      new THREE.SpriteMaterial({
        map: softDiscTexture('rgba(160,200,255,1)'), color: 0xa8ccff,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }), 0));
    group.add(this.herePulse);

    this._addAct({
      group,
      range: [21.95, 22.5, 27.2, 27.6], // never fades out at the top
      _fade: -1,
      update: (e, t) => {
        const s = smoothstep(22.2, 26.8, e);
        const d = expDolly(e, 22.2, 26.9, 7, 1850);
        const el = lerp(0.16, 0.34, s);
        const az = 1.1 + s * 1.05;
        const camPos = new THREE.Vector3(
          d * Math.cos(el) * Math.sin(az), d * Math.sin(el), d * Math.cos(el) * Math.cos(az));
        this._boundaryReveal.value = smoothstep(25.6, 26.7, e);
        const hereVis = smoothstep(24.6, 25.8, e);
        this.herePulse.material.opacity =
          hereVis * this._actFadeOf(group) * (0.55 + Math.sin(t * 2.4) * 0.3);
        this.herePulse.scale.setScalar(d * 0.012 * (1 + Math.sin(t * 2.4) * 0.18));
        applyView(group, camPos, new THREE.Vector3(0, 0, 0));
      },
    });
  }

  // ------------------------------------------------------------------ loop

  update(e, t) {
    for (const act of this.acts) {
      const [a, b, c, d] = act.range;
      const fade = window01(e, a, b, c, d);
      this._setFade(act, fade);
      if (act.group.visible) act.update(e, t);
    }
    // gentler bloom near Earth, fuller in deep space, eased again for the
    // dense galaxy and web particle fields
    this.bloom.strength = lerp(0.35, 0.95, smoothstep(8.5, 17, e))
      - 0.35 * smoothstep(17.5, 19.5, e)
      + 0.15 * smoothstep(22.5, 24.5, e)
      - 0.2 * smoothstep(26, 26.9, e);
    this.composer.render();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
  }
}
