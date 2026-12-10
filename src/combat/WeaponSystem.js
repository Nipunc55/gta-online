import * as THREE from 'three';

// 5-weapon GTA arsenal with magazine capacity, reserve ammo, reload ([R]),
// spread & camera recoil, bullet tracers, and occluded raycasting against
// buildings, NPCs (with headshot bonus), and vehicles.

export class WeaponSystem {
  constructor(scene, camera, cameraController, player, colliders, audio, effects, pedestrians, police, traffic) {
    this.scene = scene;
    this.camera = camera;
    this.cameraController = cameraController;
    this.player = player;
    this.colliders = colliders;
    this.audio = audio;
    this.effects = effects;
    this.pedestrians = pedestrians;
    this.police = police;
    this.traffic = traffic;
    this.network = null;
    this.remotePlayers = null;
    this.train = null;

    this.weapons = [
      {
        id: 'fists',
        name: 'UNARMED',
        icon: '👊',
        damage: 34,
        range: 2.3,
        fireRate: 0.42,
        spread: 0,
        pellets: 1,
        recoil: 0,
        magSize: Infinity,
        clip: Infinity,
        reserve: Infinity,
        reloadTime: 0,
        isAuto: false
      },
      {
        id: 'pistol',
        name: 'COMBAT PISTOL',
        icon: '🔫',
        damage: 38,
        range: 95,
        fireRate: 0.22,
        spread: 0.012,
        pellets: 1,
        recoil: 0.016,
        magSize: 12,
        clip: 12,
        reserve: 120,
        reloadTime: 1.1,
        isAuto: false
      },
      {
        id: 'smg',
        name: 'MICRO SMG',
        icon: '⚡',
        damage: 24,
        range: 80,
        fireRate: 0.095,
        spread: 0.028,
        pellets: 1,
        recoil: 0.011,
        magSize: 30,
        clip: 30,
        reserve: 240,
        reloadTime: 1.35,
        isAuto: true
      },
      {
        id: 'shotgun',
        name: 'PUMP SHOTGUN',
        icon: '💥',
        damage: 18,
        range: 42,
        fireRate: 0.78,
        spread: 0.068,
        pellets: 7,
        recoil: 0.045,
        magSize: 8,
        clip: 8,
        reserve: 64,
        reloadTime: 1.6,
        isAuto: false
      },
      {
        id: 'rifle',
        name: 'CARBINE RIFLE',
        icon: '🎯',
        damage: 34,
        range: 135,
        fireRate: 0.11,
        spread: 0.015,
        pellets: 1,
        recoil: 0.015,
        magSize: 30,
        clip: 30,
        reserve: 270,
        reloadTime: 1.5,
        isAuto: true
      },
      {
        id: 'rpg',
        name: 'RPG-7 LAUNCHER',
        icon: '🚀',
        damage: 280,
        range: 240,
        fireRate: 1.4,
        spread: 0.003,
        pellets: 1,
        recoil: 0.08,
        magSize: 1,
        clip: 1,
        reserve: 18,
        reloadTime: 2.3,
        isAuto: false
      }
    ];

    this.currentIndex = 1; // Combat Pistol by default
    this.cooldown = 0;
    this.reloadTimer = 0;
    this.isReloading = false;
    this.activeRockets = [];
    this.rpgLoadedWarhead = null;

    this.weaponMeshes = {};
    this.buildWeaponMeshes();
    this.equipWeapon(1);

    this.muzzleLight = new THREE.PointLight(0xffaa33, 0, 7);
    this.scene.add(this.muzzleLight);
    this.muzzleTimer = 0;
  }

