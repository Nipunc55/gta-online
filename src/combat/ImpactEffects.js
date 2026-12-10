import * as THREE from 'three';

// Pooled low-poly visual effects:
// - Bullet impact sparks
// - Blood splatter droplets
// - Bullet tracer streaks
// - Tire drift / engine damage smoke puffs
// - Vehicle explosion fireballs

export class ImpactEffects {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.tracers = [];

    this.cubeGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    this.smokeGeo = new THREE.DodecahedronGeometry(0.28, 0);

    this.sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd24c });
    this.bloodMat = new THREE.MeshBasicMaterial({ color: 0xc01818 });
    this.fireMat = new THREE.MeshBasicMaterial({ color: 0xff5511 });
    this.trailFireMat = new THREE.MeshBasicMaterial({ color: 0xffaa22 });

    this.shockwaveGeo = new THREE.RingGeometry(0.3, 0.75, 24);
    this.scorchGeo = new THREE.CircleGeometry(2.5, 16);
    this.customEffects = [];
  }

  _spawnBurst(pos, count, mat, speedMin, speedMax, life, scale = 1, gravity = -18) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.cubeGeo, mat);
      m.position.copy(pos);
      m.scale.setScalar(scale * (0.7 + Math.random() * 0.6));
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.65;
      const vel = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * spd,
        Math.cos(phi) * spd * 0.9 + 1.2,
        Math.sin(phi) * Math.sin(theta) * spd
      );
      this.scene.add(m);
      this.particles.push({ mesh: m, vel, life, maxLife: life, gravity, grow: 0 });
    }
  }

  createImpactSparks(position) {
    this._spawnBurst(position, 9, this.sparkMat, 2.5, 7.5, 0.32, 0.85, -18);
  }

  createBloodSplatter(position) {
    this._spawnBurst(position, 8, this.bloodMat, 1.5, 5.0, 0.36, 1.0, -16);
  }

  createTireSmoke(position) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xd0d4dc,
      transparent: true,
      opacity: 0.42
    });
    const m = new THREE.Mesh(this.smokeGeo, mat);
    m.position.copy(position);
    m.position.x += (Math.random() - 0.5) * 0.35;
    m.position.z += (Math.random() - 0.5) * 0.35;
    this.scene.add(m);
    this.particles.push({
      mesh: m,
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.9 + Math.random() * 0.6, (Math.random() - 0.5) * 0.7),
      life: 0.65,
      maxLife: 0.65,
      gravity: 0.5,
      grow: 2.2,
      fadeMat: mat
    });
  }

  spawnExplosion(position) {
    const origin = position.clone().add(new THREE.Vector3(0, 0.8, 0));
    this._spawnBurst(origin, 28, this.fireMat, 5, 16, 0.75, 2.6, -12);
    this._spawnBurst(origin, 18, this.sparkMat, 6, 18, 0.65, 1.8, -14);
    for (let i = 0; i < 10; i++) {
      this.createTireSmoke(origin.clone().add(new THREE.Vector3(
        (Math.random() - 0.5) * 2.2,
        Math.random() * 1.5,
        (Math.random() - 0.5) * 2.2
      )));
    }
  }

  spawnTracer(start, end) {
    const pts = [start.clone(), end.clone()];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: 0xffe885,
      transparent: true,
      opacity: 0.85
    });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, geo, mat, life: 0.065 });
  }

  createRocketTrailFire(position, backwardDir) {
    const m = new THREE.Mesh(this.cubeGeo, this.trailFireMat);
    m.position.copy(position);
    m.position.x += (Math.random() - 0.5) * 0.12;
    m.position.y += (Math.random() - 0.5) * 0.12;
    m.position.z += (Math.random() - 0.5) * 0.12;
    m.scale.setScalar(0.75 + Math.random() * 0.45);
    const spd = 6.0 + Math.random() * 4.0;
    const vel = backwardDir.clone().multiplyScalar(spd);
    vel.x += (Math.random() - 0.5) * 1.5;
    vel.y += (Math.random() - 0.5) * 1.5;
    vel.z += (Math.random() - 0.5) * 1.5;
    this.scene.add(m);
    this.particles.push({
      mesh: m,
      vel,
      life: 0.12,
      maxLife: 0.12,
      gravity: -3,
      grow: -1.2
    });
  }

  createRocketSmokePuff(position) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x999ba3,
      transparent: true,
      opacity: 0.48
    });
    const m = new THREE.Mesh(this.smokeGeo, mat);
    m.position.copy(position);
    m.position.x += (Math.random() - 0.5) * 0.18;
    m.position.y += (Math.random() - 0.5) * 0.18;
    m.position.z += (Math.random() - 0.5) * 0.18;
    m.scale.setScalar(0.65 + Math.random() * 0.35);
    this.scene.add(m);
    this.particles.push({
      mesh: m,
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.5),
      life: 0.72,
      maxLife: 0.72,
      gravity: 0.2,
      grow: 2.8,
      fadeMat: mat
    });
  }

  spawnRocketExplosion(position) {
    const origin = position.clone().add(new THREE.Vector3(0, 0.6, 0));

    // 1. Violent fireball burst (orange/red high-speed flame cubes)
    this._spawnBurst(origin, 46, this.fireMat, 7, 26, 0.95, 3.2, -10);

    // 2. High-speed golden sparks spraying outward
    this._spawnBurst(origin, 32, this.sparkMat, 10, 30, 0.78, 1.9, -15);

    // 3. Dense billowing dark smoke cloud
    for (let i = 0; i < 16; i++) {
      const smokeMat = new THREE.MeshBasicMaterial({
        color: 0x4a4d52,
        transparent: true,
        opacity: 0.55
      });
      const sm = new THREE.Mesh(this.smokeGeo, smokeMat);
      sm.position.copy(origin).add(new THREE.Vector3(
        (Math.random() - 0.5) * 2.8,
        Math.random() * 2.0,
        (Math.random() - 0.5) * 2.8
      ));
      sm.scale.setScalar(1.2 + Math.random() * 0.9);
      this.scene.add(sm);
      this.particles.push({
        mesh: sm,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 3.5,
          1.8 + Math.random() * 2.2,
          (Math.random() - 0.5) * 3.5
        ),
        life: 1.1,
        maxLife: 1.1,
        gravity: 0.4,
        grow: 3.4,
        fadeMat: smokeMat
      });
    }

    // 4. Expanding fiery shockwave ring
    const swMat = new THREE.MeshBasicMaterial({
      color: 0xff8811,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const shockwave = new THREE.Mesh(this.shockwaveGeo, swMat);
    shockwave.position.copy(position).add(new THREE.Vector3(0, 0.15, 0));
    shockwave.rotation.x = -Math.PI / 2;
    this.scene.add(shockwave);
    this.customEffects.push({
      mesh: shockwave,
      mat: swMat,
      type: 'shockwave',
      life: 0.38,
      maxLife: 0.38,
      expandRate: 26.0
    });

    // 5. Blinding explosion flash light
    const flash = new THREE.PointLight(0xff7722, 14, 36);
    flash.position.copy(origin);
    this.scene.add(flash);
    this.customEffects.push({
      light: flash,
      type: 'flashLight',
      life: 0.32,
      maxLife: 0.32
    });

    // 6. Ground blast scorch decal
    const scorchMat = new THREE.MeshBasicMaterial({
      color: 0x111215,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    });
    const scorch = new THREE.Mesh(this.scorchGeo, scorchMat);
    scorch.position.copy(position);
    scorch.position.y += 0.02;
    scorch.rotation.x = -Math.PI / 2;
    this.scene.add(scorch);
    this.customEffects.push({
      mesh: scorch,
      mat: scorchMat,
      type: 'scorch',
      life: 14.0,
      maxLife: 14.0
    });
  }

  /**
   * Massive multi-stage aircraft crash explosion scaled by sizeClass ('LIGHT' | 'MEDIUM' | 'HEAVY').
   * Works both at ground level and mid-air against skyscrapers.
   */
  spawnAircraftExplosion(position, sizeClass = 'MEDIUM') {
    const scale = sizeClass === 'HEAVY' ? 1.65 : (sizeClass === 'LIGHT' ? 0.95 : 1.25);
    const origin = position.clone().add(new THREE.Vector3(0, 1.0, 0));

    // 1. Multi-cluster giant fireball bursts (core + offset wing/fuselage blasts)
    const clusters = sizeClass === 'HEAVY' ? 5 : 3;
    for (let c = 0; c < clusters; c++) {
      const offset = c === 0
        ? new THREE.Vector3(0, 0, 0)
        : new THREE.Vector3(
            (Math.random() - 0.5) * 7.5 * scale,
            (Math.random() - 0.3) * 4.5 * scale,
            (Math.random() - 0.5) * 7.5 * scale
          );
      const center = origin.clone().add(offset);
      this._spawnBurst(center, Math.round(32 * scale), this.fireMat, 9 * scale, 30 * scale, 1.15, 4.2 * scale, -9);
      this._spawnBurst(center, Math.round(22 * scale), this.trailFireMat, 6 * scale, 22 * scale, 0.95, 3.4 * scale, -6);
    }

    // 2. High-velocity golden sparks & flaming airframe debris
    this._spawnBurst(origin, Math.round(48 * scale), this.sparkMat, 14 * scale, 38 * scale, 1.05, 2.4 * scale, -15);
    const debrisMat = new THREE.MeshBasicMaterial({ color: 0x22252a });
    this._spawnBurst(origin, Math.round(24 * scale), debrisMat, 10 * scale, 28 * scale, 1.4, 2.8 * scale, -22);

    // 3. Massive billowing dark smoke plume rising into the sky
    const smokeCount = Math.round(26 * scale);
    for (let i = 0; i < smokeCount; i++) {
      const shade = i % 3 === 0 ? 0x26282c : 0x3f434a;
      const smokeMat = new THREE.MeshBasicMaterial({
        color: shade,
        transparent: true,
        opacity: 0.68
      });
      const sm = new THREE.Mesh(this.smokeGeo, smokeMat);
      sm.position.copy(origin).add(new THREE.Vector3(
        (Math.random() - 0.5) * 6.0 * scale,
        (Math.random() - 0.2) * 4.5 * scale,
        (Math.random() - 0.5) * 6.0 * scale
      ));
      sm.scale.setScalar((2.0 + Math.random() * 1.8) * scale);
      this.scene.add(sm);
      this.particles.push({
        mesh: sm,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 6.5 * scale,
          3.2 + Math.random() * 4.2 * scale,
          (Math.random() - 0.5) * 6.5 * scale
        ),
        life: 2.1 + Math.random() * 0.7,
        maxLife: 2.8,
        gravity: 0.6,
        grow: 4.8 * scale,
        fadeMat: smokeMat
      });
    }

    // 4. Dual expanding shockwave rings (horizontal + tilted vertical blast wave for skyscraper crashes)
    for (let r = 0; r < 2; r++) {
      const swMat = new THREE.MeshBasicMaterial({
        color: r === 0 ? 0xff7711 : 0xffe4aa,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const shockwave = new THREE.Mesh(this.shockwaveGeo, swMat);
      shockwave.position.copy(origin);
      if (r === 0) {
        shockwave.rotation.x = -Math.PI / 2;
      } else {
        shockwave.rotation.y = Math.random() * Math.PI;
        shockwave.rotation.x = 0.25;
      }
      this.scene.add(shockwave);
      this.customEffects.push({
        mesh: shockwave,
        mat: swMat,
        type: 'shockwave',
        life: 0.55,
        maxLife: 0.55,
        expandRate: (r === 0 ? 48.0 : 38.0) * scale
      });
    }

    // 5. High-intensity blinding explosion flash light
    const flash = new THREE.PointLight(0xff7722, 28 * scale, 75 * scale);
    flash.position.copy(origin);
    this.scene.add(flash);
    this.customEffects.push({
      light: flash,
      type: 'flashLight',
      life: 0.52,
      maxLife: 0.52,
      peakIntensity: 28 * scale
    });

    // 6. Ground blast scorch decal (only when crashing near ground level)
    if (position.y < 3.5) {
      const scorchMat = new THREE.MeshBasicMaterial({
        color: 0x111215,
        transparent: true,
        opacity: 0.8,
        depthWrite: false
      });
      const scorch = new THREE.Mesh(this.scorchGeo, scorchMat);
      scorch.position.set(position.x, Math.max(0.03, position.y + 0.03), position.z);
      scorch.scale.setScalar(2.4 * scale);
      scorch.rotation.x = -Math.PI / 2;
      this.scene.add(scorch);
      this.customEffects.push({
        mesh: scorch,
        mat: scorchMat,
        type: 'scorch',
        life: 18.0,
        maxLife: 18.0
      });
    }
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        if (p.fadeMat) p.fadeMat.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y += p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.grow) {
        p.mesh.scale.addScalar(p.grow * dt);
      }
      if (p.fadeMat) {
        p.fadeMat.opacity = (p.life / p.maxLife) * 0.42;
      }
    }

    for (let i = this.customEffects.length - 1; i >= 0; i--) {
      const ce = this.customEffects[i];
      ce.life -= dt;
      if (ce.life <= 0) {
        if (ce.type === 'shockwave' || ce.type === 'scorch') {
          this.scene.remove(ce.mesh);
          ce.mat.dispose();
        } else if (ce.type === 'flashLight') {
          this.scene.remove(ce.light);
        }
        this.customEffects.splice(i, 1);
        continue;
      }

      if (ce.type === 'shockwave') {
        ce.mesh.scale.addScalar(ce.expandRate * dt);
        ce.mat.opacity = (ce.life / ce.maxLife) * 0.9;
      } else if (ce.type === 'flashLight') {
        ce.light.intensity = (ce.life / ce.maxLife) * (ce.peakIntensity || 14);
      } else if (ce.type === 'scorch') {
        // Scorch stays dark for most of its life, fading only in the final 3 seconds
        if (ce.life < 3.0) {
          ce.mat.opacity = (ce.life / 3.0) * 0.72;
        }
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.geo.dispose();
        tr.mat.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.mat.opacity = tr.life / 0.065;
      }
    }
  }
}
