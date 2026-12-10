import * as THREE from 'three';
import { createHumanoid, animateHumanoid } from '../entities/HumanoidModel.js';
import { buildVehicleModel } from '../entities/VehicleModels.js';
import { clamp, lerp } from './MathUtils.js';
import { CURB_H, CARTEL_ISLAND } from '../world/CityLayout.js';

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * GTA-style Cinematic Cutscene Director.
 * Supports multi-shot camera splines/keyframes, widescreen 2.39:1 letterboxing,
 * title cards, speaker-tagged subtitles, actor choreography, and seamless
 * camera hand-off back to gameplay.
 */
export class CutsceneDirector {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.camera = game.camera;
    this.isPlaying = false;
    this.elapsed = 0;
    this.totalDuration = 0;
    this.shots = [];
    this.subtitles = [];
    this.cues = [];
    this.titleWindows = [];
    this.onCompleteCallback = null;

    // Temporary 3D actors & props spawned for the active cutscene
    this.tempObjects = [];
    this.guardRig = null;
    this.gateMesh = null;

    this._camPos = new THREE.Vector3();
    this._lookPos = new THREE.Vector3();

    this.buildDOMOverlay();
  }

  buildDOMOverlay() {
    let root = document.getElementById('cutscene-overlay');
    if (!root) {
      root = document.createElement('div');
      root.id = 'cutscene-overlay';
      root.className = 'cutscene-overlay cutscene-hidden';
      root.innerHTML = `
        <div class="letterbox-bar letterbox-top">
          <div class="cutscene-badge" id="cutscene-badge">CINEMATIC</div>
        </div>
        <div class="cutscene-title-card" id="cutscene-title-card">
          <div class="cutscene-title-main" id="cutscene-title-main">PRECINCT 04 PENITENTIARY</div>
          <div class="cutscene-title-sub" id="cutscene-title-sub">LEONIDA STATE DOC — RELEASE DAY, 08:00 AM</div>
        </div>
        <div class="letterbox-bar letterbox-bottom">
          <div class="cutscene-subtitle" id="cutscene-subtitle"></div>
          <div class="cutscene-skip-hint" id="cutscene-skip-btn">PRESS <span>[SPACE]</span> OR <span>[ENTER]</span> TO SKIP</div>
        </div>
      `;
      const container = document.getElementById('game-container') || document.body;
      container.appendChild(root);
    }
    this.overlayEl = root;
    this.badgeEl = document.getElementById('cutscene-badge');
    this.titleCardEl = document.getElementById('cutscene-title-card');
    this.titleMainEl = document.getElementById('cutscene-title-main');
    this.titleSubEl = document.getElementById('cutscene-title-sub');
    this.subtitleEl = document.getElementById('cutscene-subtitle');
    this.skipHintEl = document.getElementById('cutscene-skip-btn');

    if (this.skipHintEl && !this.skipHintEl.dataset.boundSkip) {
      this.skipHintEl.dataset.boundSkip = '1';
      const handleSkip = (e) => {
        if (!this.isPlaying || this.elapsed <= 0.35) return;
        e.preventDefault();
        e.stopPropagation();
        this.skip();
      };
      this.skipHintEl.addEventListener('click', handleSkip);
      this.skipHintEl.addEventListener('touchend', handleSkip, { passive: false });
    }
  }

  setTitleCard(mainText, subText, badgeText = 'CINEMATIC') {
    if (this.titleMainEl) this.titleMainEl.innerText = mainText;
    if (this.titleSubEl) this.titleSubEl.innerText = subText;
    if (this.badgeEl) this.badgeEl.innerText = badgeText;
  }

  cleanupTempObjects() {
    for (const obj of this.tempObjects) {
      if (obj && obj.parent) obj.parent.remove(obj);
    }
    this.tempObjects = [];
    this.titleWindows = [];
    this.guardRig = null;
    this.gateMesh = null;
    this.hideOverlay = false;
  }

  getFocusPosition() {
    if (!this.isPlaying) return null;
    return this._lookPos || this.camera.position;
  }

  /**
   * Starts the "Released from Prison / Precinct 04" opening cutscene.
   */
  playPrisonReleaseIntro(onComplete = null) {
    this.cleanupTempObjects();
    this.setTitleCard(
      'PRECINCT 04 PENITENTIARY',
      'LEONIDA STATE DOC — RELEASE DAY, 08:00 AM',
      'PROLOGUE CINEMATIC'
    );

    const { player, playerCar, cameraController, hud, speedometer, police } = this.game;

    // Ensure player is on foot, healthy, with zero wanted level
    if (player.inVehicle && player.currentVehicle) {
      player.exitVehicle();
    }
    if (police) police.clearPolice();
    speedometer.hide();
    hud.hideActionPrompt();

    // Precinct 04 / Detention Release Gate coordinates:
    // Block [2, 2]: cx = -135, front wall at z = -165.5 facing -Z (toward road at z = -180)
    const gateX = -135.0;
    const gateZ = -165.65;
    const groundY = CURB_H;

    // 1. Spawn animated sliding steel prison cell gate door in the entrance recess
    const gateGroup = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2c3e50, roughness: 0.4, metalness: 0.8 });
    const barMat = new THREE.MeshStandardMaterial({ color: 0x95a5a6, roughness: 0.35, metalness: 0.85 });
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 0.14), frameMat);
    topRail.position.set(0, 3.3, 0);
    gateGroup.add(topRail);
    const midRail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.14), frameMat);
    midRail.position.set(0, 1.7, 0);
    gateGroup.add(midRail);
    const botRail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 0.14), frameMat);
    botRail.position.set(0, 0.15, 0);
    gateGroup.add(botRail);

    for (let bx = -1.05; bx <= 1.05; bx += 0.3) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 3.3, 6), barMat);
      bar.position.set(bx, 1.7, 0);
      gateGroup.add(bar);
    }
    gateGroup.position.set(gateX, groundY, gateZ);
    this.scene.add(gateGroup);
    this.tempObjects.push(gateGroup);
    this.gateMesh = gateGroup;

    // 2. Spawn Prison Warden / Guard Officer standing watch beside the release gate
    const guardRig = createHumanoid({ role: 'police' });
    guardRig.root.position.set(gateX - 1.85, groundY, gateZ - 1.15);
    guardRig.root.rotation.y = -0.45; // angled toward player walking out
    this.scene.add(guardRig.root);
    this.tempObjects.push(guardRig.root);
    this.guardRig = guardRig;

    // Second guard officer by the cruiser/bollard on the right
    const guardRig2 = createHumanoid({ role: 'police' });
    guardRig2.root.position.set(gateX + 2.35, groundY, gateZ - 1.5);
    guardRig2.root.rotation.y = 0.32;
    this.scene.add(guardRig2.root);
    this.tempObjects.push(guardRig2.root);

    // 3. Stage the Player inside the prison vestibule behind the bars
    player.position.set(gateX, groundY, gateZ + 0.25);
    player.velocity.set(0, 0, 0);
    player.rotationY = 0; // facing -Z (out toward the street at z = -180)
    player.mesh.visible = true;
    player.mesh.position.copy(player.position);
    player.mesh.rotation.set(0, player.rotationY, 0);

    // 4. Stage the Player's red Supercar on the avenue outside the precinct
    const carEndX = -130.8;
    const carZ = -174.6;
    const carHeading = -Math.PI / 2; // facing +X (East toward Downtown)
    playerCar.position.set(carEndX - 14.0, this.game.layout.getGroundHeight(carEndX - 14.0, carZ), carZ);
    playerCar.velocity.set(0, 0);
    playerCar.speed = 0;
    playerCar.rotationY = carHeading;
    playerCar.mesh.position.copy(playerCar.position);
    playerCar.mesh.rotation.set(0, carHeading, 0);
    playerCar.setHeadlights(false);

    // Final player resting position on sidewalk at the end of the cutscene
    const finalPlayerX = -134.2;
    const finalPlayerZ = -171.8;
    const finalPlayerYaw = -0.48; // angled toward the waiting red supercar

    // Define the 5 cinematic camera shots (total 15.0 seconds)
    this.shots = [
      // SHOT 1 (0.0s - 3.6s): High crane establishing shot descending onto Precinct 04
      {
        start: 0.0,
        end: 3.6,
        camStart: new THREE.Vector3(-152.0, 22.0, -196.0),
        camEnd: new THREE.Vector3(-140.0, 5.2, -175.5),
        lookStart: new THREE.Vector3(-135.0, 9.5, -155.0),
        lookEnd: new THREE.Vector3(-135.0, 2.2, -165.8),
        fovStart: 54,
        fovEnd: 50,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          // Slide steel prison gate open between t = 0.35 and t = 1.0
          const gateOpen = clamp((localT - 0.32) / 0.58, 0, 1);
          if (this.gateMesh) {
            this.gateMesh.position.x = gateX - easeInOutCubic(gateOpen) * 2.15;
          }
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(guardRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      },

      // SHOT 2 (3.6s - 7.3s): Low-angle tracking dolly as Player walks out past the prison bars & Warden
      {
        start: 3.6,
        end: 7.3,
        camStart: new THREE.Vector3(-133.4, 1.25, -169.6),
        camEnd: new THREE.Vector3(-133.1, 1.45, -172.8),
        lookStart: new THREE.Vector3(-135.2, 1.45, -165.8),
        lookEnd: new THREE.Vector3(-135.0, 1.48, -169.2),
        fovStart: 46,
        fovEnd: 48,
        ease: easeOutCubic,
        onUpdate: (localT, dt) => {
          if (this.gateMesh) this.gateMesh.position.x = gateX - 2.15;
          // Player steps out of prison vestibule onto the walkway
          const walkZ = lerp(gateZ + 0.1, -169.4, localT);
          player.position.set(gateX, groundY, walkZ);
          player.rotationY = 0;
          player.mesh.position.copy(player.position);
          player.mesh.rotation.y = player.rotationY;
          animateHumanoid(player.rig, dt, { moving: true, sprinting: false, aiming: false });

          // Warden turns head slightly to track the released inmate
          guardRig.head.rotation.y = lerp(0.25, -0.45, localT);
          animateHumanoid(guardRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      },

      // SHOT 3 (7.3s - 10.6s): Over-the-shoulder reverse shot looking out at the sunlit street as getaway car pulls up
      {
        start: 7.3,
        end: 10.6,
        camStart: new THREE.Vector3(-136.3, 1.78, -167.6),
        camEnd: new THREE.Vector3(-135.9, 1.72, -169.9),
        lookStart: new THREE.Vector3(-133.0, 1.35, -176.0),
        lookEnd: new THREE.Vector3(-131.2, 1.15, -175.0),
        fovStart: 52,
        fovEnd: 50,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          // Player walks toward the curb and turns slightly toward the arriving car
          const walkX = lerp(gateX, finalPlayerX, localT);
          const walkZ = lerp(-169.4, finalPlayerZ, localT);
          player.position.set(walkX, groundY, walkZ);
          player.rotationY = lerp(0, finalPlayerYaw, easeInOutCubic(localT));
          player.mesh.position.copy(player.position);
          player.mesh.rotation.y = player.rotationY;
          animateHumanoid(player.rig, dt, { moving: localT < 0.88, sprinting: false, aiming: false });

          // Getaway red supercar rolls smoothly to the curb
          const carProgress = easeOutCubic(localT);
          const cx = lerp(carEndX - 14.0, carEndX, carProgress);
          playerCar.position.set(cx, this.game.layout.getGroundHeight(cx, carZ), carZ);
          playerCar.mesh.position.copy(playerCar.position);
          if (playerCar.model && playerCar.model.wheels) {
            const spin = (1 - carProgress) * dt * 14;
            for (const w of playerCar.model.wheels) {
              if (w.spin) w.spin.rotation.x += spin;
              else if (w.rotation) w.rotation.x += spin;
            }
          }
        }
      },

      // SHOT 4 (10.6s - 13.4s): Low hero sweep across the red Grotti Cheetah GT as headlights flash & chirp
      {
        start: 10.6,
        end: 13.4,
        camStart: new THREE.Vector3(-126.2, 0.85, -177.2),
        camEnd: new THREE.Vector3(-127.4, 1.35, -172.8),
        lookStart: new THREE.Vector3(-131.8, 0.95, -174.4),
        lookEnd: new THREE.Vector3(-133.2, 1.25, -172.6),
        fovStart: 45,
        fovEnd: 52,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          player.position.set(finalPlayerX, groundY, finalPlayerZ);
          player.rotationY = finalPlayerYaw;
          player.mesh.position.copy(player.position);
          player.mesh.rotation.y = player.rotationY;
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });

          playerCar.position.set(carEndX, this.game.layout.getGroundHeight(carEndX, carZ), carZ);
          playerCar.mesh.position.copy(playerCar.position);

          // Double headlight flash synced with key-fob chirp
          const flashOn = (localT > 0.14 && localT < 0.26) || (localT > 0.34 && localT < 0.48);
          playerCar.setHeadlights(flashOn);
        }
      },

      // SHOT 5 (13.4s - 15.0s): Seamless blend into the Player's gameplay third-person camera
      {
        start: 13.4,
        end: 15.0,
        camStart: new THREE.Vector3(-127.4, 1.35, -172.8),
        // Compute exact third-person camera target behind player facing the car
        camEnd: new THREE.Vector3(
          finalPlayerX + Math.sin(finalPlayerYaw) * 4.2 + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55 + Math.sin(0.22) * 4.2,
          finalPlayerZ + Math.cos(finalPlayerYaw) * 4.2 - Math.sin(finalPlayerYaw) * 0.35
        ),
        lookStart: new THREE.Vector3(-133.2, 1.25, -172.6),
        lookEnd: new THREE.Vector3(
          finalPlayerX + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55,
          finalPlayerZ - Math.sin(finalPlayerYaw) * 0.35
        ),
        fovStart: 52,
        fovEnd: 65,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          playerCar.setHeadlights(this.game.skyAndLighting.isNight);
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
        }
      }
    ];

    // Dialogue subtitles & sound cues
    this.subtitles = [
      {
        start: 0.5,
        end: 3.4,
        speaker: 'DISPATCH PA',
        color: '#f1c40f',
        text: ' Gate 04 cleared. Inmate #40892 — sentence served, release authorized.'
      },
      {
        start: 3.7,
        end: 7.1,
        speaker: 'WARDEN TORRES',
        color: '#5dade2',
        text: "Five years in state lockup. Keep your nose clean, or you're right back in my cellblock."
      },
      {
        start: 7.4,
        end: 10.4,
        speaker: 'YOU',
        color: '#2ecc71',
        text: 'Five years of cold concrete... Vice City still looks ripe for the taking.'
      },
      {
        start: 10.7,
        end: 14.3,
        speaker: 'LAMAR (SMS)',
        color: '#ff99cc',
        text: 'Yo! Parked your Cheetah GT right outside the precinct with a full tank & $2,500 in the glovebox.'
      }
    ];

    this.cues = [
      {
        time: 0.35,
        fired: false,
        action: () => this.game.audio.play('prisonDoor', 0.95)
      },
      {
        time: 10.95,
        fired: false,
        action: () => this.game.audio.play('carChirp', 0.9)
      }
    ];

    this.totalDuration = 15.0;
    this.elapsed = 0;
    this.isPlaying = true;

    // Show letterbox overlay and hide standard HUD
    if (!this.hideOverlay) {
      this.overlayEl.classList.remove('cutscene-hidden');
    } else {
      this.overlayEl.classList.add('cutscene-hidden');
    }
    const hudEl = document.getElementById('hud-overlay');
    if (hudEl) hudEl.style.opacity = '0';

    // Sync gameplay CameraController so when cutscene finishes there is zero snap
    cameraController.setMode('FOOT', finalPlayerYaw);
    cameraController.pitch = 0.22;
    cameraController.pivot.set(finalPlayerX, groundY + 1.55, finalPlayerZ);

    this.onCompleteCallback = () => {
      // Ensure final positions are locked in even if skipped early
      player.position.set(finalPlayerX, groundY, finalPlayerZ);
      player.velocity.set(0, 0, 0);
      player.rotationY = finalPlayerYaw;
      player.mesh.position.copy(player.position);
      player.mesh.rotation.set(0, finalPlayerYaw, 0);

      playerCar.position.set(carEndX, this.game.layout.getGroundHeight(carEndX, carZ), carZ);
      playerCar.velocity.set(0, 0);
      playerCar.speed = 0;
      playerCar.rotationY = carHeading;
      playerCar.mesh.position.copy(playerCar.position);
      playerCar.mesh.rotation.set(0, carHeading, 0);
      playerCar.setHeadlights(this.game.skyAndLighting.isNight);

      if (this.gateMesh) {
        this.gateMesh.position.x = gateX - 2.15;
      }

      this.camera.fov = 65;
      this.camera.updateProjectionMatrix();
      cameraController.setMode('FOOT', finalPlayerYaw);
      cameraController.pitch = 0.22;
      cameraController.pivot.set(finalPlayerX, groundY + 1.55, finalPlayerZ);
      cameraController.update(0.016, player.position, player.rotationY, 0);

      if (hudEl) hudEl.style.opacity = '1';
      this.overlayEl.classList.add('cutscene-hidden');

      if (onComplete) onComplete();
    };

    // Perform initial frame evaluation immediately
    this.update(0);
  }

  /**
   * Mission 1 Finale / Mission 2 Intro: "The Safehouse Reunion" at Lamar's Downtown Garage (Block [4, 5]).
   */
  playSafehouseReunion(onComplete = null) {
    this.cleanupTempObjects();
    this.setTitleCard(
      "LAMAR'S AUTO & SAFEHOUSE",
      'DOWNTOWN VICE CITY — SAFEHOUSE LOT',
      'STORY CUTSCENE'
    );

    const { player, playerCar, cameraController, hud, speedometer, police } = this.game;
    const activeCar = (player.inVehicle && player.currentVehicle) ? player.currentVehicle : playerCar;

    if (player.inVehicle && player.currentVehicle) {
      player.exitVehicle();
    }
    if (police) police.clearPolice();
    speedometer.hide();
    hud.hideActionPrompt();
    this.game.audio.updateEngine(0, 0, false);
    this.game.audio.updateTires(0);

    const groundY = CURB_H;
    const ox = 270;
    const oz = 180;
    // Stage vehicle parked outside the safehouse bay
    const carX = 41.2 + ox;
    const carZ = 102.2 + oz;
    const carYaw = -2.45;
    activeCar.position.set(carX, this.game.layout.getGroundHeight(carX, carZ), carZ);
    activeCar.velocity.set(0, 0);
    activeCar.speed = 0;
    activeCar.rotationY = carYaw;
    activeCar.mesh.position.copy(activeCar.position);
    activeCar.mesh.rotation.set(0, carYaw, 0);

    // Spawn Lamar actor in signature emerald street jacket
    const lamarRig = createHumanoid({
      role: 'civilian',
      shirtColor: 0x2ecc71,
      pantsColor: 0x1e272e,
      skinColor: 0x8d5524
    });
    const lamarX = 46.2 + ox;
    const lamarZ = 106.4 + oz;
    lamarRig.root.position.set(lamarX, groundY, lamarZ);
    lamarRig.root.rotation.y = 0.55; // facing toward player (-X, -Z)
    this.scene.add(lamarRig.root);
    this.tempObjects.push(lamarRig.root);

    const startPlayerX = 43.0 + ox;
    const startPlayerZ = 102.6 + oz;
    const endPlayerX = 44.8 + ox;
    const endPlayerZ = 105.0 + oz;
    const talkYaw = Math.PI + 0.55; // facing Lamar (+X, +Z)
    const finalPlayerYaw = 0.35;    // facing North-West toward the street & car

    player.position.set(startPlayerX, groundY, startPlayerZ);
    player.velocity.set(0, 0, 0);
    player.rotationY = talkYaw;
    player.mesh.visible = true;
    player.mesh.position.copy(player.position);
    player.mesh.rotation.set(0, talkYaw, 0);

    this.shots = [
      // SHOT 1 (0.0s - 3.6s): Crane descent onto Lamar's Safehouse & parked supercar
      {
        start: 0.0,
        end: 3.6,
        camStart: new THREE.Vector3(32.0 + ox, 12.5, 92.0 + oz),
        camEnd: new THREE.Vector3(38.5 + ox, 3.2, 98.5 + oz),
        lookStart: new THREE.Vector3(46.0 + ox, 3.5, 108.0 + oz),
        lookEnd: new THREE.Vector3(44.8 + ox, 1.5, 105.2 + oz),
        fovStart: 54,
        fovEnd: 48,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          const px = lerp(startPlayerX, endPlayerX, localT);
          const pz = lerp(startPlayerZ, endPlayerZ, localT);
          player.position.set(px, groundY, pz);
          player.rotationY = talkYaw;
          player.mesh.position.copy(player.position);
          player.mesh.rotation.y = talkYaw;
          animateHumanoid(player.rig, dt, { moving: localT < 0.9, sprinting: false, aiming: false });
          animateHumanoid(lamarRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      },
      // SHOT 2 (3.6s - 7.8s): Two-shot dialogue framing Lamar and Player
      {
        start: 3.6,
        end: 7.8,
        camStart: new THREE.Vector3(48.4 + ox, 1.68, 103.2 + oz),
        camEnd: new THREE.Vector3(47.8 + ox, 1.65, 102.6 + oz),
        lookStart: new THREE.Vector3(45.2 + ox, 1.48, 105.6 + oz),
        lookEnd: new THREE.Vector3(45.5 + ox, 1.52, 105.8 + oz),
        fovStart: 44,
        fovEnd: 42,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          player.position.set(endPlayerX, groundY, endPlayerZ);
          player.mesh.position.copy(player.position);
          lamarRig.head.rotation.y = Math.sin(localT * Math.PI * 2) * 0.14;
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(lamarRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      },
      // SHOT 3 (7.8s - 11.4s): Reverse over-the-shoulder shot as Lamar briefs on the Vipers & Ammu-Nation
      {
        start: 7.8,
        end: 11.4,
        camStart: new THREE.Vector3(43.4 + ox, 1.72, 103.6 + oz),
        camEnd: new THREE.Vector3(43.8 + ox, 1.78, 104.0 + oz),
        lookStart: new THREE.Vector3(46.5 + ox, 1.52, 106.8 + oz),
        lookEnd: new THREE.Vector3(46.2 + ox, 1.55, 106.4 + oz),
        fovStart: 45,
        fovEnd: 48,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(lamarRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      },
      // SHOT 4 (11.4s - 12.8s): Blend into gameplay third-person camera
      {
        start: 11.4,
        end: 12.8,
        camStart: new THREE.Vector3(43.8 + ox, 1.78, 104.0 + oz),
        camEnd: new THREE.Vector3(
          endPlayerX + Math.sin(finalPlayerYaw) * 4.2 + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55 + Math.sin(0.22) * 4.2,
          endPlayerZ + Math.cos(finalPlayerYaw) * 4.2 - Math.sin(finalPlayerYaw) * 0.35
        ),
        lookStart: new THREE.Vector3(46.2 + ox, 1.55, 106.4 + oz),
        lookEnd: new THREE.Vector3(
          endPlayerX + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55,
          endPlayerZ - Math.sin(finalPlayerYaw) * 0.35
        ),
        fovStart: 48,
        fovEnd: 65,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          player.rotationY = lerp(talkYaw - Math.PI * 2, finalPlayerYaw, easeInOutCubic(localT));
          player.mesh.rotation.y = player.rotationY;
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
        }
      }
    ];

    this.subtitles = [
      {
        start: 0.4,
        end: 3.5,
        speaker: 'LAMAR',
        color: '#2ecc71',
        text: "Look who's back on the asphalt! Welcome home to the Downtown Safehouse, partner."
      },
      {
        start: 3.7,
        end: 7.7,
        speaker: 'LAMAR',
        color: '#2ecc71',
        text: 'While you were locked up in Precinct 04, the Vipers Syndicate raided our stash and took $50K.'
      },
      {
        start: 7.9,
        end: 11.8,
        speaker: 'LAMAR',
        color: '#2ecc71',
        text: "Go see Marcus at Ammu-Nation on North Ave. He's holding Kevlar armor and a Micro SMG for you."
      }
    ];

    this.cues = [
      { time: 0.3, fired: false, action: () => this.game.audio.play('carChirp', 0.85) },
      { time: 3.7, fired: false, action: () => this.game.audio.play('radioComms', 0.85) }
    ];

    this._startSequence(12.8, endPlayerX, groundY, endPlayerZ, finalPlayerYaw, onComplete);
  }

  /**
   * Mission 2 Mid-Cutscene: "Armed & Ready" — Meeting Marcus at Ammu-Nation (Block [4, 2]).
   */
  playAmmuNationGearUp(onComplete = null) {
    this.cleanupTempObjects();
    this.setTitleCard(
      'AMMU-NATION ARSENAL',
      'NORTH MIDTOWN — UNDERGROUND ARMS DROP',
      'STORY CUTSCENE'
    );

    const { player, cameraController, hud, speedometer } = this.game;
    if (player.inVehicle && player.currentVehicle) {
      player.exitVehicle();
    }
    speedometer.hide();
    hud.hideActionPrompt();
    this.game.audio.updateEngine(0, 0, false);
    this.game.audio.updateTires(0);

    const groundY = CURB_H;
    // Ammu-Nation front entrance is at (45, CURB_H, -167.5) facing North (-Z)
    const marcusRig = createHumanoid({
      role: 'gang',
      shirtColor: 0xc0392b,
      pantsColor: 0x2c3e50,
      skinColor: 0xd1a384
    });
    marcusRig.root.position.set(45.0, groundY, -168.4);
    marcusRig.root.rotation.y = 0; // facing -Z toward street
    this.scene.add(marcusRig.root);
    this.tempObjects.push(marcusRig.root);

    // Spawn military tactical weapon crate between Marcus and Player
    const crateGroup = new THREE.Group();
    const crateBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.75, 0.7),
      new THREE.MeshStandardMaterial({ color: 0x3b4d3b, roughness: 0.6, metalness: 0.3 })
    );
    crateBox.position.y = 0.38;
    const trimBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.34, 0.12, 0.74),
      new THREE.MeshStandardMaterial({ color: 0xf1c40f, roughness: 0.4, metalness: 0.6 })
    );
    trimBox.position.y = 0.68;
    crateGroup.add(crateBox, trimBox);
    crateGroup.position.set(45.0, groundY, -169.35);
    this.scene.add(crateGroup);
    this.tempObjects.push(crateGroup);

    const playerX = 45.0;
    const playerZ = -170.5;
    const talkYaw = Math.PI; // facing +Z toward Marcus & Ammu-Nation sign
    const finalPlayerYaw = -Math.PI / 2; // facing East (+X) toward the Vipers' compound

    player.position.set(playerX, groundY, playerZ);
    player.velocity.set(0, 0, 0);
    player.rotationY = talkYaw;
    player.mesh.visible = true;
    player.mesh.position.copy(player.position);
    player.mesh.rotation.set(0, talkYaw, 0);

    this.shots = [
      // SHOT 1 (0.0s - 3.5s): Low hero tilt from AMMU-NATION neon sign down to Marcus & tactical crate
      {
        start: 0.0,
        end: 3.5,
        camStart: new THREE.Vector3(41.5, 4.4, -175.2),
        camEnd: new THREE.Vector3(42.8, 1.75, -172.0),
        lookStart: new THREE.Vector3(45.0, 4.8, -167.5),
        lookEnd: new THREE.Vector3(45.0, 1.35, -169.0),
        fovStart: 50,
        fovEnd: 45,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(marcusRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      },
      // SHOT 2 (3.5s - 7.5s): Close-up across the tactical crate as player equips Micro SMG
      {
        start: 3.5,
        end: 7.5,
        camStart: new THREE.Vector3(46.8, 1.55, -169.8),
        camEnd: new THREE.Vector3(46.4, 1.62, -168.9),
        lookStart: new THREE.Vector3(44.8, 1.35, -169.2),
        lookEnd: new THREE.Vector3(44.9, 1.48, -170.2),
        fovStart: 42,
        fovEnd: 46,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: localT > 0.35 });
          animateHumanoid(marcusRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      },
      // SHOT 3 (7.5s - 9.0s): Smooth blend to gameplay camera facing East
      {
        start: 7.5,
        end: 9.0,
        camStart: new THREE.Vector3(46.4, 1.62, -168.9),
        camEnd: new THREE.Vector3(
          playerX + Math.sin(finalPlayerYaw) * 4.2 + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55 + Math.sin(0.22) * 4.2,
          playerZ + Math.cos(finalPlayerYaw) * 4.2 - Math.sin(finalPlayerYaw) * 0.35
        ),
        lookStart: new THREE.Vector3(44.9, 1.48, -170.2),
        lookEnd: new THREE.Vector3(
          playerX + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55,
          playerZ - Math.sin(finalPlayerYaw) * 0.35
        ),
        fovStart: 46,
        fovEnd: 65,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          player.rotationY = lerp( -Math.PI, finalPlayerYaw, easeInOutCubic(localT));
          player.mesh.rotation.y = player.rotationY;
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
        }
      }
    ];

    this.subtitles = [
      {
        start: 0.3,
        end: 3.4,
        speaker: 'MARCUS (AMMU-NATION)',
        color: '#e74c3c',
        text: "Lamar called ahead. Military Kevlar vest, full-auto Micro SMG, and hollow-point mags—all untraceable."
      },
      {
        start: 3.6,
        end: 8.2,
        speaker: 'MARCUS (AMMU-NATION)',
        color: '#e74c3c',
        text: "The Vipers are holed up at the Eastside Compound two blocks east. Scout the lot before you strike."
      }
    ];

    this.cues = [
      {
        time: 3.6,
        fired: false,
        action: () => {
          this.game.audio.play('reload', 1.0);
          this.game.weapons.refillAllAmmo();
          this.game.weapons.equipWeapon(2); // Equip Micro SMG
          this.game.player.health = this.game.player.maxHealth;
          this.game.player.armor = this.game.player.maxArmor;
        }
      }
    ];

    this._startSequence(9.0, playerX, groundY, playerZ, finalPlayerYaw, () => {
      this.game.weapons.refillAllAmmo();
      this.game.weapons.equipWeapon(2);
      this.game.player.health = this.game.player.maxHealth;
      this.game.player.armor = this.game.player.maxArmor;
      if (onComplete) onComplete();
    });
  }

  /**
   * Mission 2 Finale / Mission 3 Intro: "Casing the Stash" at Vipers Eastside Compound (Block [6, 3]).
   */
  playCompoundRecon(onComplete = null) {
    this.cleanupTempObjects();
    this.setTitleCard(
      'EASTSIDE INDUSTRIAL LOT',
      'VIPERS SYNDICATE STRONGHOLD — TARGET RECON',
      'TACTICAL BRIEFING'
    );

    const { player, hud, speedometer } = this.game;
    if (player.inVehicle && player.currentVehicle) {
      player.exitVehicle();
    }
    speedometer.hide();
    hud.hideActionPrompt();
    this.game.audio.updateEngine(0, 0, false);
    this.game.audio.updateTires(0);

    const groundY = CURB_H;
    const playerX = 186.0;
    const playerZ = -45.0;
    const finalPlayerYaw = -Math.PI / 2; // facing East (+X) directly into Block [6, 3] (`cx = 225, cz = -45`)

    player.position.set(playerX, groundY, playerZ);
    player.velocity.set(0, 0, 0);
    player.rotationY = finalPlayerYaw;
    player.mesh.visible = true;
    player.mesh.position.copy(player.position);
    player.mesh.rotation.set(0, finalPlayerYaw, 0);

    this.shots = [
      // SHOT 1 (0.0s - 3.6s): High drone sweep from West entrance into the Vipers Compound
      {
        start: 0.0,
        end: 3.6,
        camStart: new THREE.Vector3(178.0, 12.0, -56.0),
        camEnd: new THREE.Vector3(204.0, 5.5, -52.0),
        lookStart: new THREE.Vector3(225.0, 2.0, -45.0),
        lookEnd: new THREE.Vector3(225.0, 1.4, -45.0),
        fovStart: 52,
        fovEnd: 40,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: true });
        }
      },
      // SHOT 2 (3.6s - 7.4s): Telephoto zoom orbiting the Armored Cash Briefcase & Syndicate guards
      {
        start: 3.6,
        end: 7.4,
        camStart: new THREE.Vector3(214.0, 2.2, -37.0),
        camEnd: new THREE.Vector3(216.0, 1.85, -52.0),
        lookStart: new THREE.Vector3(225.0, 1.2, -45.0),
        lookEnd: new THREE.Vector3(225.0, 1.1, -45.0),
        fovStart: 36,
        fovEnd: 34,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: true });
        }
      },
      // SHOT 3 (7.4s - 9.2s): Pull back behind the Player locking and loading at the compound entrance
      {
        start: 7.4,
        end: 9.2,
        camStart: new THREE.Vector3(192.0, 1.8, -42.0),
        camEnd: new THREE.Vector3(
          playerX + Math.sin(finalPlayerYaw) * 4.2 + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55 + Math.sin(0.22) * 4.2,
          playerZ + Math.cos(finalPlayerYaw) * 4.2 - Math.sin(finalPlayerYaw) * 0.35
        ),
        lookStart: new THREE.Vector3(225.0, 1.4, -45.0),
        lookEnd: new THREE.Vector3(
          playerX + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55,
          playerZ - Math.sin(finalPlayerYaw) * 0.35
        ),
        fovStart: 44,
        fovEnd: 65,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: true });
        }
      }
    ];

    this.subtitles = [
      {
        start: 0.3,
        end: 3.5,
        speaker: 'LAMAR (COMMS)',
        color: '#2ecc71',
        text: "Eyes on target! Five Viper enforcers guarding the black SUVs and our armored cash case in the center."
      },
      {
        start: 3.7,
        end: 8.5,
        speaker: 'YOU',
        color: '#00ffff',
        text: "Once I start shooting, Vice City PD will swarm the block. Let's hit 'em fast and grab the case."
      }
    ];

    this.cues = [
      { time: 0.3, fired: false, action: () => this.game.audio.play('radioComms', 0.9) },
      { time: 7.4, fired: false, action: () => this.game.audio.play('reload', 0.9) }
    ];

    this._startSequence(9.2, playerX, groundY, playerZ, finalPlayerYaw, onComplete);
  }

  /**
   * Mission 3 Finale ("Out on Bail" Chapter 1 Complete): Delivering the Briefcase to Lamar.
   */
  playChapterFinale(onComplete = null) {
    this.cleanupTempObjects();
    this.setTitleCard(
      'CHAPTER 1: OUT ON BAIL',
      'VICE CITY KINGPINS — THE SCORE IS SETTLED',
      'FINALE CINEMATIC'
    );

    const { player, playerCar, hud, speedometer, police } = this.game;
    const activeCar = (player.inVehicle && player.currentVehicle) ? player.currentVehicle : playerCar;

    if (player.inVehicle && player.currentVehicle) {
      player.exitVehicle();
    }
    if (police) police.clearPolice();
    speedometer.hide();
    hud.hideActionPrompt();
    this.game.audio.updateEngine(0, 0, false);
    this.game.audio.updateTires(0);

    const groundY = CURB_H;
    const ox = 270;
    const oz = 180;
    activeCar.position.set(41.2 + ox, this.game.layout.getGroundHeight(41.2 + ox, 102.2 + oz), 102.2 + oz);
    activeCar.velocity.set(0, 0);
    activeCar.speed = 0;
    activeCar.rotationY = -2.45;
    activeCar.mesh.position.copy(activeCar.position);
    activeCar.mesh.rotation.set(0, -2.45, 0);

    const lamarRig = createHumanoid({
      role: 'civilian',
      shirtColor: 0x2ecc71,
      pantsColor: 0x1e272e,
      skinColor: 0x8d5524
    });
    lamarRig.root.position.set(46.2 + ox, groundY, 106.4 + oz);
    lamarRig.root.rotation.y = 0.55;
    this.scene.add(lamarRig.root);
    this.tempObjects.push(lamarRig.root);

    // Golden Armored Cash Briefcase at Lamar's feet
    const caseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.35, 0.45),
      new THREE.MeshStandardMaterial({ color: 0xf1c40f, emissive: 0x7d6608, metalness: 0.7, roughness: 0.25 })
    );
    caseMesh.position.set(45.5 + ox, groundY + 0.2, 105.7 + oz);
    this.scene.add(caseMesh);
    this.tempObjects.push(caseMesh);

    const playerX = 44.8 + ox;
    const playerZ = 105.0 + oz;
    const talkYaw = Math.PI + 0.55;
    const finalPlayerYaw = 0.0;

    player.position.set(playerX, groundY, playerZ);
    player.velocity.set(0, 0, 0);
    player.rotationY = talkYaw;
    player.mesh.visible = true;
    player.mesh.position.copy(player.position);
    player.mesh.rotation.set(0, talkYaw, 0);

    this.shots = [
      // SHOT 1 (0.0s - 4.0s): Low close-up on the recovered Golden Briefcase tilting up to Lamar & Player
      {
        start: 0.0,
        end: 4.0,
        camStart: new THREE.Vector3(44.2 + ox, 0.75, 106.8 + oz),
        camEnd: new THREE.Vector3(43.5 + ox, 1.65, 106.2 + oz),
        lookStart: new THREE.Vector3(45.5 + ox, 0.35, 105.7 + oz),
        lookEnd: new THREE.Vector3(45.6 + ox, 1.48, 105.8 + oz),
        fovStart: 42,
        fovEnd: 46,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          caseMesh.rotation.y += dt * 1.2;
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(lamarRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      },
      // SHOT 2 (4.0s - 8.2s): Hero crane shot rising high above Lamar's Villa
      {
        start: 4.0,
        end: 8.2,
        camStart: new THREE.Vector3(42.0 + ox, 2.2, 99.0 + oz),
        camEnd: new THREE.Vector3(26.0 + ox, 18.0, 82.0 + oz),
        lookStart: new THREE.Vector3(45.5 + ox, 1.5, 105.5 + oz),
        lookEnd: new THREE.Vector3(45.0 + ox, 6.0, 115.0 + oz),
        fovStart: 48,
        fovEnd: 56,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(lamarRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      },
      // SHOT 3 (8.2s - 9.6s): Return to gameplay camera
      {
        start: 8.2,
        end: 9.6,
        camStart: new THREE.Vector3(26.0 + ox, 18.0, 82.0 + oz),
        camEnd: new THREE.Vector3(
          playerX + Math.sin(finalPlayerYaw) * 4.2 + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55 + Math.sin(0.22) * 4.2,
          playerZ + Math.cos(finalPlayerYaw) * 4.2 - Math.sin(finalPlayerYaw) * 0.35
        ),
        lookStart: new THREE.Vector3(45.0 + ox, 6.0, 115.0 + oz),
        lookEnd: new THREE.Vector3(
          playerX + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55,
          playerZ - Math.sin(finalPlayerYaw) * 0.35
        ),
        fovStart: 56,
        fovEnd: 65,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          player.rotationY = lerp(talkYaw - Math.PI * 2, finalPlayerYaw, easeInOutCubic(localT));
          player.mesh.rotation.y = player.rotationY;
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
        }
      }
    ];

    this.subtitles = [
      {
        start: 0.3,
        end: 3.9,
        speaker: 'LAMAR',
        color: '#2ecc71',
        text: "Unbelievable! You smoked the Vipers, shook Vice City PD, and brought every dollar back intact!"
      },
      {
        start: 4.1,
        end: 9.0,
        speaker: 'YOU',
        color: '#00ffff',
        text: "Tell the whole state we're back in business. This city is ours for the taking."
      }
    ];

    this.cues = [
      { time: 0.25, fired: false, action: () => this.game.audio.play('cratePickup', 1.0) },
      { time: 4.1, fired: false, action: () => this.game.audio.play('missionPassed', 1.0) }
    ];

    this._startSequence(9.6, playerX, groundY, playerZ, finalPlayerYaw, onComplete);
  }

  /**
   * Mission 6 Mid-Cutscene: "VIP Extraction" — Limousine arrives at Vice Galleria Mall (Block [3, 3]),
   * Don Moretti & Isabella step out, and the player cuts them off in the black Rumpo Van to grab Isabella.
   */
  playMallKidnapCutscene(vanVehicle, onComplete = null) {
    this.cleanupTempObjects();
    this.setTitleCard(
      'VICE GALLERIA MALL',
      'MIDTOWN CENTRAL — MORETTI ARRIVAL',
      'AMBUSH CUTSCENE'
    );

    const { player, hud, speedometer, police } = this.game;
    if (player.inVehicle && player.currentVehicle) {
      player.exitVehicle();
    }
    if (police) police.clearPolice();
    speedometer.hide();
    hud.hideActionPrompt();
    this.game.audio.updateEngine(0, 0, false);
    this.game.audio.updateTires(0);

    const curbY = CURB_H;
    const roadY = 0.0;

    // 1. Spawn the Stretch Limousine pulling up along the mall curb (z = -83.5)
    const limoModel = buildVehicleModel('limo', 0x0d0f12);
    limoModel.root.position.set(-64.0, roadY, -83.8);
    limoModel.root.rotation.y = -Math.PI / 2; // Facing +X (east)
    this.scene.add(limoModel.root);
    this.tempObjects.push(limoModel.root);

    // 2. Spawn Don Salvatore Moretti (Mafia Boss in dark pinstriped suit)
    const bossRig = createHumanoid({
      role: 'civilian',
      shirtColor: 0x1c1f26,
      pantsColor: 0x111318,
      skinColor: 0xd9a077,
      glasses: true
    });
    bossRig.root.position.set(-48.2, curbY, -80.2);
    bossRig.root.rotation.y = Math.PI; // Facing +Z toward mall entrance
    bossRig.root.visible = false;
    this.scene.add(bossRig.root);
    this.tempObjects.push(bossRig.root);

    // 3. Spawn Isabella Moretti (Mafia Boss's Daughter in luxury designer dress)
    const daughterRig = createHumanoid({
      role: 'civilian',
      gender: 'female',
      wardrobe: 'sundress',
      hairStyle: 'hairLong',
      hairColor: 0x1a120b,
      shirtColor: 0xd81b60,
      skinColor: 0xe8b490
    });
    daughterRig.root.position.set(-46.5, curbY, -80.2);
    daughterRig.root.rotation.y = Math.PI;
    daughterRig.root.visible = false;
    this.scene.add(daughterRig.root);
    this.tempObjects.push(daughterRig.root);

    // 4. Spawn 2 Moretti Bodyguards in dark suits
    const guard1Rig = createHumanoid({
      role: 'gang',
      shirtColor: 0x181a1f,
      pantsColor: 0x101216,
      skinColor: 0xc68b59,
      glasses: true
    });
    guard1Rig.root.position.set(-50.5, curbY, -80.5);
    guard1Rig.root.rotation.y = Math.PI;
    guard1Rig.root.visible = false;
    this.scene.add(guard1Rig.root);
    this.tempObjects.push(guard1Rig.root);

    const guard2Rig = createHumanoid({
      role: 'gang',
      shirtColor: 0x181a1f,
      pantsColor: 0x101216,
      skinColor: 0x8d5524,
      glasses: true
    });
    guard2Rig.root.position.set(-44.2, curbY, -80.5);
    guard2Rig.root.rotation.y = Math.PI;
    guard2Rig.root.visible = false;
    this.scene.add(guard2Rig.root);
    this.tempObjects.push(guard2Rig.root);

    // Stage the Player's Black Rumpo Van off-screen East ready to screech in
    const vanStartX = -24.0;
    const vanStopX = -44.8;
    const vanZ = -79.2;
    const vanYaw = Math.PI / 2; // Facing -X (west)
    if (vanVehicle) {
      vanVehicle.position.set(vanStartX, roadY, vanZ);
      vanVehicle.velocity.set(0, 0);
      vanVehicle.speed = 0;
      vanVehicle.rotationY = vanYaw;
      vanVehicle.mesh.position.copy(vanVehicle.position);
      vanVehicle.mesh.rotation.set(0, vanYaw, 0);
    }

    // Hide player until Shot 3 grab
    player.position.set(-44.8, curbY, -77.6);
    player.mesh.position.copy(player.position);
    player.mesh.visible = false;

    this.shots = [
      // SHOT 1 (0.0s - 4.2s): Stretch Limo glides up to Vice Galleria Mall; Don Moretti & Isabella step out
      {
        start: 0.0,
        end: 4.2,
        camStart: new THREE.Vector3(-56.0, 4.8, -92.5),
        camEnd: new THREE.Vector3(-49.5, 2.2, -88.2),
        lookStart: new THREE.Vector3(-52.0, 1.2, -83.5),
        lookEnd: new THREE.Vector3(-47.2, 1.35, -79.0),
        fovStart: 50,
        fovEnd: 46,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          const limoT = clamp(localT / 0.48, 0, 1);
          limoModel.root.position.x = lerp(-66.0, -47.5, easeOutCubic(limoT));
          const steppedOut = localT >= 0.45;
          bossRig.root.visible = steppedOut;
          daughterRig.root.visible = steppedOut;
          guard1Rig.root.visible = steppedOut;
          guard2Rig.root.visible = steppedOut;

          if (steppedOut) {
            const walkT = clamp((localT - 0.45) / 0.55, 0, 1);
            bossRig.root.position.z = lerp(-81.2, -77.6, walkT);
            daughterRig.root.position.z = lerp(-81.2, -77.4, walkT);
            guard1Rig.root.position.z = lerp(-81.5, -78.2, walkT);
            guard2Rig.root.position.z = lerp(-81.5, -78.2, walkT);
            animateHumanoid(bossRig, dt, { moving: walkT < 0.95, sprinting: false, aiming: false });
            animateHumanoid(daughterRig, dt, { moving: walkT < 0.95, sprinting: false, aiming: false });
            animateHumanoid(guard1Rig, dt, { moving: walkT < 0.95, sprinting: false, aiming: false });
            animateHumanoid(guard2Rig, dt, { moving: walkT < 0.95, sprinting: false, aiming: false });
          }
        }
      },
      // SHOT 2 (4.2s - 7.8s): Black Rumpo Van screeches right in front of them, cutting off the mall doors!
      {
        start: 4.2,
        end: 7.8,
        camStart: new THREE.Vector3(-41.0, 1.5, -75.0),
        camEnd: new THREE.Vector3(-42.5, 1.85, -75.2),
        lookStart: new THREE.Vector3(-34.0, 1.2, -79.2),
        lookEnd: new THREE.Vector3(-45.5, 1.3, -78.8),
        fovStart: 54,
        fovEnd: 46,
        ease: easeOutCubic,
        onUpdate: (localT, dt) => {
          const vanT = clamp(localT / 0.58, 0, 1);
          if (vanVehicle) {
            vanVehicle.position.x = lerp(vanStartX, vanStopX, easeOutCubic(vanT));
            vanVehicle.mesh.position.copy(vanVehicle.position);
            // Nose-dive brake pitch
            const brakePitch = vanT > 0.35 && vanT < 0.85 ? Math.sin(((vanT - 0.35) / 0.5) * Math.PI) * 0.05 : 0;
            vanVehicle.mesh.rotation.set(0, vanYaw, brakePitch);
          }
          bossRig.root.rotation.y = Math.PI * 0.65;
          daughterRig.root.rotation.y = Math.PI * 0.55;
          animateHumanoid(bossRig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(daughterRig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(guard1Rig, dt, { moving: false, sprinting: false, aiming: true });
          animateHumanoid(guard2Rig, dt, { moving: false, sprinting: false, aiming: true });
        }
      },
      // SHOT 3 (7.8s - 11.8s): Player grabs Isabella into the van while Don Moretti yells in fury
      {
        start: 7.8,
        end: 11.8,
        camStart: new THREE.Vector3(-48.5, 1.9, -74.6),
        camEnd: new THREE.Vector3(-47.2, 2.0, -74.8),
        lookStart: new THREE.Vector3(-45.5, 1.4, -78.4),
        lookEnd: new THREE.Vector3(-44.8, 1.35, -78.8),
        fovStart: 45,
        fovEnd: 48,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          player.mesh.visible = localT < 0.72;
          daughterRig.root.visible = localT < 0.65;
          const grabT = clamp(localT / 0.65, 0, 1);
          player.position.set(lerp(-45.2, -44.8, grabT), curbY, lerp(-77.3, -78.7, grabT));
          player.rotationY = Math.PI;
          player.mesh.position.copy(player.position);
          player.mesh.rotation.y = player.rotationY;
          daughterRig.root.position.set(lerp(-46.5, -44.9, grabT), curbY, lerp(-77.4, -78.9, grabT));
          animateHumanoid(player.rig, dt, { moving: grabT < 0.9, sprinting: true, aiming: false });
          animateHumanoid(daughterRig, dt, { moving: grabT < 0.9, sprinting: true, aiming: false });
          animateHumanoid(bossRig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(guard1Rig, dt, { moving: false, sprinting: false, aiming: true });
          animateHumanoid(guard2Rig, dt, { moving: false, sprinting: false, aiming: true });
        }
      },
      // SHOT 4 (11.8s - 14.0s): Swing behind the black Rumpo Van ready to peel out
      {
        start: 11.8,
        end: 14.0,
        camStart: new THREE.Vector3(-47.2, 2.0, -74.8),
        camEnd: new THREE.Vector3(-37.2, 3.3, -79.2),
        lookStart: new THREE.Vector3(-44.8, 1.35, -78.8),
        lookEnd: new THREE.Vector3(-45.5, 1.2, -79.2),
        fovStart: 48,
        fovEnd: 65,
        ease: easeInOutCubic,
        onUpdate: (_localT, _dt) => {
          player.mesh.visible = false;
          daughterRig.root.visible = false;
          if (vanVehicle) {
            vanVehicle.mesh.rotation.set(0, vanYaw, 0);
          }
        }
      }
    ];

    this.subtitles = [
      {
        start: 1.4,
        end: 4.1,
        speaker: 'DON MORETTI',
        color: '#e74c3c',
        text: 'Take your time inside, Isabella. Nobody touches the Moretti family in this city.'
      },
      {
        start: 4.9,
        end: 7.7,
        speaker: 'ISABELLA MORETTI',
        color: '#f48fb1',
        text: 'Dad?! Watch out—where did that black van come from?!'
      },
      {
        start: 8.0,
        end: 10.2,
        speaker: 'YOU',
        color: '#f1c40f',
        text: 'Change of shopping plans, princess. Get in the van—Lamar says hello!'
      },
      {
        start: 10.3,
        end: 13.4,
        speaker: 'DON MORETTI',
        color: '#e74c3c',
        text: 'Kill him! Lock down the whole city and bring my daughter back!'
      }
    ];

    this.cues = [
      { time: 4.4, fired: false, action: () => this.game.audio.play('carChirp', 0.9) },
      { time: 5.1, fired: false, action: () => this.game.audio.updateTires(1.0) },
      { time: 6.4, fired: false, action: () => this.game.audio.updateTires(0.0) },
      { time: 8.2, fired: false, action: () => this.game.audio.play('doorOpen', 0.95) }
    ];

    const finalVanX = vanStopX;
    const finalVanZ = vanZ;
    this._startSequence(14.0, finalVanX, roadY, finalVanZ, vanYaw, () => {
      if (vanVehicle) {
        vanVehicle.position.set(finalVanX, roadY, finalVanZ);
        vanVehicle.rotationY = vanYaw;
        vanVehicle.mesh.position.copy(vanVehicle.position);
        vanVehicle.mesh.rotation.set(0, vanYaw, 0);
        if (!player.inVehicle) {
          player.enterVehicle(vanVehicle);
          this.game.cameraController.setMode('VEHICLE', vanVehicle.rotationY);
          this.game.speedometer.show();
        }
      }
      if (onComplete) onComplete();
    });
  }

  /**
   * Mission 6 Finale Cutscene: Delivering Isabella Moretti to Lamar's Downtown Safehouse.
   */
  playKidnapFinaleCutscene(vanVehicle, onComplete = null) {
    this.cleanupTempObjects();
    this.setTitleCard(
      'SAFEHOUSE EXTRACTION COMPLETE',
      'MORETTI LEVERAGE SECURED — $25,000 WIRE',
      'CHAPTER 2 COMPLETE'
    );

    const { player, hud, speedometer } = this.game;
    if (player.inVehicle && player.currentVehicle) {
      player.exitVehicle();
    }
    speedometer.hide();
    hud.hideActionPrompt();
    this.game.audio.updateEngine(0, 0, false);
    this.game.audio.updateTires(0);

    const groundY = CURB_H;
    const ox = 270;
    const oz = 180;
    if (vanVehicle) {
      vanVehicle.position.set(41.0 + ox, this.game.layout.getGroundHeight(41.0 + ox, 102.0 + oz), 102.0 + oz);
      vanVehicle.velocity.set(0, 0);
      vanVehicle.speed = 0;
      vanVehicle.rotationY = -2.4;
      vanVehicle.mesh.position.copy(vanVehicle.position);
      vanVehicle.mesh.rotation.set(0, -2.4, 0);
    }

    const lamarRig = createHumanoid({
      role: 'civilian',
      shirtColor: 0x2ecc71,
      pantsColor: 0x1e272e,
      skinColor: 0x8d5524
    });
    lamarRig.root.position.set(46.2 + ox, groundY, 106.4 + oz);
    lamarRig.root.rotation.y = 0.55;
    this.scene.add(lamarRig.root);
    this.tempObjects.push(lamarRig.root);

    const daughterRig = createHumanoid({
      role: 'civilian',
      gender: 'female',
      wardrobe: 'sundress',
      hairStyle: 'hairLong',
      hairColor: 0x1a120b,
      shirtColor: 0xd81b60,
      skinColor: 0xe8b490
    });
    daughterRig.root.position.set(43.2 + ox, groundY, 105.6 + oz);
    daughterRig.root.rotation.y = -0.3;
    this.scene.add(daughterRig.root);
    this.tempObjects.push(daughterRig.root);

    const playerX = 44.6 + ox;
    const playerZ = 104.8 + oz;
    const talkYaw = Math.PI + 0.55;
    const finalPlayerYaw = 0.25;

    player.position.set(playerX, groundY, playerZ);
    player.velocity.set(0, 0, 0);
    player.rotationY = talkYaw;
    player.mesh.visible = true;
    player.mesh.position.copy(player.position);
    player.mesh.rotation.set(0, talkYaw, 0);

    this.shots = [
      {
        start: 0.0,
        end: 4.5,
        camStart: new THREE.Vector3(36.0 + ox, 4.5, 96.0 + oz),
        camEnd: new THREE.Vector3(41.5 + ox, 2.1, 101.2 + oz),
        lookStart: new THREE.Vector3(44.5 + ox, 1.5, 105.0 + oz),
        lookEnd: new THREE.Vector3(45.2 + ox, 1.5, 105.6 + oz),
        fovStart: 50,
        fovEnd: 44,
        ease: easeInOutCubic,
        onUpdate: (_localT, dt) => {
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(lamarRig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(daughterRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      },
      {
        start: 4.5,
        end: 8.6,
        camStart: new THREE.Vector3(42.5 + ox, 1.85, 102.8 + oz),
        camEnd: new THREE.Vector3(
          playerX + Math.sin(finalPlayerYaw) * 4.2 + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55 + Math.sin(0.22) * 4.2,
          playerZ + Math.cos(finalPlayerYaw) * 4.2 - Math.sin(finalPlayerYaw) * 0.35
        ),
        lookStart: new THREE.Vector3(46.2 + ox, 1.5, 106.4 + oz),
        lookEnd: new THREE.Vector3(
          playerX + Math.cos(finalPlayerYaw) * 0.35,
          groundY + 1.55,
          playerZ - Math.sin(finalPlayerYaw) * 0.35
        ),
        fovStart: 44,
        fovEnd: 65,
        ease: easeInOutCubic,
        onUpdate: (localT, dt) => {
          player.rotationY = lerp(talkYaw - Math.PI * 2, finalPlayerYaw, easeInOutCubic(localT));
          player.mesh.rotation.y = player.rotationY;
          animateHumanoid(player.rig, dt, { moving: false, sprinting: false, aiming: false });
          animateHumanoid(lamarRig, dt, { moving: false, sprinting: false, aiming: false });
        }
      }
    ];

    this.subtitles = [
      {
        start: 0.4,
        end: 4.3,
        speaker: 'LAMAR',
        color: '#2ecc71',
        text: "Clean snatch! Don Moretti's phone is already blowing up—we hold all the cards now."
      },
      {
        start: 4.5,
        end: 8.2,
        speaker: 'YOU',
        color: '#f1c40f',
        text: 'Just wire my $25K cut, Lamar. Let the Moretti family sweat this one out.'
      }
    ];

    this.cues = [
      { time: 0.3, fired: false, action: () => this.game.audio.play('carChirp', 0.85) },
      { time: 4.4, fired: false, action: () => this.game.audio.play('missionPassed', 1.0) }
    ];

    this._startSequence(8.6, playerX, groundY, playerZ, finalPlayerYaw, onComplete);
  }

  /**
   * Mission 7 ("SKYHAMMER PURSUIT") Intro Cutscene:
   * 3-shot aerial briefing showcasing the gunship spooling up, Enzo Conti's armored
   * gold Infernus SV & escort SUVs peeling out on the boulevard, and cockpit target lock.
   */
  playSkyhammerIntroCutscene(heli, targetCar, escorts = [], onComplete = null) {
    this.cleanupTempObjects();
    this.setTitleCard(
      'SKYHAMMER PURSUIT',
      'AERIAL INTERCEPT — LOS SANTOS TO ESCOBAR INTL',
      'TACTICAL BRIEFING'
    );

    const { cameraController, hud, speedometer } = this.game;
    hud.hideActionPrompt();
    speedometer.hide();

    const hx = heli ? heli.position.x : -135;
    const hy = heli ? heli.position.y : 14.5;
    const hz = heli ? heli.position.z : -155;
    const hYaw = heli ? heli.rotationY : Math.PI;
    const hFwdX = -Math.sin(hYaw);
    const hFwdZ = -Math.cos(hYaw);
    const hRightX = Math.cos(hYaw);
    const hRightZ = -Math.sin(hYaw);

    const cx = targetCar ? targetCar.position.x : 180;
    const cy = targetCar ? targetCar.position.y : 0;
    const cz = targetCar ? targetCar.position.z : 0;

    // Spin helicopter rotor smoothly during Shot 1 & Shot 3
    const spinHeli = (dt) => {
      if (!heli) return;
      heli.rotorSpeed = Math.min(1.0, (heli.rotorSpeed || 0.35) + dt * 0.85);
      heli.rotorAngle += (2.5 + heli.rotorSpeed * 32.0) * dt;
      if (heli.model.mainRotor) heli.model.mainRotor.rotation.y = heli.rotorAngle;
      if (heli.model.tailRotor) heli.model.tailRotor.rotation.x = heli.rotorAngle * 1.85;
    };

    // Subtle convoy peel-out animation during Shot 2 (restored to start on completion)
    const origTargetPos = targetCar ? targetCar.position.clone() : null;
    const origEscortPos = escorts.map((e) => (e ? e.position.clone() : null));

    this.shots = [
      // Shot 1: Low-angle helipad hero shot of twin machine gun pods & spinning rotor
      {
        start: 0.0,
        end: 3.1,
        camStart: new THREE.Vector3(hx + hFwdX * 8.5 + hRightX * 4.5, hy + 2.2, hz + hFwdZ * 8.5 + hRightZ * 4.5),
        camEnd: new THREE.Vector3(hx + hFwdX * 7.2 - hRightX * 3.8, hy + 3.8, hz + hFwdZ * 7.2 - hRightZ * 3.8),
        lookStart: new THREE.Vector3(hx, hy + 1.8, hz),
        lookEnd: new THREE.Vector3(hx, hy + 2.2, hz),
        fovStart: 50,
        fovEnd: 46,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => spinHeli(dt)
      },
      // Shot 2: Street-level tracking shot of Enzo's gold Infernus SV & escort Baller SUVs
      {
        start: 3.1,
        end: 6.3,
        camStart: new THREE.Vector3(cx - 14, cy + 3.4, cz + 7.5),
        camEnd: new THREE.Vector3(cx - 26, cy + 5.2, cz + 4.5),
        lookStart: new THREE.Vector3(cx, cy + 1.1, cz),
        lookEnd: new THREE.Vector3(cx - 10, cy + 1.2, cz),
        fovStart: 52,
        fovEnd: 56,
        ease: easeOutCubic,
        onUpdate: (rawT, dt) => {
          spinHeli(dt);
          if (targetCar && origTargetPos) {
            targetCar.position.x = origTargetPos.x - rawT * 14;
            targetCar.mesh.position.copy(targetCar.position);
          }
          for (let i = 0; i < escorts.length; i++) {
            const e = escorts[i];
            if (e && origEscortPos[i]) {
              e.position.x = origEscortPos[i].x - rawT * 13.5;
              e.mesh.position.copy(e.position);
            }
          }
        }
      },
      // Shot 3: High behind-the-gunship tactical lock shot ready for liftoff
      {
        start: 6.3,
        end: 8.8,
        camStart: new THREE.Vector3(hx - hFwdX * 22 + hRightX * 6, hy + 11.5, hz - hFwdZ * 22 + hRightZ * 6),
        camEnd: new THREE.Vector3(hx - hFwdX * 15.5, hy + 7.2, hz - hFwdZ * 15.5),
        lookStart: new THREE.Vector3(hx + hFwdX * 12, hy + 1.0, hz + hFwdZ * 12),
        lookEnd: new THREE.Vector3(hx + hFwdX * 20, hy + 0.5, hz + hFwdZ * 20),
        fovStart: 58,
        fovEnd: 65,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => spinHeli(dt)
      }
    ];

    this.subtitles = [
      {
        start: 0.3,
        end: 3.0,
        speaker: 'LAMAR DAVIS',
        color: '#2ecc71',
        text: "Moretti's underboss Enzo Conti just jacked our courier! Spool up that gunship!"
      },
      {
        start: 3.2,
        end: 6.2,
        speaker: 'LAMAR DAVIS',
        color: '#2ecc71',
        text: "He's running a gold armored Infernus SV with two cartel SUVs—heading west for Ocean Bay Bridge!"
      },
      {
        start: 6.3,
        end: 8.6,
        speaker: 'YOU',
        color: '#f1c40f',
        text: "Rotors hot, twin rotary cannons armed. He won't make it to Escobar Airport."
      }
    ];

    this.cues = [
      { time: 0.2, fired: false, action: () => this.game.audio.play('radioComms', 0.9) },
      { time: 3.15, fired: false, action: () => this.game.audio.play('carChirp', 0.9) },
      { time: 6.35, fired: false, action: () => this.game.audio.play('missionStart', 0.85) }
    ];

    const hudEl = document.getElementById('hud-overlay');
    if (hudEl) hudEl.style.opacity = '0';
    this.overlayEl.classList.remove('cutscene-hidden');

    this.totalDuration = 8.8;
    this.elapsed = 0;
    this.isPlaying = true;

    this.onCompleteCallback = () => {
      this.cleanupTempObjects();
      if (targetCar && origTargetPos) {
        targetCar.position.copy(origTargetPos);
        targetCar.mesh.position.copy(origTargetPos);
      }
      for (let i = 0; i < escorts.length; i++) {
        const e = escorts[i];
        if (e && origEscortPos[i]) {
          e.position.copy(origEscortPos[i]);
          e.mesh.position.copy(origEscortPos[i]);
        }
      }
      this.camera.fov = 65;
      this.camera.updateProjectionMatrix();
      if (heli && cameraController) {
        cameraController.setMode('AIRCRAFT', heli.rotationY);
        cameraController.update(0.016, heli.position, heli.rotationY, heli.speed, heli.spec?.cameraDist || 15.0);
        speedometer.show(heli);
      }
      if (hudEl) hudEl.style.opacity = '1';
      this.overlayEl.classList.add('cutscene-hidden');
      if (onComplete) onComplete();
    };

    this.update(0);
  }

  /**
   * Isla Perdida Discovery Cutscene:
   * 6-shot recon briefing triggered on first approach (< 420m) that reveals
   * the uncharted cartel island, smuggling airstrip & patrols, hilltop HQ,
   * Don Carlos "El Patron" Mendoza in his 3F command office, the $25K vault,
   * and the rooftop Maverick extraction chopper — preserving the player's
   * exact live vehicle/aircraft/foot state on completion.
   */
  playIslaPerdidaIntro(onComplete = null) {
    this.cleanupTempObjects();

    const { player, cameraController, hud, speedometer, cartelSystem, cartelIsland } = this.game;
    hud.hideActionPrompt();
    speedometer.hide();
    this.game.audio?.updateEngine?.(0, 0, false);
    this.game.audio?.updateTires?.(0);

    // Snapshot player's live craft or on-foot state without ejecting or moving them
    const inVehicle = !!(player.inVehicle && player.currentVehicle);
    const activeTarget = inVehicle ? player.currentVehicle : player;
    const isAircraft = !!(inVehicle && activeTarget.isAircraft);
    const tx = activeTarget.position.x;
    const ty = activeTarget.position.y;
    const tz = activeTarget.position.z;
    const yaw = activeTarget.rotationY || 0;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);

    let shot6CamStart;
    let shot6CamEnd;
    let shot6Look;

    if (isAircraft) {
      const dist = activeTarget.spec?.cameraDist || 15.0;
      shot6CamStart = new THREE.Vector3(tx - sinY * 10 + cosY * 14, ty + 5.5, tz - cosY * 10 - sinY * 14);
      shot6CamEnd = new THREE.Vector3(tx + sinY * dist, ty + 4.8, tz + cosY * dist);
      shot6Look = new THREE.Vector3(tx, ty + 1.2, tz);
    } else if (inVehicle) {
      shot6CamStart = new THREE.Vector3(tx - sinY * 5 + cosY * 6.5, ty + 2.4, tz - cosY * 5 - sinY * 6.5);
      shot6CamEnd = new THREE.Vector3(tx + sinY * 6.8, ty + 2.6, tz + cosY * 6.8);
      shot6Look = new THREE.Vector3(tx, ty + 1.1, tz);
    } else {
      shot6CamStart = new THREE.Vector3(tx - sinY * 2.5 + cosY * 3.8, ty + 1.85, tz - cosY * 2.5 - sinY * 3.8);
      shot6CamEnd = new THREE.Vector3(
        tx + sinY * 4.2 + cosY * 0.35,
        ty + 1.55 + Math.sin(0.22) * 4.2,
        tz + cosY * 4.2 - sinY * 0.35
      );
      shot6Look = new THREE.Vector3(tx + cosY * 0.35, ty + 1.55, tz - sinY * 0.35);
    }

    const animateIslandLife = (dt, spinMaverick = false, spinPlayerCraft = false) => {
      const npcs = cartelSystem?.npcs || [];
      for (let i = 0; i < npcs.length; i++) {
        const p = npcs[i];
        if (!p || !p.rig || p.state === 'DEAD' || p.state === 'RAGDOLL') continue;
        if (p.cartelRole === 'escort') {
          animateHumanoid(p.rig, dt, {
            sassyIdle: true,
            moving: false,
            lookYaw: Math.sin(this.elapsed * 1.4 + p.homePos.x) * 0.25
          });
        } else {
          animateHumanoid(p.rig, dt, {
            moving: false,
            sprinting: false,
            aiming: false,
            lookYaw: Math.sin(this.elapsed * 1.1 + p.homePos.z) * 0.3
          });
        }
      }

      if (cartelSystem?.vaultBeacon && cartelSystem.vaultBeacon.visible) {
        cartelSystem.vaultBeacon.rotation.y += dt * 1.8;
      }

      if (spinMaverick && cartelIsland?.islandAircrafts) {
        for (const ac of cartelIsland.islandAircrafts) {
          if (ac?.model?.mainRotor) {
            ac.rotorAngle = (ac.rotorAngle || 0) + 6.5 * dt;
            ac.model.mainRotor.rotation.y = ac.rotorAngle;
            if (ac.model.tailRotor) {
              ac.model.tailRotor.rotation.x = ac.rotorAngle * 1.85;
            }
          }
        }
      }

      if (spinPlayerCraft && isAircraft && activeTarget?.model) {
        if (activeTarget.model.mainRotor) {
          activeTarget.rotorAngle = (activeTarget.rotorAngle || 0) + 12.0 * dt;
          activeTarget.model.mainRotor.rotation.y = activeTarget.rotorAngle;
          if (activeTarget.model.tailRotor) {
            activeTarget.model.tailRotor.rotation.x = activeTarget.rotorAngle * 1.85;
          }
        } else if (activeTarget.model.propeller) {
          activeTarget.model.propeller.rotation.z += 22.0 * dt;
        } else if (activeTarget.model.props) {
          for (const pr of activeTarget.model.props) {
            pr.rotation.z += 22.0 * dt;
          }
        }
      }
    };

    const cx = CARTEL_ISLAND.cx;
    const cz = CARTEL_ISLAND.cz;

    this.shots = [
      // Shot 1 (0.0s - 4.2s): High aerial reveal descending onto Isla Perdida
      {
        start: 0.0,
        end: 4.2,
        camStart: new THREE.Vector3(cx - 55, 62, cz - 245),
        camEnd: new THREE.Vector3(cx - 115, 36, cz - 140),
        lookStart: new THREE.Vector3(cx, 12, cz),
        lookEnd: new THREE.Vector3(cx - 60, 10, cz - 10),
        fovStart: 56,
        fovEnd: 52,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, false, false)
      },
      // Shot 2 (4.2s - 8.2s): Smuggling airstrip, hangar, jungle Jeep & watchtower perimeter
      {
        start: 4.2,
        end: 8.2,
        camStart: new THREE.Vector3(cx - 112, 14.5, cz - 58),
        camEnd: new THREE.Vector3(cx - 122, 7.2, cz + 28),
        lookStart: new THREE.Vector3(cx - 148, 4.5, cz - 10),
        lookEnd: new THREE.Vector3(cx - 146, 3.8, cz + 14),
        fovStart: 50,
        fovEnd: 46,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, false, false)
      },
      // Shot 3 (8.2s - 12.2s): Hilltop Cartel HQ (El Palacio Perdido), courtyard & terraces
      {
        start: 8.2,
        end: 12.2,
        camStart: new THREE.Vector3(cx - 16, 13.5, cz - 46),
        camEnd: new THREE.Vector3(cx + 12, 20.5, cz - 26),
        lookStart: new THREE.Vector3(cx + 2, 11.5, cz - 14),
        lookEnd: new THREE.Vector3(cx - 2, 17.5, cz - 12),
        fovStart: 50,
        fovEnd: 46,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, false, false)
      },
      // Shot 4 (12.2s - 16.8s): 3F Boss Office — Don Carlos "El Patron" Mendoza, bodyguards & vault
      {
        start: 12.2,
        end: 16.8,
        camStart: new THREE.Vector3(cx + 5.2, 20.1, cz - 0.8),
        camEnd: new THREE.Vector3(cx - 4.2, 19.9, cz + 1.8),
        lookStart: new THREE.Vector3(cx + 0.4, 19.65, cz + 7.2),
        lookEnd: new THREE.Vector3(cx - 2.6, 19.55, cz + 7.6),
        fovStart: 44,
        fovEnd: 46,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, false, false)
      },
      // Shot 5 (16.8s - 20.4s): Rooftop H Helipad & Buckingham Maverick extraction chopper
      {
        start: 16.8,
        end: 20.4,
        camStart: new THREE.Vector3(cx + 12.5, 25.4, cz - 10.5),
        camEnd: new THREE.Vector3(cx - 13.5, 26.8, cz - 8.5),
        lookStart: new THREE.Vector3(cx - 2.0, 24.0, cz + 1.0),
        lookEnd: new THREE.Vector3(cx - 2.0, 24.3, cz + 1.0),
        fovStart: 48,
        fovEnd: 52,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, true, false)
      },
      // Shot 6 (20.4s - 22.4s): Smooth hand-off back to player's live craft or character
      {
        start: 20.4,
        end: 22.4,
        camStart: shot6CamStart,
        camEnd: shot6CamEnd,
        lookStart: shot6Look,
        lookEnd: shot6Look,
        fovStart: 54,
        fovEnd: 65,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, false, true)
      }
    ];

    this.titleWindows = [
      {
        start: 0.4,
        end: 3.9,
        main: 'ISLA PERDIDA',
        sub: 'UNCHARTED CARTEL STRONGHOLD — SOUTH-WEST OCEAN',
        badge: 'RECON BRIEFING'
      },
      {
        start: 12.5,
        end: 16.3,
        main: 'DON CARLOS "EL PATRON" MENDOZA',
        sub: 'CARTEL KINGPIN — 3F COMMAND OFFICE & $25,000 VAULT',
        badge: 'HIGH-VALUE TARGET'
      }
    ];

    this.subtitles = [
      {
        start: 0.3,
        end: 4.1,
        speaker: 'LAMAR DAVIS (SAT-PHONE)',
        color: '#2ecc71',
        text: "Wait up—you're closing in on Isla Perdida. Off every Vice City map, straight cartel fortress."
      },
      {
        start: 4.3,
        end: 8.1,
        speaker: 'LAMAR DAVIS (SAT-PHONE)',
        color: '#2ecc71',
        text: "Smugglers run drops out of that jungle airstrip & NE dock—watchtower snipers and 4x4 Jeep patrols cover every trail."
      },
      {
        start: 8.3,
        end: 12.1,
        speaker: 'LAMAR DAVIS (SAT-PHONE)',
        color: '#2ecc71',
        text: "Inside El Palacio Perdido it's three floors deep: narcotics cutting labs below, neon VIP suites above."
      },
      {
        start: 12.3,
        end: 16.7,
        speaker: 'LAMAR DAVIS (SAT-PHONE)',
        color: '#2ecc71',
        text: 'Top floor belongs to Don Carlos "El Patron" Mendoza. Drop him and his bodyguards to crack the $25,000 steel vault.'
      },
      {
        start: 16.9,
        end: 20.3,
        speaker: 'LAMAR DAVIS (SAT-PHONE)',
        color: '#2ecc71',
        text: 'Once the safe is empty, sprint up to the rooftop helipad and boost his Maverick out of there!'
      },
      {
        start: 20.4,
        end: 22.3,
        speaker: 'YOU',
        color: '#f1c40f',
        text: 'A whole cartel island to ourselves... Time to pay El Patron a visit.'
      }
    ];

    this.cues = [
      { time: 0.25, fired: false, action: () => this.game.audio?.play?.('radioComms', 0.9) },
      { time: 12.3, fired: false, action: () => this.game.audio?.play?.('radioComms', 0.85) },
      { time: 20.4, fired: false, action: () => this.game.audio?.play?.('missionStart', 0.85) }
    ];

    const hudEl = document.getElementById('hud-overlay');
    if (hudEl) hudEl.style.opacity = '0';
    this.overlayEl.classList.remove('cutscene-hidden');

    this.totalDuration = 22.4;
    this.elapsed = 0;
    this.isPlaying = true;

    this.onCompleteCallback = () => {
      this.cleanupTempObjects();

      this.camera.fov = 65;
      this.camera.updateProjectionMatrix();

      if (cameraController) {
        if (inVehicle) {
          cameraController.setMode(isAircraft ? 'AIRCRAFT' : 'VEHICLE', activeTarget.rotationY);
          cameraController.update(
            0.016,
            activeTarget.position,
            activeTarget.rotationY,
            activeTarget.speed || 0,
            activeTarget.spec?.cameraDist || 0
          );
          speedometer.show(activeTarget.modelName);
        } else {
          cameraController.setMode('FOOT', player.rotationY);
          cameraController.pitch = 0.22;
          cameraController.pivot.set(player.position.x, player.position.y + 1.55, player.position.z);
          cameraController.update(0.016, player.position, player.rotationY, 0);
        }
      }

      if (hudEl) hudEl.style.opacity = '1';
      this.overlayEl.classList.add('cutscene-hidden');

      hud?.showToast?.(
        'ISLA PERDIDA DISCOVERED — ELIMINATE EL PATRON & RAID THE 3F VAULT ($25,000)',
        5000
      );

      if (onComplete) onComplete();
    };

    this.update(0);
  }

  /**
   * Malibu Nightclub Romance & Kiss Reel (~24s).
   * Stages the player walking up outside The Malibu Club at night,
   * chatting with a club regular, asking for a kiss, and executing
   * the paired 0.46m kiss choreography with floating hearts.
   */
  playMalibuRomanceReel(onComplete = null, options = {}) {
    this.cleanupTempObjects();
    this.hideOverlay = !!options.hideOverlay;
    this.setTitleCard(
      'MALIBU NIGHTCLUB',
      'VICE CITY — AFTER HOURS',
      'ROMANCE REEL'
    );

    const { player, police, hud, speedometer, skyAndLighting, romance, audio } = this.game;
    if (player.inVehicle && player.currentVehicle) {
      player.exitVehicle();
    }
    if (police) police.clearPolice();
    speedometer?.hide?.();
    hud?.hideActionPrompt?.();

    if (skyAndLighting) {
      skyAndLighting.timeOfDay = 22.5; // Neon night lighting
    }

    const groundY = CURB_H;
    const girlX = 131.5;
    const girlZ = -13.0;
    const startPlayerX = 124.2;
    const chatPlayerX = 130.15;
    const kissPlayerX = 131.04; // 0.46m separation from girlX (131.5)
    const midX = (kissPlayerX + girlX) * 0.5;

    // Hide any ambient pedestrians (e.g. Malibu Club regulars at 131.5, -13.0) near the stage
    const hiddenPeds = [];
    const pedList = this.game.pedestrians?.pedestrians;
    if (Array.isArray(pedList)) {
      for (const ped of pedList) {
        if (!ped?.mesh || !ped?.position) continue;
        const d = Math.hypot(ped.position.x - girlX, ped.position.z - girlZ);
        if (d < 7.0 && ped.mesh.visible) {
          hiddenPeds.push(ped);
          ped.mesh.visible = false;
        }
      }
    }

    // Hide player weapon during romance reel
    const weaponSocket = player.rig?.weaponSocket;
    const prevWeaponVisible = weaponSocket ? weaponSocket.visible : true;
    if (weaponSocket) weaponSocket.visible = false;

    const girlRig = createHumanoid({
      gender: 'female',
      seed: 42,
      outfit: 'dress'
    });
    girlRig.root.position.set(girlX, groundY, girlZ);
    girlRig.root.rotation.y = Math.PI / 2; // Facing -X toward approaching player
    this.scene.add(girlRig.root);
    this.tempObjects.push(girlRig.root);

    // Neon club entrance fill lights so both characters & faces read clearly on mobile
    const neonFill = new THREE.PointLight(0xff80d5, 14, 22, 1.5);
    neonFill.position.set(130.8, groundY + 3.2, -14.8);
    this.scene.add(neonFill);
    this.tempObjects.push(neonFill);

    const warmKey = new THREE.PointLight(0xfff0e0, 8, 16, 1.5);
    warmKey.position.set(128.5, groundY + 2.4, -15.2);
    this.scene.add(warmKey);
    this.tempObjects.push(warmKey);

    player.position.set(startPlayerX, groundY, girlZ);
    player.velocity.set(0, 0, 0);
    player.rotationY = -Math.PI / 2; // Facing +X toward girl & Malibu Club
    player.mesh.visible = true;
    player.mesh.position.copy(player.position);
    player.mesh.rotation.set(0, player.rotationY, 0);

    let heartTimer = 0;
    let kissSfxPlayed = false;

    this.shots = [
      {
        // Shot 1 (0 - 4.5s): Wide neon Malibu Club + player walking up
        start: 0,
        end: 4.5,
        camStart: new THREE.Vector3(119.5, groundY + 3.0, -20.5),
        camEnd: new THREE.Vector3(124.8, groundY + 2.0, -16.2),
        lookStart: new THREE.Vector3(133.0, groundY + 3.8, -22.0),
        lookEnd: new THREE.Vector3(130.6, groundY + 1.35, -13.0),
        fovStart: 56,
        fovEnd: 50,
        ease: easeInOutCubic,
        onUpdate: (t, dt) => {
          const px = lerp(startPlayerX, chatPlayerX, t);
          player.position.set(px, groundY, girlZ);
          player.mesh.position.copy(player.position);
          animateHumanoid(player.rig, dt, { moving: true, sprinting: false });
          animateHumanoid(girlRig, dt, { moving: false });
        }
      },
      {
        // Shot 2 (4.5 - 11.0s): Chatting outside the club
        start: 4.5,
        end: 11.0,
        camStart: new THREE.Vector3(128.4, groundY + 1.62, -15.4),
        camEnd: new THREE.Vector3(129.6, groundY + 1.56, -14.7),
        lookStart: new THREE.Vector3(130.9, groundY + 1.42, -13.0),
        lookEnd: new THREE.Vector3(131.0, groundY + 1.44, -13.0),
        fovStart: 48,
        fovEnd: 44,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => {
          player.position.set(chatPlayerX, groundY, girlZ);
          player.mesh.position.copy(player.position);
          animateHumanoid(player.rig, dt, { moving: false });
          animateHumanoid(girlRig, dt, { moving: false });
        }
      },
      {
        // Shot 3 (11.0 - 16.0s): Flirting & asking for a kiss, stepping closer
        start: 11.0,
        end: 16.0,
        camStart: new THREE.Vector3(129.8, groundY + 1.55, -14.6),
        camEnd: new THREE.Vector3(130.6, groundY + 1.52, -14.3),
        lookStart: new THREE.Vector3(131.1, groundY + 1.45, -13.0),
        lookEnd: new THREE.Vector3(midX, groundY + 1.48, -13.0),
        fovStart: 44,
        fovEnd: 40,
        ease: easeInOutCubic,
        onUpdate: (t, dt) => {
          const stepT = clamp((t - 0.55) / 0.45, 0, 1);
          const px = lerp(chatPlayerX, kissPlayerX, easeInOutCubic(stepT));
          player.position.set(px, groundY, girlZ);
          player.mesh.position.copy(player.position);
          animateHumanoid(player.rig, dt, { moving: stepT > 0 && stepT < 1 });
          animateHumanoid(girlRig, dt, { moving: false });
        }
      },
      {
        // Shot 4 (16.0 - 24.0s): Paired 0.46m kiss choreography + orbiting camera + hearts
        start: 16.0,
        end: 24.0,
        camStart: new THREE.Vector3(midX - 1.4, groundY + 1.55, -14.6),
        camEnd: new THREE.Vector3(midX + 1.4, groundY + 1.62, -14.6),
        lookStart: new THREE.Vector3(midX, groundY + 1.48, -13.0),
        lookEnd: new THREE.Vector3(midX, groundY + 1.52, -13.0),
        fovStart: 40,
        fovEnd: 44,
        ease: easeInOutCubic,
        onUpdate: (t, dt) => {
          player.position.set(kissPlayerX, groundY, girlZ);
          player.mesh.position.copy(player.position);
          girlRig.root.position.set(girlX, groundY, girlZ);

          const kissProgress = clamp(t, 0, 1);
          animateHumanoid(player.rig, dt, { kissing: true, kissRole: 'initiator', kissProgress });
          animateHumanoid(girlRig, dt, { kissing: true, kissRole: 'receiver', kissProgress });

          // Orbit smoothly around the couple
          const orbitAngle = lerp(-0.85, 0.85, easeInOutCubic(t));
          const orbitRadius = 2.05;
          this.shots[3].camStart.set(midX + Math.sin(orbitAngle) * orbitRadius, groundY + 1.54, girlZ - Math.cos(orbitAngle) * orbitRadius);
          this.shots[3].camEnd.copy(this.shots[3].camStart);

          if (!kissSfxPlayed && kissProgress >= 0.25) {
            kissSfxPlayed = true;
            audio?.playKissSound?.();
          }
          if (kissProgress >= 0.2 && kissProgress <= 0.85 && romance) {
            heartTimer -= dt;
            if (heartTimer <= 0) {
              heartTimer = 0.2;
              romance._midPos.set(midX, groundY, girlZ);
              romance.spawnHeartParticle();
            }
          }
        }
      }
    ];

    this.cues = [
      {
        time: 4.7,
        fired: false,
        action: () => romance?.showDialogue?.('Maya', 'Hey handsome~ Buying me a drink, or just staring?', true, 3200)
      },
      {
        time: 8.1,
        fired: false,
        action: () => romance?.showDialogue?.('You', 'You look amazing under these neon lights~', false, 2900)
      },
      {
        time: 11.4,
        fired: false,
        action: () => romance?.showDialogue?.('You', 'Can I get a quick kiss? ;)', false, 2200)
      },
      {
        time: 13.8,
        fired: false,
        action: () => romance?.showDialogue?.('Maya', 'Mmm... come right here, handsome~', true, 2600)
      },
      {
        time: 16.5,
        fired: false,
        action: () => romance?.hideDialogue?.()
      }
    ];

    this.subtitles = options.hideOverlay ? [] : [
      { start: 4.7, end: 8.0, speaker: 'MAYA', color: '#ff66cc', text: 'Hey handsome~ Buying me a drink, or just staring?' },
      { start: 8.1, end: 11.2, speaker: 'YOU', color: '#00e5ff', text: 'You look amazing under these neon lights~' },
      { start: 11.4, end: 13.7, speaker: 'YOU', color: '#00e5ff', text: 'Can I get a quick kiss?' },
      { start: 13.8, end: 16.4, speaker: 'MAYA', color: '#ff66cc', text: 'Mmm... come right here, handsome~' }
    ];

    this._startSequence(24.0, kissPlayerX, groundY, girlZ, -Math.PI / 2, () => {
      romance?.hideDialogue?.();
      for (const ped of hiddenPeds) {
        if (ped?.mesh) ped.mesh.visible = true;
      }
      if (weaponSocket) weaponSocket.visible = prevWeaponVisible;
      if (onComplete) onComplete();
    });
  }

  /**
   * Secret Cartel Island ("Isla Perdida") Raid Reel (26.0s):
   * 6-shot showcase of the uncharted island, smuggling airstrip + Dodo + 4x4 Jeep,
   * 3-story El Palacio Perdido HQ, El Patron & bodyguards in the 3F command office,
   * the $25,000 3F steel vault, and the rooftop Buckingham Maverick escape chopper.
   */
  playCartelIslandReel(onComplete = null, options = {}) {
    this.cleanupTempObjects();
    this.hideOverlay = !!options.hideOverlay;
    this.setTitleCard(
      'ISLA PERDIDA',
      'UNCHARTED CARTEL STRONGHOLD',
      'CARTEL RAID REEL'
    );

    const { player, police, hud, speedometer, skyAndLighting, cartelSystem, cartelIsland } = this.game;
    if (player.inVehicle && player.currentVehicle) {
      player.exitVehicle();
    }
    if (police) police.clearPolice();
    speedometer?.hide?.();
    hud?.hideActionPrompt?.();

    const prevPlayerVisible = player.mesh.visible;
    player.mesh.visible = false;

    if (skyAndLighting) {
      skyAndLighting.timeOfDay = 16.4;
    }

    const cx = CARTEL_ISLAND.cx;
    const cz = CARTEL_ISLAND.cz;

    // Face El Patron and his 3F bodyguards toward -Z (toward the camera) and center them for 9:16 framing
    const savedBossStates = [];
    if (Array.isArray(cartelSystem?.npcs)) {
      let guardIdx = 0;
      for (const npc of cartelSystem.npcs) {
        if (npc && (npc.cartelRole === 'boss' || npc.cartelRole === 'bodyguard')) {
          savedBossStates.push({
            npc,
            rotationY: npc.rotationY,
            meshRotY: npc.mesh?.rotation?.y ?? 0,
            pos: npc.position.clone()
          });
          npc.rotationY = 0;
          if (npc.mesh) npc.mesh.rotation.y = 0;
          if (npc.cartelRole === 'boss') {
            npc.position.set(cx, 18.15, cz + 3.6);
          } else {
            const gx = guardIdx === 0 ? cx - 2.15 : cx + 2.15;
            npc.position.set(gx, 18.15, cz + 4.3);
            guardIdx++;
          }
          if (npc.mesh) npc.mesh.position.copy(npc.position);
        }
      }
    }

    // Interior mobile-readability key lights
    const officeKeyLight = new THREE.PointLight(0xffe8c2, 24, 22, 1.4);
    officeKeyLight.position.set(cx, 21.4, cz + 3.5);
    this.scene.add(officeKeyLight);
    this.tempObjects.push(officeKeyLight);

    const vaultKeyLight = new THREE.PointLight(0xfff2cc, 22, 16, 1.4);
    vaultKeyLight.position.set(cx - 10.0, 21.2, cz + 9.0);
    this.scene.add(vaultKeyLight);
    this.tempObjects.push(vaultKeyLight);

    const animateIslandLife = (dt, spinMaverick = false) => {
      if (skyAndLighting) {
        skyAndLighting.timeOfDay = 16.4;
      }

      const npcs = cartelSystem?.npcs || [];
      for (let i = 0; i < npcs.length; i++) {
        const p = npcs[i];
        if (!p || !p.rig || p.state === 'DEAD' || p.state === 'RAGDOLL') continue;
        animateHumanoid(p.rig, dt, {
          sassyIdle: p.cartelRole === 'escort',
          moving: false,
          lookYaw: Math.sin(this.elapsed * 1.2 + p.homePos.x) * 0.22
        });
      }

      if (cartelSystem?.vaultBeacon) {
        cartelSystem.vaultBeacon.visible = true;
        cartelSystem.vaultBeacon.rotation.y = this.elapsed * 2.4;
        cartelSystem.vaultBeacon.position.y =
          (cartelSystem._vaultBeaconBaseY ?? 19.5) + Math.sin(this.elapsed * 3.5) * 0.12;
        if (cartelSystem.vaultBeacon.material) {
          cartelSystem.vaultBeacon.material.color.setHex(0xfacc15);
          cartelSystem.vaultBeacon.material.emissive.setHex(0xca8a04);
        }
      }

      if (spinMaverick && cartelIsland?.islandAircrafts) {
        for (const ac of cartelIsland.islandAircrafts) {
          if (ac?.model?.mainRotor) {
            ac.rotorAngle = (ac.rotorAngle || 0) + 12.0 * dt;
            ac.model.mainRotor.rotation.y = ac.rotorAngle;
            if (ac.model.tailRotor) {
              ac.model.tailRotor.rotation.x = ac.rotorAngle * 1.85;
            }
          }
        }
      }
    };

    this.shots = [
      // Shot 1 (0.0s - 4.4s): Aerial Tropical Island Reveal
      {
        start: 0.0,
        end: 4.4,
        camStart: new THREE.Vector3(cx - 50, 56, cz - 230),
        camEnd: new THREE.Vector3(cx - 95, 30, cz - 130),
        lookStart: new THREE.Vector3(cx - 10, 12, cz),
        lookEnd: new THREE.Vector3(cx - 45, 11, cz - 10),
        fovStart: 56,
        fovEnd: 50,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, false)
      },
      // Shot 2 (4.4s - 8.8s): Smuggling Airstrip, Dodo Seaplane & Custom Blender 4x4 Jeep
      {
        start: 4.4,
        end: 8.8,
        camStart: new THREE.Vector3(cx - 122, 8.0, cz - 26),
        camEnd: new THREE.Vector3(cx - 128, 3.8, cz + 26),
        lookStart: new THREE.Vector3(cx - 145, 3.0, cz - 12),
        lookEnd: new THREE.Vector3(cx - 144, 2.7, cz + 18),
        fovStart: 50,
        fovEnd: 44,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, false)
      },
      // Shot 3 (8.8s - 13.4s): Hilltop 3-Story El Palacio Perdido HQ & Guarded Courtyard
      {
        start: 8.8,
        end: 13.4,
        camStart: new THREE.Vector3(cx - 18, 13.5, cz - 48),
        camEnd: new THREE.Vector3(cx + 16, 19.5, cz - 30),
        lookStart: new THREE.Vector3(cx + 2, 12.5, cz - 16),
        lookEnd: new THREE.Vector3(cx, 16.0, cz - 6),
        fovStart: 50,
        fovEnd: 45,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, false)
      },
      // Shot 4 (13.4s - 17.8s): 3F Command Office: El Patron & Armed Bodyguards
      {
        start: 13.4,
        end: 17.8,
        camStart: new THREE.Vector3(cx + 2.8, 19.8, cz - 1.2),
        camEnd: new THREE.Vector3(cx - 2.4, 19.65, cz - 0.5),
        lookStart: new THREE.Vector3(cx, 19.15, cz + 3.8),
        lookEnd: new THREE.Vector3(cx, 19.2, cz + 3.8),
        fovStart: 46,
        fovEnd: 42,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, false)
      },
      // Shot 5 (17.8s - 21.6s): 3F Steel Vault Room ($25,000 Loot & Gold Beacon)
      {
        start: 17.8,
        end: 21.6,
        camStart: new THREE.Vector3(cx - 5.6, 19.95, cz + 8.8),
        camEnd: new THREE.Vector3(cx - 8.7, 19.75, cz + 9.0),
        lookStart: new THREE.Vector3(cx - 11.4, 19.35, cz + 9.2),
        lookEnd: new THREE.Vector3(cx - 11.8, 19.3, cz + 9.2),
        fovStart: 46,
        fovEnd: 42,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, false)
      },
      // Shot 6 (21.6s - 26.0s): Rooftop H Helipad & Custom Blender Buckingham Maverick
      {
        start: 21.6,
        end: 26.0,
        camStart: new THREE.Vector3(cx + 8.5, 25.2, cz - 9.5),
        camEnd: new THREE.Vector3(cx - 12.5, 27.0, cz - 7.5),
        lookStart: new THREE.Vector3(cx - 2.0, 24.2, cz + 1.0),
        lookEnd: new THREE.Vector3(cx - 2.0, 24.4, cz + 1.0),
        fovStart: 48,
        fovEnd: 54,
        ease: easeInOutCubic,
        onUpdate: (_t, dt) => animateIslandLife(dt, true)
      }
    ];

    this.cues = [];
    this.subtitles = [];

    this._startSequence(26.0, cx, 9.2, cz - 36, 0, () => {
      player.mesh.visible = prevPlayerVisible;
      for (const saved of savedBossStates) {
        if (saved.npc) {
          saved.npc.rotationY = saved.rotationY;
          saved.npc.position.copy(saved.pos);
          if (saved.npc.mesh) {
            saved.npc.mesh.rotation.y = saved.meshRotY;
            saved.npc.mesh.position.copy(saved.pos);
          }
        }
      }
      if (onComplete) onComplete();
    });
  }

  _startSequence(duration, finalPlayerX, groundY, finalPlayerZ, finalPlayerYaw, onComplete) {
    const { player, cameraController } = this.game;
    this.totalDuration = duration;
    this.elapsed = 0;
    this.isPlaying = true;

    if (!this.hideOverlay) {
      this.overlayEl.classList.remove('cutscene-hidden');
    } else {
      this.overlayEl.classList.add('cutscene-hidden');
    }
    const hudEl = document.getElementById('hud-overlay');
    if (hudEl) hudEl.style.opacity = '0';

    cameraController.setMode('FOOT', finalPlayerYaw);
    cameraController.pitch = 0.22;
    cameraController.pivot.set(finalPlayerX, groundY + 1.55, finalPlayerZ);

    this.onCompleteCallback = () => {
      this.cleanupTempObjects();

      player.position.set(finalPlayerX, groundY, finalPlayerZ);
      player.velocity.set(0, 0, 0);
      player.rotationY = finalPlayerYaw;
      player.mesh.position.copy(player.position);
      player.mesh.rotation.set(0, finalPlayerYaw, 0);

      this.camera.fov = 65;
      this.camera.updateProjectionMatrix();
      cameraController.setMode('FOOT', finalPlayerYaw);
      cameraController.pitch = 0.22;
      cameraController.pivot.set(finalPlayerX, groundY + 1.55, finalPlayerZ);
      cameraController.update(0.016, player.position, player.rotationY, 0);

      if (hudEl) hudEl.style.opacity = '1';
      this.overlayEl.classList.add('cutscene-hidden');

      if (onComplete) onComplete();
    };

    this.update(0);
  }

  skip() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    if (this.onCompleteCallback) {
      const cb = this.onCompleteCallback;
      this.onCompleteCallback = null;
      cb();
    }
  }

  update(dt) {
    if (!this.isPlaying) return;

    if (this.skipHintEl) {
      const isMobile = document.body.classList.contains('mobile-mode');
      const nextHint = isMobile
        ? 'TAP HERE TO <span>SKIP CUTSCENE ⏭</span>'
        : 'PRESS <span>[SPACE]</span> OR <span>[ENTER]</span> TO SKIP';
      if (this._lastSkipHint !== nextHint) {
        this._lastSkipHint = nextHint;
        this.skipHintEl.innerHTML = nextHint;
      }
    }

    // Allow player to skip with Space or Enter (after 0.35s debounce)
    if (this.elapsed > 0.35) {
      const input = this.game.input;
      if (input.wasKeyJustPressed('Space') || input.wasKeyJustPressed('Enter')) {
        this.skip();
        return;
      }
    }

    this.elapsed += dt;

    // Trigger one-shot audio/event cues
    for (const cue of this.cues) {
      if (!cue.fired && this.elapsed >= cue.time) {
        cue.fired = true;
        cue.action();
      }
    }

    // Title card visibility (supports custom multi-window title cards or default Shot 1 window)
    if (this.titleCardEl) {
      if (this.titleWindows && this.titleWindows.length > 0) {
        const activeTitle = this.titleWindows.find((w) => this.elapsed >= w.start && this.elapsed <= w.end);
        if (activeTitle) {
          this.setTitleCard(activeTitle.main, activeTitle.sub, activeTitle.badge || 'CINEMATIC');
          this.titleCardEl.classList.add('visible');
        } else {
          this.titleCardEl.classList.remove('visible');
        }
      } else {
        const showTitle = this.elapsed >= 0.35 && this.elapsed <= 3.35;
        this.titleCardEl.classList.toggle('visible', showTitle);
      }
    }

    // Subtitle update
    if (this.subtitleEl) {
      const activeSub = this.subtitles.find((s) => this.elapsed >= s.start && this.elapsed <= s.end);
      if (activeSub) {
        this.subtitleEl.innerHTML = `<span class="cutscene-speaker" style="color:${activeSub.color}">${activeSub.speaker}:</span> ${activeSub.text}`;
        this.subtitleEl.classList.add('visible');
      } else {
        this.subtitleEl.classList.remove('visible');
      }
    }

    // Evaluate active camera shot
    const shot =
      this.shots.find((s) => this.elapsed >= s.start && this.elapsed <= s.end) ||
      this.shots[this.shots.length - 1];

    if (shot) {
      const span = Math.max(0.001, shot.end - shot.start);
      const rawT = clamp((this.elapsed - shot.start) / span, 0, 1);
      const easedT = shot.ease ? shot.ease(rawT) : rawT;

      this._camPos.lerpVectors(shot.camStart, shot.camEnd, easedT);
      this._lookPos.lerpVectors(shot.lookStart, shot.lookEnd, easedT);

      // Subtle handheld cinematic breathing motion
      const breathe = shot === this.shots[this.shots.length - 1] ? 1 - rawT : 1.0;
      this._camPos.y += Math.sin(this.elapsed * 2.1) * 0.025 * breathe;

      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._lookPos);

      const fov = lerp(shot.fovStart ?? 55, shot.fovEnd ?? 55, easedT);
      if (Math.abs(this.camera.fov - fov) > 0.05) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }

      if (shot.onUpdate) {
        shot.onUpdate(rawT, dt);
      }
    }

    if (this.elapsed >= this.totalDuration) {
      this.skip();
    }
  }
}
