import * as THREE from 'three';

// Distant low-poly coastal mountain range (Vinewood Hills style) that wraps the
// NNW–E–S horizon around Los Santos while clearing Vice Island (x in [-1360, -620],
// z in [-370, +370]), Ocean Bay bridges, Isla Perdida (-560, +860), and the SW ocean.
// - Single static mesh, ONE draw call, ~2.9k triangles, no shadows
// - Flat-shaded Lambert + scene fog => natural aerial-perspective haze that
//   automatically follows the day/night cycle and thickens in overcast/rain.

const INNER_R = 720;    // foot of the range (well past the beach / shallows)
const OUTER_R = 1080;   // back of the range
const SEGMENTS = 200;   // around the circle
const ROWS = 9;         // from foot to back
const PEAK_H = 175;     // maximum ridge height (m)

// Angle convention: a = 0 -> north (-Z), a = +90deg -> east (+X)
const ARC_START = -38;  // deg (NNW — clears Vice Island & Sandy Shores Desert)
const ARC_END = 175;    // deg (south)

function smooth(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Ridge-line noise along the arc (deterministic, layered sines + hash jitter). */
function ridge(a, t, i, k) {
  const n =
    0.55 +
    0.22 * Math.sin(a * 5.0 + 1.3) +
    0.14 * Math.sin(a * 13.0 + t * 3.0 + 0.7) +
    0.08 * Math.sin(a * 29.0 - t * 7.0 + 2.1) +
    0.10 * (hash(i, k) - 0.5);
  return Math.max(0.08, n);
}

export class DistantMountains {
  constructor(scene) {
    this.scene = scene;

    const cols = SEGMENTS + 1;
    const positions = new Float32Array(cols * (ROWS + 1) * 3);
    const colors = new Float32Array(cols * (ROWS + 1) * 3);
    const heights = new Float32Array(cols * (ROWS + 1));

    const cScrub = new THREE.Color(0x4f7d60);
    const cDry = new THREE.Color(0x6b8c6e);
    const cRock = new THREE.Color(0x6c828c);
    const cBase = new THREE.Color(0x3b6352);
    const tmp = new THREE.Color();

    for (let i = 0; i < cols; i++) {
      const deg = -180 + (i / SEGMENTS) * 360;
      const a = (deg * Math.PI) / 180;
      const sx = Math.sin(a), sz = -Math.cos(a);
      // Fade the range in/out at both ends of the arc (open ocean to the SW)
      const env = smooth(ARC_START, ARC_START + 45, deg) * (1 - smooth(ARC_END - 50, ARC_END, deg));

      for (let k = 0; k <= ROWS; k++) {
        const t = k / ROWS;
        // Radius with slight angular wobble so the foot line isn't a perfect circle
        const r = INNER_R + (OUTER_R - INNER_R) * t + Math.sin(a * 9.0 + k) * 18;
        // Cross-section profile: steep front face, peak ~40% in, sloped back face descending to sea
        const prof = t < 0.4
          ? Math.pow(t / 0.4, 0.85)
          : Math.pow(1 - (t - 0.4) / 0.6, 1.15);
        let h = PEAK_H * env * prof * ridge(a, t, i, k) - 4 * (1 - env);
        if (k === 0 || k === ROWS) h = -8; // sink both front & back feet below sea level
        const idx = i * (ROWS + 1) + k;
        heights[idx] = h;
        positions[idx * 3] = sx * r;
        positions[idx * 3 + 1] = h;
        positions[idx * 3 + 2] = sz * r;

        // Height-based colouring: green scrub foothills -> golden dry grass -> rocky crests
        const hn = Math.max(0, h) / PEAK_H;
        if (hn < 0.25) tmp.copy(cBase).lerp(cScrub, hn / 0.25);
        else if (hn < 0.6) tmp.copy(cScrub).lerp(cDry, (hn - 0.25) / 0.35);
        else tmp.copy(cDry).lerp(cRock, (hn - 0.6) / 0.4);
        const j = 0.92 + hash(i * 3.1, k * 7.7) * 0.16;
        colors[idx * 3] = tmp.r * j;
        colors[idx * 3 + 1] = tmp.g * j;
        colors[idx * 3 + 2] = tmp.b * j;
      }
    }

    // Index buffer — skip quads that are entirely flat/underwater (the open ocean gap)
    const indices = [];
    for (let i = 0; i < SEGMENTS; i++) {
      for (let k = 0; k < ROWS; k++) {
        const a = i * (ROWS + 1) + k;
        const b = (i + 1) * (ROWS + 1) + k;
        const c = b + 1;
        const d = a + 1;
        if (Math.max(heights[a], heights[b], heights[c], heights[d]) < -1.0) continue;
        indices.push(a, b, d, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    this.material = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: true,
      side: THREE.DoubleSide
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.updateMatrix();
    this.scene.add(this.mesh);
  }
}
