import * as THREE from 'three';

// Blinking red aviation obstruction beacons on skyscraper spires & roof corners.
// All beacons are drawn as ONE THREE.Points draw call with a tiny custom shader:
// - camera-facing soft glow sprites (core + halo) with distance-correct sizing
// - per-beacon blink phase (grouped per tower) driven entirely on the GPU
// - brighter, larger halos at night; small dim red lamps during the day
// CPU cost per frame: 4 uniform writes.

export class SkylineBeacons {
  /**
   * @param {THREE.Scene} scene
   * @param {{x:number,y:number,z:number,group?:number}[]} spots
   */
  constructor(scene, spots = []) {
    this.scene = scene;
    this.count = spots.length;
    if (!this.count) return;

    const pos = new Float32Array(this.count * 3);
    const phase = new Float32Array(this.count);
    spots.forEach((s, i) => {
      pos[i * 3] = s.x;
      pos[i * 3 + 1] = s.y;
      pos[i * 3 + 2] = s.z;
      // Deterministic phase per tower group so a building's lights flash together
      const g = s.group !== undefined ? s.group : i;
      const h = Math.sin(g * 127.1 + 311.7) * 43758.5453;
      phase[i] = h - Math.floor(h);
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.computeBoundingSphere();

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uNight: { value: 0 },
        uSize: { value: 4.0 },        // world-space sprite diameter (m)
        uViewportH: { value: 900 },   // drawing-buffer height (px)
        uColor: { value: new THREE.Color(0xff2a1a) }
      },
      vertexShader: /* glsl */`
        attribute float aPhase;
        uniform float uTime;
        uniform float uSize;
        uniform float uViewportH;
        uniform float uNight;
        varying float vOn;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          // ~1 Hz flash: sharp attack, short hold, quick fade (aviation style)
          float p = fract(uTime * 0.85 + aPhase);
          vOn = smoothstep(0.0, 0.04, p) * (1.0 - smoothstep(0.32, 0.48, p));
          float px = uSize * projectionMatrix[1][1] * 0.5 * uViewportH / max(-mv.z, 1.0);
          // Keep far beacons readable as a few pixels, avoid huge close-up blobs
          gl_PointSize = clamp(px * mix(0.75, 1.0, vOn), 2.5, 110.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 uColor;
        uniform float uNight;
        varying float vOn;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          if (d > 1.0) discard;
          float core = 1.0 - smoothstep(0.0, 0.22, d);
          float halo = exp(-d * d * 5.0) * mix(0.25, 0.85, uNight);
          // Lamp stays faintly visible when "off" (housing / afterglow)
          float bright = mix(0.12, 1.0, vOn);
          vec3 col = uColor * (halo + core * 1.6) + vec3(1.0, 0.75, 0.6) * core * 0.6 * vOn;
          gl_FragColor = vec4(col * bright, 1.0);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false
    });

    this.points = new THREE.Points(geo, this.material);
    this.points.renderOrder = 3;
    this.scene.add(this.points);
  }

  /**
   * @param {number} time       elapsed seconds
   * @param {number} nightFactor 0 (day) .. 1 (night)
   * @param {number} viewportH  drawing-buffer height in pixels
   */
  update(time, nightFactor, viewportH) {
    if (!this.material) return;
    const u = this.material.uniforms;
    const nf = Math.max(0, Math.min(1, nightFactor));
    u.uTime.value = time;
    u.uNight.value = nf;
    u.uSize.value = 2.2 + nf * 4.3; // small lamp by day, wide glow at night
    if (viewportH) u.uViewportH.value = viewportH;
  }
}