  buildWeaponMeshes() {
    const gunMetal = new THREE.MeshStandardMaterial({ color: 0x22262b, metalness: 0.8, roughness: 0.3 });
    const darkGrip = new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.85 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6e4225, roughness: 0.7 });

    // Local -Z is forward out of the hand
    const pistol = new THREE.Group();
    const pSlide = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.08, 0.26), gunMetal);
    pSlide.position.set(0, 0.04, -0.10);
    const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.07), darkGrip);
    pGrip.position.set(0, -0.04, -0.02);
    pGrip.rotation.x = -0.2;
    pistol.add(pSlide, pGrip);
    this.weaponMeshes.pistol = pistol;

    const smg = new THREE.Group();
    const sBody = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.10, 0.34), gunMetal);
    sBody.position.set(0, 0.04, -0.12);
    const sMag = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.20, 0.06), darkGrip);
    sMag.position.set(0, -0.09, -0.12);
    smg.add(sBody, sMag);
    this.weaponMeshes.smg = smg;

    const shotgun = new THREE.Group();
    const shBarrel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.68), gunMetal);
    shBarrel.position.set(0, 0.04, -0.28);
    const shPump = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.065, 0.22), woodMat);
    shPump.position.set(0, 0.01, -0.32);
    const shStock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.22), woodMat);
    shStock.position.set(0, -0.01, 0.04);
    shotgun.add(shBarrel, shPump, shStock);
    this.weaponMeshes.shotgun = shotgun;

    const rifle = new THREE.Group();
    const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.10, 0.62), gunMetal);
    rBody.position.set(0, 0.04, -0.24);
    const rMag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.18, 0.075), darkGrip);
    rMag.position.set(0, -0.08, -0.20);
    rMag.rotation.x = 0.2;
    const rStock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.10, 0.20), darkGrip);
    rStock.position.set(0, 0.02, 0.05);
    rifle.add(rBody, rMag, rStock);
    this.weaponMeshes.rifle = rifle;

    const rpg = new THREE.Group();
    const rpgTubeGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.94, 8);
    rpgTubeGeo.rotateX(Math.PI / 2);
    const rpgTube = new THREE.Mesh(rpgTubeGeo, new THREE.MeshStandardMaterial({ color: 0x2b3824, roughness: 0.6 }));
    rpgTube.position.set(0, 0.04, -0.05);

    const heatShieldGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.32, 8);
    heatShieldGeo.rotateX(Math.PI / 2);
    const heatShield = new THREE.Mesh(heatShieldGeo, woodMat);
    heatShield.position.set(0, 0.04, -0.10);

    const exhaustGeo = new THREE.CylinderGeometry(0.046, 0.082, 0.16, 8);
    exhaustGeo.rotateX(Math.PI / 2);
    const exhaust = new THREE.Mesh(exhaustGeo, gunMetal);
    exhaust.position.set(0, 0.04, 0.44);

    const rGrip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.15, 0.07), darkGrip);
    rGrip.position.set(0, -0.07, -0.06);
    rGrip.rotation.x = -0.18;

    const fGrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.055), darkGrip);
    fGrip.position.set(0, -0.05, -0.28);

    const scopeMount = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.14), darkGrip);
    scopeMount.position.set(-0.06, 0.08, -0.12);

    const muzzleRingGeo = new THREE.CylinderGeometry(0.054, 0.054, 0.06, 8);
    muzzleRingGeo.rotateX(Math.PI / 2);
    const muzzleRing = new THREE.Mesh(muzzleRingGeo, gunMetal);
    muzzleRing.position.set(0, 0.04, -0.52);

    const warhead = new THREE.Group();
    warhead.name = 'rpgWarhead';
    const warheadMat = new THREE.MeshStandardMaterial({ color: 0x3d4f2e, roughness: 0.5 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xb5892b, metalness: 0.6, roughness: 0.3 });

    const coneGeo = new THREE.ConeGeometry(0.078, 0.20, 8);
    coneGeo.rotateX(-Math.PI / 2);
    const nose = new THREE.Mesh(coneGeo, warheadMat);
    nose.position.set(0, 0.04, -0.74);

    const bodyGeo = new THREE.CylinderGeometry(0.078, 0.078, 0.16, 8);
    bodyGeo.rotateX(Math.PI / 2);
    const body = new THREE.Mesh(bodyGeo, warheadMat);
    body.position.set(0, 0.04, -0.58);

    const pinGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.10, 6);
    pinGeo.rotateX(Math.PI / 2);
    const pin = new THREE.Mesh(pinGeo, tipMat);
    pin.position.set(0, 0.04, -0.86);

    warhead.add(nose, body, pin);
    rpg.add(rpgTube, heatShield, exhaust, rGrip, fGrip, scopeMount, muzzleRing, warhead);
    this.rpgLoadedWarhead = warhead;
    this.weaponMeshes.rpg = rpg;

    Object.values(this.weaponMeshes).forEach((m) => {
      m.visible = false;
      this.player.weaponSocket.add(m);
    });
  }

  setMultiplayer(network, remotePlayers) {
    this.network = network;
    this.remotePlayers = remotePlayers;

    if (this.network && this.network.events) {
      this.network.events.on('net:rpg_fire', ({ data }) => {
        this.spawnRemoteRocket(
          new THREE.Vector3(data.ox, data.oy, data.oz),
          new THREE.Vector3(data.dx, data.dy, data.dz)
        );
      });
      this.network.events.on('net:rpg_explode', ({ data }) => {
        const center = new THREE.Vector3(data.x, data.y, data.z);
        if (this.effects) {
          this.effects.spawnRocketExplosion(center);
        }
        if (this.audio) {
          this.audio.play('rocketExplosion', 0.85);
        }
        if (this.cameraController) {
          const dp = this.player.position.distanceTo(center);
          const shake = Math.max(0.2, (1 - Math.min(dp, 40) / 40) * 1.3);
          this.cameraController.addShake(shake);
        }
      });
    }
  }

  setTrain(train) {
    this.train = train;
  }

  equipWeapon(index) {
    if (index < 0 || index >= this.weapons.length) return;
    this.currentIndex = index;
    this.isReloading = false;
    this.reloadTimer = 0;
    const w = this.weapons[index];
    Object.keys(this.weaponMeshes).forEach((k) => {
      this.weaponMeshes[k].visible = k === w.id;
    });
    if (this.rpgLoadedWarhead) {
      this.rpgLoadedWarhead.visible = w.id === 'rpg' ? w.clip > 0 : true;
    }
  }

  getCurrentWeapon() {
    return this.weapons[this.currentIndex];
  }

  refillAllAmmo() {
    for (const w of this.weapons) {
      if (w.magSize !== Infinity) {
        w.clip = w.magSize;
        w.reserve = w.id === 'rpg' ? 18 : w.magSize * 10;
      }
    }
    if (this.rpgLoadedWarhead) this.rpgLoadedWarhead.visible = true;
  }

  startReload() {
    const w = this.getCurrentWeapon();
    if (w.magSize === Infinity || this.isReloading) return;
    if (w.clip >= w.magSize || w.reserve <= 0) return;
    this.isReloading = true;
    this.reloadTimer = w.reloadTime;
    if (this.audio) this.audio.play('reload', 0.9);
  }

  update(dt, input, allCars = []) {
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) this.muzzleLight.intensity = 0;
    }

    if (this.isReloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const w = this.getCurrentWeapon();
        const needed = w.magSize - w.clip;
        const take = Math.min(needed, w.reserve);
        w.clip += take;
        w.reserve -= take;
        this.isReloading = false;
        if (w.id === 'rpg' && this.rpgLoadedWarhead && w.clip > 0) {
          this.rpgLoadedWarhead.visible = true;
        }
      }
    }

    // Step all active rocket projectiles (local & synced remote)
    this.updateRockets(dt, allCars);

    if (this.player.inVehicle || !this.player.isAlive) {
      this.player.isAiming = false;
      this.player.isFiring = false;
      return;
    }

    // Hotkeys 1..6 & scroll wheel
    if (input.wasKeyJustPressed('Digit1')) this.equipWeapon(0);
    if (input.wasKeyJustPressed('Digit2')) this.equipWeapon(1);
    if (input.wasKeyJustPressed('Digit3')) this.equipWeapon(2);
    if (input.wasKeyJustPressed('Digit4')) this.equipWeapon(3);
    if (input.wasKeyJustPressed('Digit5')) this.equipWeapon(4);
    if (input.wasKeyJustPressed('Digit6')) this.equipWeapon(5);
    if (input.wasKeyJustPressed('KeyR')) this.startReload();

    const wheel = input.consumeWheelDelta();
    if (wheel !== 0) {
      const next = (this.currentIndex + wheel + this.weapons.length) % this.weapons.length;
      this.equipWeapon(next);
    }

    const wep = this.getCurrentWeapon();
    const rightClick = input.isMouseButtonDown(2);
    const leftDown = input.isMouseButtonDown(0);
    const leftJust = input.wasMouseJustPressed(0);

    this.player.isAiming = rightClick && wep.id !== 'fists';
    const wantFire = wep.isAuto ? leftDown : leftJust;
    this.player.isFiring = leftDown && wep.id !== 'fists' && !this.isReloading;

    if (wantFire && this.cooldown <= 0 && !this.isReloading) {
      this.fire(wep, allCars);
      this.cooldown = wep.fireRate;
    }
  }

  fire(wep, allCars) {
    if (wep.id === 'fists') {
      this.player.triggerPunch();
      if (this.audio) this.audio.play('punch', 0.9);
      this.performMeleeHit(wep);
      return;
    }

    if (wep.id === 'rpg') {
      this.fireRPG(wep, allCars);
      return;
    }

    if (wep.clip <= 0) {
      if (wep.reserve > 0) {
        this.startReload();
      } else if (this.audio) {
        this.audio.play('empty', 0.8);
      }
      return;
    }

    wep.clip--;
    if (wep.clip === 0 && wep.reserve > 0) {
      // Auto-reload when magazine empties
      setTimeout(() => this.startReload(), 160);
    }

    if (this.audio) this.audio.play('gunshot', 1.0, wep.isAuto);

    // Muzzle flash at weapon barrel tip
    const muzzleWorld = new THREE.Vector3();
    const currMesh = this.weaponMeshes[wep.id];
    if (currMesh) {
      const barrelLengths = { pistol: 0.23, smg: 0.29, shotgun: 0.62, rifle: 0.55 };
      const fwdOffset = barrelLengths[wep.id] || 0.24;
      const localMuzzle = new THREE.Vector3(0, 0.04, -fwdOffset);
      currMesh.localToWorld(localMuzzle);
      muzzleWorld.copy(localMuzzle);
    } else {
      this.player.weaponSocket.getWorldPosition(muzzleWorld);
    }
    this.muzzleLight.position.copy(muzzleWorld);
    this.muzzleLight.intensity = 4.5;
    this.muzzleTimer = 0.055;

    // Alert nearby pedestrians and police (gentle crime buildup per shot so single shots don't instant-dispatch cops)
    if (this.pedestrians) this.pedestrians.alertGunshot(this.player.position, 42);
    if (this.traffic) this.traffic.alertGunshot(this.player.position, 42);
    if (this.police) this.police.addCrime(0.3);

    // Camera recoil kick
    if (this.cameraController && wep.recoil > 0) {
      this.cameraController.addRecoil(wep.recoil, (Math.random() - 0.5) * wep.recoil * 0.7);
      this.cameraController.addShake(wep.id === 'shotgun' ? 0.25 : 0.08);
    }

    // Fire pellet(s) from camera center with spread cone
    const camPos = this.camera.position;
    const baseDir = new THREE.Vector3();
    this.camera.getWorldDirection(baseDir);

    let confirmedHit = false;
    for (let p = 0; p < wep.pellets; p++) {
      const dir = baseDir.clone();
      if (wep.spread > 0) {
        dir.x += (Math.random() - 0.5) * wep.spread;
        dir.y += (Math.random() - 0.5) * wep.spread;
        dir.z += (Math.random() - 0.5) * wep.spread;
        dir.normalize();
      }
      if (this.castBulletRay(camPos, dir, muzzleWorld, wep.range, wep.damage, allCars, wep)) {
        confirmedHit = true;
      }
    }

    if (confirmedHit) {
      this.triggerHitMarkerUI();
      if (this.audio) this.audio.play('hit', 0.8);
    }
  }

  fireRPG(wep, allCars) {
    if (wep.clip <= 0) {
      if (wep.reserve > 0) {
        this.startReload();
      } else if (this.audio) {
        this.audio.play('empty', 0.8);
      }
      return;
    }

    wep.clip--;
    if (this.rpgLoadedWarhead) this.rpgLoadedWarhead.visible = false;

    if (wep.clip === 0 && wep.reserve > 0) {
      setTimeout(() => this.startReload(), 220);
    }

    if (this.audio) this.audio.play('rocketLaunch', 1.1);

    // Muzzle flash at weapon front & backblast smoke/sparks out the rear
    const muzzleWorld = new THREE.Vector3();
    const exhaustWorld = new THREE.Vector3();
    const currMesh = this.weaponMeshes.rpg;
    if (currMesh) {
      currMesh.localToWorld(muzzleWorld.set(0, 0.04, -0.65));
      currMesh.localToWorld(exhaustWorld.set(0, 0.04, 0.44));
    } else {
      this.player.weaponSocket.getWorldPosition(muzzleWorld);
      exhaustWorld.copy(muzzleWorld);
    }

    this.muzzleLight.position.copy(muzzleWorld);
    this.muzzleLight.intensity = 6.0;
    this.muzzleTimer = 0.09;

    // Rear backblast smoke and flame
    if (this.effects) {
      const rearDir = muzzleWorld.clone().sub(exhaustWorld).normalize().negate();
      this.effects.createRocketTrailFire(exhaustWorld, rearDir);
      this.effects.createRocketSmokePuff(exhaustWorld);
      this.effects.createImpactSparks(exhaustWorld);
    }

    // Heavy camera recoil & shake
    if (this.cameraController) {
      this.cameraController.addRecoil(0.08, (Math.random() - 0.5) * 0.025);
      this.cameraController.addShake(0.5);
    }

    // Alert nearby NPCs & Police
    if (this.pedestrians) this.pedestrians.alertGunshot(this.player.position, 65);
    if (this.traffic) this.traffic.alertGunshot(this.player.position, 65);
    if (this.police) this.police.addCrime(0.9);

    // Aim calculation: aim from camera crosshair into world
    const camPos = this.camera.position;
    const baseDir = new THREE.Vector3();
    this.camera.getWorldDirection(baseDir);

    let targetPt = null;
    if (this.colliders) {
      const hit = this.colliders.raycast(camPos.x, camPos.y, camPos.z, baseDir.x, baseDir.y, baseDir.z, 220);
      if (hit) {
        targetPt = new THREE.Vector3(
          camPos.x + baseDir.x * hit.t,
          camPos.y + baseDir.y * hit.t,
          camPos.z + baseDir.z * hit.t
        );
      }
    }
    if (!targetPt) {
      targetPt = camPos.clone().addScaledVector(baseDir, 160);
    }

    let flightDir = targetPt.clone().sub(muzzleWorld).normalize();
    if (flightDir.dot(baseDir) < 0.4) {
      flightDir.copy(baseDir);
    }

    if (wep.spread > 0) {
      flightDir.x += (Math.random() - 0.5) * wep.spread;
      flightDir.y += (Math.random() - 0.5) * wep.spread;
      flightDir.z += (Math.random() - 0.5) * wep.spread;
      flightDir.normalize();
    }

    // Spawn 3D Rocket Projectile
    const rocket = this.createRocketMesh();
    rocket.group.position.copy(muzzleWorld);
    rocket.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), flightDir);
    this.scene.add(rocket.group);

    this.activeRockets.push({
      mesh: rocket.group,
      flame: rocket.flame,
      light: rocket.light,
      pos: muzzleWorld.clone(),
      dir: flightDir.clone(),
      speed: 76.0,
      distTraveled: 0,
      maxDist: wep.range,
      damage: wep.damage,
      life: 3.8
    });

    if (this.network) {
      const r2 = (n) => Math.round(n * 100) / 100;
      this.network.broadcastEvent('rpg_fire', {
        ox: r2(muzzleWorld.x),
        oy: r2(muzzleWorld.y),
        oz: r2(muzzleWorld.z),
        dx: r2(flightDir.x),
        dy: r2(flightDir.y),
        dz: r2(flightDir.z)
      });
    }
  }

  createRocketMesh() {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3d4f2e, roughness: 0.5 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xb5892b, metalness: 0.6, roughness: 0.3 });
    const finMat = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.7 });

    const cylGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.52, 8);
    cylGeo.rotateX(Math.PI / 2);
    const cyl = new THREE.Mesh(cylGeo, bodyMat);
    cyl.position.set(0, 0, -0.26);

    const coneGeo = new THREE.ConeGeometry(0.075, 0.18, 8);
    coneGeo.rotateX(-Math.PI / 2);
    const cone = new THREE.Mesh(coneGeo, bodyMat);
    cone.position.set(0, 0, -0.61);

    const pinGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.10, 6);
    pinGeo.rotateX(Math.PI / 2);
    const pin = new THREE.Mesh(pinGeo, tipMat);
    pin.position.set(0, 0, -0.73);

    const fin1 = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.012, 0.10), finMat);
    fin1.position.set(0, 0, -0.06);
    const fin2 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.20, 0.10), finMat);
    fin2.position.set(0, 0, -0.06);

    const flameGeo = new THREE.ConeGeometry(0.052, 0.26, 6);
    flameGeo.rotateX(Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffaa22 });
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(0, 0, 0.13);

    const light = new THREE.PointLight(0xff7711, 4.8, 15);
    light.position.set(0, 0, 0);

    group.add(cyl, cone, pin, fin1, fin2, flame, light);
    return { group, flame, light };
  }

  spawnRemoteRocket(origin, dir) {
    const rocket = this.createRocketMesh();
    rocket.group.position.copy(origin);
    rocket.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    this.scene.add(rocket.group);

    if (this.audio) this.audio.play('rocketLaunch', 0.85);

    this.activeRockets.push({
      mesh: rocket.group,
      flame: rocket.flame,
      light: rocket.light,
      pos: origin.clone(),
      dir: dir.clone(),
      speed: 76.0,
      distTraveled: 0,
      maxDist: 240,
      damage: 280,
      life: 3.8,
      isRemote: true
    });
  }

  updateRockets(dt, allCars) {
    for (let i = this.activeRockets.length - 1; i >= 0; i--) {
      const r = this.activeRockets[i];
      r.life -= dt;

      // Tail smoke & fire trail
      const tailPos = r.pos.clone().sub(r.dir.clone().multiplyScalar(0.35));
      const tailDir = r.dir.clone().negate();
      if (this.effects) {
        this.effects.createRocketTrailFire(tailPos, tailDir);
        this.effects.createRocketSmokePuff(tailPos);
      }

      // Visual spin & light jitter
      r.mesh.rotateZ(20 * dt);
      if (r.flame) {
        const s = 0.85 + Math.random() * 0.4;
        r.flame.scale.set(s, s, 0.9 + Math.random() * 0.45);
      }
      if (r.light) {
        r.light.intensity = 4.2 + Math.random() * 2.2;
      }

      const stepDist = r.speed * dt;
      const nextPos = r.pos.clone().addScaledVector(r.dir, stepDist);

      // Collision detection sweep
      let hit = null;
      let hitPos = null;

      // 1. World geometry
      if (this.colliders) {
        const wHit = this.colliders.raycast(r.pos.x, r.pos.y, r.pos.z, r.dir.x, r.dir.y, r.dir.z, stepDist);
        if (wHit) {
          hit = 'world';
          hitPos = new THREE.Vector3(
            r.pos.x + r.dir.x * wHit.t,
            r.pos.y + r.dir.y * wHit.t,
            r.pos.z + r.dir.z * wHit.t
          );
        }
      }

      // 2. Ground plane
      if (!hit && nextPos.y <= 0.05 && r.dir.y < 0) {
        hit = 'ground';
        hitPos = nextPos.clone();
        hitPos.y = 0.02;
      }

      // 3. Vehicles
      if (!hit && allCars) {
        for (let c = 0; c < allCars.length; c++) {
          const car = allCars[c];
          if (car.driver === 'player' && r.distTraveled < 4.0) continue;
          const dx = nextPos.x - car.position.x;
          const dy = nextPos.y - (car.position.y + 0.7);
          const dz = nextPos.z - car.position.z;
          if (Math.abs(dx) < car.halfW * 1.25 && Math.abs(dz) < car.halfL * 1.15 && Math.abs(dy) < 1.1) {
            hit = 'car';
            hitPos = nextPos.clone();
            break;
          }
        }
      }

      // 3b. Freight Train Consist
      if (!hit && this.train && this.train.testPointHit(nextPos)) {
        hit = 'train';
        hitPos = nextPos.clone();
      }

      // 4. Pedestrians
      if (!hit && this.pedestrians) {
        for (let p = 0; p < this.pedestrians.pedestrians.length; p++) {
          const ped = this.pedestrians.pedestrians[p];
          if (ped.state === 'DEAD') continue;
          const d2 = (nextPos.x - ped.position.x) ** 2 + (nextPos.z - ped.position.z) ** 2;
          if (d2 <= 0.7 * 0.7 && nextPos.y >= ped.position.y && nextPos.y <= ped.position.y + 1.9) {
            hit = 'ped';
            hitPos = nextPos.clone();
            break;
          }
        }
      }

      // 5. Remote players
      if (!hit && this.remotePlayers) {
        for (const rp of this.remotePlayers.getRemotePlayersList()) {
          if (!rp.isAlive || rp.inVehicle) continue;
          const d2 = (nextPos.x - rp.position.x) ** 2 + (nextPos.z - rp.position.z) ** 2;
          if (d2 <= 0.7 * 0.7 && nextPos.y >= rp.position.y && nextPos.y <= rp.position.y + 1.9) {
            hit = 'remote_player';
            hitPos = nextPos.clone();
            break;
          }
        }
      }

      r.distTraveled += stepDist;

      if (hit || r.distTraveled >= r.maxDist || r.life <= 0) {
        const blastCenter = hitPos || nextPos;
        this.scene.remove(r.mesh);
        this.detonateRocket(blastCenter, r.damage, allCars);
        this.activeRockets.splice(i, 1);
      } else {
        r.pos.copy(nextPos);
        r.mesh.position.copy(nextPos);
      }
    }
  }

  detonateRocket(center, maxDamage, allCars) {
    if (this.audio) this.audio.play('rocketExplosion', 1.0);
    if (this.effects) this.effects.spawnRocketExplosion(center);

    const dp = this.player.position.distanceTo(center);
    if (this.cameraController) {
      const shake = Math.max(0.25, (1 - Math.min(dp, 45) / 45) * 1.55);
      this.cameraController.addShake(shake);
    }

    if (this.pedestrians) this.pedestrians.alertGunshot(center, 90);
    if (this.traffic) this.traffic.alertGunshot(center, 90);
    if (this.police) this.police.addCrime(4.0);

    let confirmedHit = false;
    const blastRadius = 12.0;

    // 1. Vehicles in blast radius (massive damage & impulse)
    if (allCars) {
      for (let c = 0; c < allCars.length; c++) {
        const car = allCars[c];
        const dist = car.position.distanceTo(center);
        if (dist < blastRadius) {
          const frac = (blastRadius - dist) / blastRadius;
          const dmg = maxDamage * frac * 1.35;

          const pushDir = car.position.clone().sub(center).normalize();
          if (pushDir.lengthSq() < 0.001) pushDir.set(0, 1, 0);
          car.vx = (car.vx || 0) + pushDir.x * frac * 16.0;
          car.vz = (car.vz || 0) + pushDir.z * frac * 16.0;
          car.verticalVelocity = Math.max(car.verticalVelocity || 0, frac * 8.5);
          car.isAirborne = true;

          if (car.remoteOwnerSid && this.network) {
            this.network.broadcastEvent('car_hit', {
              targetSid: car.remoteOwnerSid,
              dmg: Math.round(dmg)
            });
          } else {
            car.takeDamage(dmg, this.effects, (explodedCar) => {
              this.handleExplosionSplash(explodedCar.position, allCars);
            });
          }
          confirmedHit = true;
        }
      }
    }

    // 1b. Freight Train Consist in blast radius (RPG-7 derailment)
    if (this.train && this.train.applyExplosionDamage(center, maxDamage, blastRadius, this.effects, this.police)) {
      confirmedHit = true;
    }

    // 2. Pedestrians in blast radius (damage & ragdoll impulse)
    if (this.pedestrians) {
      for (let p = 0; p < this.pedestrians.pedestrians.length; p++) {
        const ped = this.pedestrians.pedestrians[p];
        if (ped.state === 'DEAD') continue;
        const dist = ped.position.distanceTo(center);
        if (dist < blastRadius) {
          const frac = (blastRadius - dist) / blastRadius;
          const dmg = maxDamage * frac;
          const knockDir = ped.position.clone().sub(center).normalize();
          if (knockDir.lengthSq() < 0.001) knockDir.set(0, 1, 0);
          knockDir.y = Math.max(knockDir.y, 0.5);
          const killed = this.pedestrians.damagePedestrian(ped, dmg, knockDir, this.effects);
          if (killed && this.police) {
            this.police.addCrime(ped.role === 'police' ? 4 : 2);
          }
          confirmedHit = true;
        }
      }
    }

    // 3. Local Player self-damage in splash danger
    if (dp < 10.0) {
      const pFrac = (10.0 - dp) / 10.0;
      this.player.takeDamage(pFrac * 90, 'explosion');
    }

    // 4. Remote players
    if (this.remotePlayers) {
      for (const rp of this.remotePlayers.getRemotePlayersList()) {
        if (!rp.isAlive) continue;
        const dist = rp.position.distanceTo(center);
        if (dist < blastRadius) {
          const dmg = Math.round(maxDamage * ((blastRadius - dist) / blastRadius));
          if (this.network) {
            this.network.broadcastEvent('pvp_hit', {
              targetSid: rp.sid,
              dmg,
              headshot: false,
              wepName: 'RPG ROCKET'
            });
          }
          confirmedHit = true;
        }
      }
    }

    // Broadcast explosion for multiplayer
    if (this.network) {
      const r2 = (n) => Math.round(n * 100) / 100;
      this.network.broadcastEvent('rpg_explode', {
        x: r2(center.x),
        y: r2(center.y),
        z: r2(center.z)
      });
    }

    if (confirmedHit) {
      this.triggerHitMarkerUI();
      if (this.audio) this.audio.play('hit', 0.9);
    }
  }

  performMeleeHit(wep) {
    const fx = -Math.sin(this.player.rotationY);
    const fz = -Math.cos(this.player.rotationY);
    const hitCenter = new THREE.Vector3(
      this.player.position.x + fx * 1.15,
      this.player.position.y + 1.0,
      this.player.position.z + fz * 1.15
    );
    if (this.pedestrians) {
      for (const ped of this.pedestrians.pedestrians) {
        if (ped.state === 'DEAD') continue;
        if (ped.position.distanceTo(hitCenter) < 1.55) {
          const killed = this.pedestrians.damagePedestrian(ped, wep.damage, { x: fx, z: fz }, this.effects);
          this.triggerHitMarkerUI();
          if (this.audio) this.audio.play('hit', 0.8);
          if (this.police) this.police.addCrime(killed ? 2 : 1);
          return;
        }
      }
    }

    // PvP Melee against remote players
    if (this.remotePlayers) {
      for (const rp of this.remotePlayers.getRemotePlayersList()) {
        if (!rp.isAlive || rp.inVehicle) continue;
        if (rp.position.distanceTo(hitCenter) < 1.65) {
          if (this.effects) this.effects.createBloodSplatter(hitCenter);
          this.triggerHitMarkerUI();
          if (this.audio) this.audio.play('hit', 0.8);
          if (this.network) {
            this.network.broadcastEvent('pvp_hit', {
              targetSid: rp.sid,
              dmg: wep.damage,
              headshot: false,
              wepName: wep.name
            });
          }
          return;
        }
      }
    }
  }

  /**
   * Raycast a single bullet against:
   * 1) Static buildings/props (via spatial hash DDA)
   * 2) All living NPC cylinders (with headshot detection)
   * 3) Remote multiplayer players (with headshot detection)
   * 4) All vehicles (bounding sphere/box test)
   * Applies effect solely to the closest intersection so walls block bullets!
   */
  castBulletRay(origin, dir, muzzleWorld, maxDist, damage, allCars, wep = null) {
    let bestT = maxDist;
    let bestType = null; // 'world' | 'ped' | 'remote_player' | 'car'
    let bestTarget = null;
    let isHeadshot = false;

    // 1. World geometry
    if (this.colliders) {
      const worldHit = this.colliders.raycast(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxDist);
      if (worldHit && worldHit.t < bestT) {
        bestT = worldHit.t;
        bestType = 'world';
      }
    }
    // Ground plane intersection
    if (dir.y < -1e-4) {
      const tGround = (0 - origin.y) / dir.y;
      if (tGround > 0 && tGround < bestT) {
        bestT = tGround;
        bestType = 'world';
      }
    }

    // 2. Pedestrians (vertical capsule/cylinder check)
    if (this.pedestrians) {
      for (let i = 0; i < this.pedestrians.pedestrians.length; i++) {
        const ped = this.pedestrians.pedestrians[i];
        if (ped.state === 'DEAD') continue;
        // Closest approach of ray to pedestrian vertical axis in XZ
        const rx = ped.position.x - origin.x;
        const rz = ped.position.z - origin.z;
        const tProj = rx * dir.x + rz * dir.z;
        if (tProj < 1.0 || tProj >= bestT) continue;
        const hitX = origin.x + dir.x * tProj;
        const hitY = origin.y + dir.y * tProj;
        const hitZ = origin.z + dir.z * tProj;
        const d2 = (hitX - ped.position.x) ** 2 + (hitZ - ped.position.z) ** 2;
        if (d2 <= 0.42 * 0.42 && hitY >= ped.position.y && hitY <= ped.position.y + 1.85) {
          bestT = tProj;
          bestType = 'ped';
          bestTarget = ped;
          isHeadshot = hitY >= ped.position.y + 1.38;
        }
      }
    }

    // 3. Remote Players (PvP cylinder hitbox with headshot detection)
    if (this.remotePlayers) {
      const rpList = this.remotePlayers.getRemotePlayersList();
      for (let i = 0; i < rpList.length; i++) {
        const rp = rpList[i];
        if (!rp.isAlive || rp.inVehicle) continue;
        const rx = rp.position.x - origin.x;
        const rz = rp.position.z - origin.z;
        const tProj = rx * dir.x + rz * dir.z;
        if (tProj < 1.0 || tProj >= bestT) continue;
        const hitX = origin.x + dir.x * tProj;
        const hitY = origin.y + dir.y * tProj;
        const hitZ = origin.z + dir.z * tProj;
        const d2 = (hitX - rp.position.x) ** 2 + (hitZ - rp.position.z) ** 2;
        if (d2 <= 0.48 * 0.48 && hitY >= rp.position.y && hitY <= rp.position.y + 1.9) {
          bestT = tProj;
          bestType = 'remote_player';
          bestTarget = rp;
          isHeadshot = hitY >= rp.position.y + 1.38;
        }
      }
    }

    // 4. Vehicles (yaw-oriented OBB slab intersection for accurate ground & aerial strafe hits)
    if (allCars) {
      const isHeliMG = wep && wep.id === 'heli_mg';
      const pad = isHeliMG ? 1.28 : 1.08;
      for (let i = 0; i < allCars.length; i++) {
        const car = allCars[i];
        if (car.driver === 'player') continue;

        const halfW = (car.halfW || 1.0) * pad;
        const halfL = (car.halfL || 2.3) * pad;
        const halfH = (car.isAircraft ? 1.6 : 0.92) * (isHeliMG ? 1.2 : 1.0);
        const centerY = car.position.y + halfH;

        // Transform ray origin & direction into vehicle's local yaw frame
        const ox = origin.x - car.position.x;
        const oy = origin.y - centerY;
        const oz = origin.z - car.position.z;

        const cosY = Math.cos(car.rotationY || 0);
        const sinY = Math.sin(car.rotationY || 0);

        const lx = ox * cosY - oz * sinY;
        const lz = ox * sinY + oz * cosY;
        const ldx = dir.x * cosY - dir.z * sinY;
        const ldz = dir.x * sinY + dir.z * cosY;

        let tMin = 1.2;
        let tMax = bestT;

        // X slab
        if (Math.abs(ldx) < 1e-6) {
          if (lx < -halfW || lx > halfW) continue;
        } else {
          let t1 = (-halfW - lx) / ldx;
          let t2 = (halfW - lx) / ldx;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          if (t1 > tMin) tMin = t1;
          if (t2 < tMax) tMax = t2;
          if (tMin > tMax) continue;
        }

        // Y slab
        if (Math.abs(dir.y) < 1e-6) {
          if (oy < -halfH || oy > halfH) continue;
        } else {
          let t1 = (-halfH - oy) / dir.y;
          let t2 = (halfH - oy) / dir.y;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          if (t1 > tMin) tMin = t1;
          if (t2 < tMax) tMax = t2;
          if (tMin > tMax) continue;
        }

        // Z slab
        if (Math.abs(ldz) < 1e-6) {
          if (lz < -halfL || lz > halfL) continue;
        } else {
          let t1 = (-halfL - lz) / ldz;
          let t2 = (halfL - lz) / ldz;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          if (t1 > tMin) tMin = t1;
          if (t2 < tMax) tMax = t2;
          if (tMin > tMax) continue;
        }

        if (tMin >= 1.2 && tMin < bestT) {
          bestT = tMin;
          bestType = 'car';
          bestTarget = car;
        }
      }
    }

    // 5. Freight Train Consist
    if (this.train) {
      const trainHit = this.train.raycastBullet(origin, dir, bestT);
      if (trainHit && trainHit.t < bestT) {
        bestT = trainHit.t;
        bestType = 'train';
        bestTarget = trainHit.car;
      }
    }

    const hitPos = new THREE.Vector3(
      origin.x + dir.x * bestT,
      origin.y + dir.y * bestT,
      origin.z + dir.z * bestT
    );

    if (this.effects) {
      this.effects.spawnTracer(muzzleWorld, hitPos);
    }

    // Broadcast bullet tracer & impact to connected multiplayer sessions
    if (this.network) {
      const r2 = (n) => Math.round(n * 100) / 100;
      this.network.broadcastEvent('shoot', {
        ox: r2(muzzleWorld.x),
        oy: r2(muzzleWorld.y),
        oz: r2(muzzleWorld.z),
        hx: r2(hitPos.x),
        hy: r2(hitPos.y),
        hz: r2(hitPos.z),
        wepId: wep ? wep.id : 'pistol',
        hitWorld: bestType === 'world' || bestType === 'car'
      });
    }

    if (bestType === 'remote_player' && bestTarget) {
      const finalDmg = Math.round(isHeadshot ? damage * 2.2 : damage);
      if (this.effects) this.effects.createBloodSplatter(hitPos);
      if (this.network) {
        this.network.broadcastEvent('pvp_hit', {
          targetSid: bestTarget.sid,
          dmg: finalDmg,
          headshot: isHeadshot,
          wepName: wep ? wep.name : 'WEAPON'
        });
      }
      return true;
    }

    if (bestType === 'ped' && bestTarget) {
      const finalDmg = isHeadshot ? damage * 2.2 : damage;
      const killed = this.pedestrians.damagePedestrian(bestTarget, finalDmg, dir, this.effects);
      if (this.police && killed) {
        this.police.addCrime(bestTarget.role === 'police' ? 4 : 2);
      }
      return true;
    }

    if (bestType === 'car' && bestTarget) {
      if (this.effects) this.effects.createImpactSparks(hitPos);
      if (bestTarget.remoteOwnerSid && this.network) {
        this.network.broadcastEvent('car_hit', {
          targetSid: bestTarget.remoteOwnerSid,
          dmg: damage
        });
      } else {
        bestTarget.takeDamage(damage, this.effects, (explodedCar) => {
          this.handleExplosionSplash(explodedCar.position, allCars);
        });
      }
      return true;
    }

    if (bestType === 'train' && this.train) {
      if (this.effects) this.effects.createImpactSparks(hitPos);
      this.train.applyDamage(damage, hitPos, false, this.effects, this.police);
      return true;
    }

    if (bestType === 'world' && this.effects) {
      this.effects.createImpactSparks(hitPos);
    }
    return false;
  }

  /**
   * Vehicle/Helicopter mounted machine gun fire wrapper reusing full raycast,
   * tracers, car explosions, pedestrian/PvP damage, and hit markers.
   */
  fireExternalBullet(origin, dir, damage, allCars) {
    const hit = this.castBulletRay(
      origin,
      dir,
      origin,
      240,
      damage,
      allCars,
      { id: 'heli_mg', name: 'CHOPPER MG' }
    );
    if (hit) this.triggerHitMarkerUI();
    if (this.pedestrians) this.pedestrians.alertGunshot(origin, 55);
    if (this.traffic) this.traffic.alertGunshot(origin, 55);
    return hit;
  }

  handleExplosionSplash(center, allCars, skipPlayerDamage = false) {
    if (this.cameraController) this.cameraController.addShake(0.8);
    if (this.police) this.police.addCrime(3);
    if (this.traffic) this.traffic.alertGunshot(center, 60);
    if (this.pedestrians) {
      this.pedestrians.alertGunshot(center, 60);
      for (const ped of this.pedestrians.pedestrians) {
        const d = ped.position.distanceTo(center);
        if (d < 12) {
          this.pedestrians.damagePedestrian(ped, (13 - d) * 25, null, this.effects);
        }
      }
    }
    if (!skipPlayerDamage) {
      const dp = this.player.position.distanceTo(center);
      if (dp < 9) {
        this.player.takeDamage((9 - dp) * 10, 'explosion');
      }
    }
  }

  triggerHitMarkerUI() {
    const hm = document.getElementById('hit-marker');
    if (hm) {
      hm.classList.add('active');
      clearTimeout(this._hmTimeout);
      this._hmTimeout = setTimeout(() => hm.classList.remove('active'), 110);
    }
  }
}
