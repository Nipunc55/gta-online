import * as THREE from 'three';
import { GameRenderer } from './core/Renderer.js';
import { CameraController } from './core/CameraController.js';
import { CutsceneDirector } from './core/CutsceneDirector.js';
import { ReelRecorder } from './core/ReelRecorder.js';
import { InputManager } from './core/InputManager.js';
import { AudioManager } from './core/AudioManager.js';
import { EventBus } from './core/EventBus.js';

import { CityLayout, CARTEL_ISLAND } from './world/CityLayout.js';
import { CartelIsland } from './world/CartelIsland.js';
import { BridgeGenerator } from './world/BridgeGenerator.js';
import { MapRenderer } from './world/MapRenderer.js';
import { AirportTrafficSystem } from './world/AirportTrafficSystem.js';
import { TrainSystem } from './world/TrainSystem.js';
import { CartelSystem } from './entities/CartelSystem.js';
import { StaticColliders } from './world/Collision.js';
import { Props } from './world/Props.js';
import { CityGenerator } from './world/CityGenerator.js';
import { SkyAndLighting } from './world/SkyAndLighting.js';
import { SkylineBeacons } from './world/SkylineBeacons.js';
import { DistantMountains } from './world/DistantMountains.js';

import { Player } from './entities/Player.js';
import { Vehicle } from './entities/Vehicle.js';
import { TrafficSystem } from './entities/TrafficSystem.js';
import { PedestrianSystem } from './entities/PedestrianSystem.js';
import { PoliceSystem } from './entities/PoliceSystem.js';
import { RomanceSystem } from './entities/RomanceSystem.js';

import { ImpactEffects } from './combat/ImpactEffects.js';
import { WeaponSystem } from './combat/WeaponSystem.js';

import { HUD } from './ui/HUD.js';
import { Speedometer } from './ui/Speedometer.js';
import { RadioWheel } from './ui/RadioWheel.js';
import { MissionManager } from './missions/MissionManager.js';
import { NetworkManager } from './network/NetworkManager.js';
import { RemotePlayerManager } from './network/RemotePlayerManager.js';
import { preloadHumanoidAnimations } from './entities/HumanoidModelGLB.js';
import { MobileControls, isTouchDevice } from './ui/MobileControls.js';

class Game {
  constructor() {
    this.canvas = document.getElementById('webgl-canvas');
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 1800);
    this._viewportH = new THREE.Vector2();

    this.isRunning = false;
    this.isPaused = false;
    this.isOrientationPaused = false;
    this.gameMode = 'story'; // 'story' | 'multiplayer'
    this.clock = new THREE.Clock();
    this.mobileControls = null;

    window.__game = this;
  }

  async init(onProgress = () => {}) {
    const yieldFrame = () => new Promise((r) => requestAnimationFrame(r));
    const urlParams = new URLSearchParams(window.location.search);
    const reelName = urlParams.get('reel');

    onProgress(8, 'INITIALIZING WEBGL ENGINE & AUDIO...');
    await yieldFrame();

    this.renderer = new GameRenderer(this.canvas, this.camera);
    this.input = new InputManager(this.canvas);
    this.audio = new AudioManager();
    this.events = new EventBus();

    // Auto-select balanced mobile graphics preset on touch devices
    if (isTouchDevice()) {
      const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 4) : 4;
      const mobilePreset = cores <= 4 ? 'low' : 'medium';
      this.renderer.setQuality(mobilePreset);
      const qSel = document.getElementById('quality-select');
      const pqSel = document.getElementById('pause-quality-select');
      if (qSel) qSel.value = mobilePreset;
      if (pqSel) pqSel.value = mobilePreset;
    }

    onProgress(24, 'GENERATING LOS SANTOS & VICE ISLAND...');
    await yieldFrame();

    // Open-world Los Santos city data + spatial collider hash + instanced props + merged block geometry
    this.layout = new CityLayout(2026);
    this.colliders = new StaticColliders(16);
    this.props = new Props(this.scene, this.colliders);
    this.cityGen = new CityGenerator(this.scene, this.layout, this.colliders, this.props);

    onProgress(44, 'BUILDING BRIDGES, SKYLINE & LIGHTING...');
    await yieldFrame();

    this.props.build();
    this.bridge = new BridgeGenerator(this.scene, this.layout, this.colliders);
    this.skyAndLighting = new SkyAndLighting(this.scene);
    // Skyline polish: blinking aviation beacons (1 draw call) + distant hills (1 draw call)
    this.beacons = new SkylineBeacons(this.scene, [...this.cityGen.beaconSpots, ...this.bridge.beaconSpots]);
    this.mountains = new DistantMountains(this.scene);
    this.cameraController = new CameraController(this.camera, this.colliders);

    onProgress(62, 'SPAWNING PLAYER, TRAFFIC & CITIZENS...');
    await yieldFrame();

    // Zero-login per-session Multiplayer Network & Remote Entities
    this.network = new NetworkManager(this.events);
    const spawn = this.network.getSpawnTransform();

    // Player & signature supercar spawned at session-assigned slot
    this.player = new Player(this.scene, this.layout, this.colliders, this.events);
    this.player.position.set(spawn.playerX, this.layout.getGroundHeight(spawn.playerX, spawn.playerZ), spawn.playerZ);
    this.player.mesh.position.copy(this.player.position);

    this.playerCar = new Vehicle(
      this.scene,
      this.layout,
      this.colliders,
      this.audio,
      'sport',
      spawn.carX,
      spawn.carZ,
      0,
      this.network.palette.hex
    );

    // AI Systems
    this.traffic = new TrafficSystem(
      this.scene,
      this.layout,
      this.colliders,
      this.audio,
      this.cityGen.parkingSpots
    );
    this.pedestrians = new PedestrianSystem(
      this.scene,
      this.layout,
      this.colliders,
      this.audio,
      this.events
    );
    this.police = new PoliceSystem(
      this.scene,
      this.layout,
      this.colliders,
      this.audio,
      this.pedestrians
    );

    onProgress(76, 'LOADING WEAPONS, TRANSIT & MISSIONS...');
    await yieldFrame();

    // Combat, Remote Players & FX
    this.effects = new ImpactEffects(this.scene);
    this.remotePlayers = new RemotePlayerManager(
      this.scene,
      this.layout,
      this.colliders,
      this.audio,
      this.effects,
      this.events
    );
    this.weapons = new WeaponSystem(
      this.scene,
      this.camera,
      this.cameraController,
      this.player,
      this.colliders,
      this.audio,
      this.effects,
      this.pedestrians,
      this.police,
      this.traffic
    );
    this.weapons.setMultiplayer(this.network, this.remotePlayers);
    this.network.bindLocalEntities(
      this.player,
      () => this.player.currentVehicle || this.playerCar,
      this.weapons
    );

    // UI, Cutscene Director & Story Mission Manager
    this.hud = new HUD(this.player, this.police, this.weapons, this.layout);
    this.airportTraffic = new AirportTrafficSystem(this);
    this.train = new TrainSystem(this);
    this.weapons.setTrain(this.train);
    this.hud.setTrain(this.train);
    this.speedometer = new Speedometer();
    this.radioWheel = new RadioWheel(this.audio);
    this.cutscene = new CutsceneDirector(this);
    this.romance = new RomanceSystem(this);
    this.reelRecorder = new ReelRecorder(this.renderer.renderer.domElement);
    this.missions = new MissionManager(this);

    onProgress(88, 'BAKING ILLUSTRATED 2D RADAR MAP...');
    await yieldFrame();

    this.mapRenderer = new MapRenderer(this);
    this.hud.setMapRenderer(this.mapRenderer);

    onProgress(95, 'PRELOADING 3D CHARACTER ANIMATIONS...');
    if (!reelName) {
      await Promise.race([
        preloadHumanoidAnimations(),
        new Promise((r) => setTimeout(r, 2200))
      ]);
    }

    onProgress(100, 'WELCOME TO VICE CITY');
    this.mobileControls = new MobileControls(this);
    this.bindEvents();
    this.initUIEvents();

    // Stage initial preview frame at Precinct 04 behind the start screen
    this.player.position.set(-135.0, 0.15, -166.2);
    this.player.mesh.position.copy(this.player.position);
    this.cityGen.updateIslandCulling(this.player.position.x);
    this.camera.position.set(-148.0, 14.0, -188.0);
    this.camera.lookAt(-135.0, 5.5, -158.0);
    this.skyAndLighting.update(0.016, this.player.position);
    this.renderer.render(this.scene, this.camera);

    if (reelName) {
      this.startReelMode(reelName);
    }
  }

  togglePause(forceState = null) {
    if (!this.isRunning) return;
    const pauseScreen = document.getElementById('pause-screen');
    this.isPaused = forceState !== null ? !!forceState : !this.isPaused;
    if (pauseScreen) pauseScreen.style.display = this.isPaused ? 'flex' : 'none';
    if (this.isPaused) {
      this.input.exitPointerLock();
      this.mobileControls?.resetTouchState();
    } else {
      this.clock.getDelta();
      this.input.requestPointerLock();
    }
    this.mobileControls?.update();
  }

  setOrientationPause(paused) {
    const next = !!paused;
    if (this.isOrientationPaused === next) return;
    this.isOrientationPaused = next;
    if (next) {
      this.mobileControls?.resetTouchState();
    } else {
      this.clock.getDelta();
    }
    this.mobileControls?.update();
  }

  setBridgeOpen(open) {
    this.layout.setBridgeOpen(open);
    if (this.bridge) this.bridge.setBridgeOpen(open);
  }

  bindEvents() {
    this.events.on('player:damaged', () => {
      this.cameraController.addShake(0.22);
    });

    this.events.on('player:wasted', () => {
      this.speedometer.hide();
      this.audio.updateEngine(0, 0, false);
      this.cameraController.setMode('FOOT');
      setTimeout(() => {
        const hosp = this.cityGen.zones.hospital || { x: 9.5, z: 20 };
        this.police.clearPolice();
        this.player.respawn(hosp);
        const wastedSub = document.getElementById('wasted-sub');
        if (wastedSub) {
          wastedSub.innerText = 'RESPAWNING AT PILLBOX HILL MEDICAL CENTER...';
        }
      }, 3000);
    });

    // Multiplayer Network Events
    this.events.on('net:peer_join', (peer) => {
      this.hud.pushMultiplayerFeed(`🟢 <b>${peer.name}</b> joined Vice City`, peer.colorCss);
    });

    this.events.on('net:peer_leave', (peer) => {
      this.hud.pushMultiplayerFeed(`🔴 <b>${peer.name}</b> left the session`, '#94a3b8');
    });

    this.events.on('net:shoot', ({ data }) => {
      const dist = Math.hypot(
        this.player.position.x - data.ox,
        this.player.position.z - data.oz
      );
      if (dist < 110 && this.audio) {
        const vol = Math.max(0.08, (1 - dist / 110) * 0.75);
        this.audio.play('gunshot', vol);
      }
    });

    this.events.on('net:pvp_hit', ({ peer, data }) => {
      if (data.targetSid !== this.network.sessionId || !this.player.isAlive) return;
      this.player.takeDamage(data.dmg || 25, data.name || peer.name);
      if (!this.player.isAlive) {
        const wastedSub = document.getElementById('wasted-sub');
        if (wastedSub) {
          wastedSub.innerText = `ELIMINATED BY ${data.name || peer.name} (${data.wepName || 'WEAPON'}) • RESPAWNING...`;
        }
        this.hud.pushMultiplayerFeed(
          `💀 <b>${data.name || peer.name}</b> [${data.wepName || 'WEAPON'}] <b>${this.network.callsign}</b>`,
          '#ff4757'
        );
        this.network.broadcastEvent('pvp_kill', {
          killerSid: peer.sid,
          killerName: data.name || peer.name,
          victimName: this.network.callsign,
          wepName: data.wepName || 'WEAPON'
        });
      }
    });

    this.events.on('net:car_hit', ({ data }) => {
      if (data.targetSid !== this.network.sessionId) return;
      const myCar = this.player.currentVehicle || this.playerCar;
      if (myCar && !myCar.isDestroyed) {
        myCar.takeDamage(data.dmg || 25, this.effects, (explodedCar) => {
          this.weapons.handleExplosionSplash(explodedCar.position, [myCar]);
        });
      }
    });

    this.events.on('net:pvp_kill', ({ data }) => {
      this.hud.pushMultiplayerFeed(
        `💀 <b>${data.killerName}</b> [${data.wepName}] <b>${data.victimName}</b>`,
        '#ff4757'
      );
      if (data.killerSid === this.network.sessionId) {
        this.player.addCash(500);
        this.hud.pushMultiplayerFeed(`💵 <b>+$500</b> PvP Elimination Bounty!`, '#2ecc71');
      }
    });

    this.events.on('net:weather', ({ data }) => {
      if (this.skyAndLighting && typeof data.timeOfDay === 'number') {
        this.skyAndLighting.timeOfDay = data.timeOfDay;
        if (typeof data.weatherIndex === 'number') {
          this.skyAndLighting.weatherIndex = data.weatherIndex;
          this.skyAndLighting.weather = data.weather || 'CLEAR';
        }
        this.hud.pushMultiplayerFeed(`🌤️ <b>${data.name}</b> synced weather: ${this.skyAndLighting.getPhaseLabel()}`, '#f1c40f');
      }
    });

    this.events.on('net:chat', ({ peer, data }) => {
      if (!data.text) return;
      const safe = String(data.text).replace(/[<>&"']/g, '');
      this.hud.pushMultiplayerFeed(`💬 <b style="color:${peer.colorCss}">${data.name}:</b> ${safe}`, peer.colorCss);
    });
  }

  startReelMode(reelName) {
    const startScreen = document.getElementById('start-screen');
    if (startScreen) startScreen.style.display = 'none';
    const hudEl = document.getElementById('hud-overlay');
    if (hudEl) hudEl.style.opacity = '0';

    this.gameMode = 'story';
    this.pedestrians.setMultiplayerMode(false);
    this.missions.stopAllMissions();
    this.isRunning = true;
    this.clock.start();

    window.__REEL_DONE__ = false;
    window.__REEL_RESULT__ = null;
    window.__REEL_READY__ = false;

    if (reelName === 'malibu_date') {
      this.reelRecorder.start(60);
      let reelTimer = null;
      const stepReel = (dt = 1 / 60) => {
        if (!this.cutscene.isPlaying) {
          if (reelTimer) clearInterval(reelTimer);
          return;
        }
        this.layout.update(dt);
        this.props.updateTrafficLights((axis) => this.layout.getLightState(axis));
        this.props.updateNightLights(this.skyAndLighting.isNight, this.skyAndLighting.nightFactor);
        this.cityGen.updateNightLights(this.skyAndLighting.nightFactor);
        this.renderer.renderer.getDrawingBufferSize(this._viewportH);
        this.beacons.update(this.skyAndLighting.time, this.skyAndLighting.nightFactor, this._viewportH.y);
        this.cutscene.update(dt);
        if (this.romance) this.romance.updateHearts(dt);
        const focusPos = this.player.position;
        this.props.update(dt, focusPos, this.skyAndLighting.isNight, this.skyAndLighting.nightFactor);
        this.effects.update(dt);
        this.skyAndLighting.update(dt, focusPos);
        this.renderer.render(this.scene, this.camera);
      };

      this.cutscene.playMalibuRomanceReel(async () => {
        if (reelTimer) clearInterval(reelTimer);
        await this.reelRecorder.stop('malibu_date_raw.webm', !window.__REEL_HEADLESS__);
        window.__REEL_DONE__ = true;
      }, { hideOverlay: true });

      window.__stepReel = stepReel;
      window.__stopReelTimer = () => {
        if (reelTimer) {
          clearInterval(reelTimer);
          reelTimer = null;
        }
      };

      stepReel();
      window.__REEL_READY__ = true;
      reelTimer = setInterval(stepReel, 1000 / 60);
    } else if (reelName === 'cartel_island') {
      if (!this.cartelIsland) {
        this.cartelIsland = new CartelIsland(this.scene, this.layout, this.colliders, this);
      }
      if (!this.cartelSystem) {
        this.cartelSystem = new CartelSystem(this);
      }
      this.cartelSystem.introCutscenePlayed = true;

      this.player.position.set(CARTEL_ISLAND.cx, 9.2, CARTEL_ISLAND.cz - 36);
      this.player.mesh.position.copy(this.player.position);
      this.player.mesh.visible = false;

      const islandFocus = new THREE.Vector3(CARTEL_ISLAND.cx, 15, CARTEL_ISLAND.cz);
      let reelTimer = null;

      const bootTimer = setInterval(() => {
        this.cartelIsland.update(islandFocus, 0.016);
        const ready =
          this.cartelIsland.detailState === 'loaded' &&
          this.cartelIsland.heightmap &&
          this.cartelIsland.manifest &&
          this.cartelIsland.hqManifest &&
          this.cartelIsland.jungleManifest;
        if (!ready) return;

        clearInterval(bootTimer);
        if (!this.cartelSystem.isActive) {
          this.cartelSystem.spawnCartel();
        }

        const stepReel = (dt = 1 / 30) => {
          if (!this.cutscene.isPlaying) {
            if (reelTimer) clearInterval(reelTimer);
            return;
          }
          this.cartelIsland.update(islandFocus, dt);
          this.cutscene.update(dt);
          this.props.update(dt, islandFocus, this.skyAndLighting.isNight, this.skyAndLighting.nightFactor);
          this.effects.update(dt);
          this.skyAndLighting.update(dt, islandFocus);
          this.renderer.render(this.scene, this.camera);
        };

        this.cutscene.playCartelIslandReel(() => {
          if (reelTimer) clearInterval(reelTimer);
          window.__REEL_DONE__ = true;
        }, { hideOverlay: true });

        window.__stepReel = stepReel;
        window.__stopReelTimer = () => {
          if (reelTimer) {
            clearInterval(reelTimer);
            reelTimer = null;
          }
        };

        stepReel(0);
        window.__REEL_READY__ = true;
        reelTimer = setInterval(() => stepReel(1 / 60), 1000 / 60);
      }, 100);
    }
  }

  initUIEvents() {
    const startStoryBtn = document.getElementById('start-story-btn');
    const startMpBtn = document.getElementById('start-mp-btn');
    const startScreen = document.getElementById('start-screen');
    const pauseScreen = document.getElementById('pause-screen');
    const resumeBtn = document.getElementById('resume-btn');
    const nextMissionBtn = document.getElementById('next-mission-btn');
    const replayCutsceneBtn = document.getElementById('replay-cutscene-btn');
    const qualitySelect = document.getElementById('quality-select');
    const pauseQualitySelect = document.getElementById('pause-quality-select');
    const touchSelect = document.getElementById('touch-controls-select');
    const pauseTouchSelect = document.getElementById('pause-touch-select');
    const callsignInput = document.getElementById('mp-callsign-input');
    const roomInput = document.getElementById('mp-room-input');
    const copyLinkBtn = document.getElementById('mp-copy-link-btn');
    const chatModal = document.getElementById('mp-chat-modal');
    const chatInput = document.getElementById('mp-chat-input');
    const mpStatusBar = document.getElementById('mp-status-bar');
    const mpFeed = document.getElementById('mp-feed');

    if (callsignInput) callsignInput.value = this.network.callsign;
    if (roomInput) roomInput.value = this.network.roomId;

    if (copyLinkBtn) {
      copyLinkBtn.addEventListener('click', () => {
        const roomVal = roomInput ? roomInput.value.trim() : this.network.roomId;
        this.network.setProfile(callsignInput ? callsignInput.value : null, roomVal);
        const url = new URL(window.location.href);
        url.searchParams.set('room', this.network.roomId);
        navigator.clipboard?.writeText(url.toString());
        copyLinkBtn.innerText = '✅ LINK COPIED!';
        setTimeout(() => {
          copyLinkBtn.innerText = '🔗 INVITE LINK';
        }, 2000);
      });
    }

    const launchGameMode = (mode) => {
      this.gameMode = mode;
      this.audio.init();
      this.audio.resume();
      this.input.requestPointerLock();
      startScreen.style.display = 'none';

      if (mode === 'multiplayer') {
        if (callsignInput || roomInput) {
          this.network.setProfile(
            callsignInput ? callsignInput.value : null,
            roomInput ? roomInput.value : null
          );
        }
        if (mpStatusBar) mpStatusBar.style.display = 'inline-flex';
        if (mpFeed) mpFeed.style.display = 'flex';
        if (nextMissionBtn) nextMissionBtn.style.display = 'none';
        if (replayCutsceneBtn) replayCutsceneBtn.style.display = 'none';

        this.pedestrians.setMultiplayerMode(true);
        this.missions.stopAllMissions();

        const spawn = this.network.getSpawnTransform();
        const py = this.layout.getGroundHeight(spawn.playerX, spawn.playerZ);
        this.player.position.set(spawn.playerX, py, spawn.playerZ);
        this.player.velocity.set(0, 0, 0);
        this.player.rotationY = 0;
        this.player.mesh.position.copy(this.player.position);
        this.player.mesh.rotation.set(0, 0, 0);
        this.player.mesh.visible = true;

        const cy = this.layout.getGroundHeight(spawn.carX, spawn.carZ);
        this.playerCar.position.set(spawn.carX, cy, spawn.carZ);
        this.playerCar.velocity.set(0, 0);
        this.playerCar.rotationY = 0;
        this.playerCar.mesh.position.copy(this.playerCar.position);
        this.playerCar.mesh.rotation.set(0, 0, 0);
        if (this.playerCar.model.bodyMat) {
          this.playerCar.model.bodyMat.color.setHex(this.network.palette.hex);
        }

        // Snap camera directly behind the player on the street (avoid lerping from Precinct 04)
        this.cameraController.setMode('FOOT', 0);
        this.camera.position.set(spawn.playerX, py + 2.2, spawn.playerZ + 4.2);
        this.camera.lookAt(spawn.playerX, py + 1.5, spawn.playerZ - 10);

        // Connect after spawn positions are set so the initial snapshot broadcasts our exact street position
        this.network.connect();
      } else {
        // Story Mode (Singleplayer with Cutscenes & Missions)
        this.network.disconnect();
        this.pedestrians.setMultiplayerMode(false);
        if (mpStatusBar) mpStatusBar.style.display = 'none';
        if (mpFeed) mpFeed.style.display = 'none';
        if (nextMissionBtn) nextMissionBtn.style.display = 'inline-block';
        if (replayCutsceneBtn) replayCutsceneBtn.style.display = 'inline-block';

        this.playerCar.position.set(3.5, this.layout.getGroundHeight(3.5, 14), 14);
        this.playerCar.mesh.position.copy(this.playerCar.position);
        if (this.playerCar.model.bodyMat) {
          this.playerCar.model.bodyMat.color.setHex(0xe74c3c);
        }
      }

      if (!this.isRunning) {
        this.isRunning = true;
        this.clock.start();
        if (mode === 'story') {
          this.cutscene.playPrisonReleaseIntro(() => {
            this.missions.startStoryFromBeginning();
          });
        }
        this.animate();
      }
    };

    if (startStoryBtn) {
      startStoryBtn.addEventListener('click', () => launchGameMode('story'));
    }
    if (startMpBtn) {
      startMpBtn.addEventListener('click', () => launchGameMode('multiplayer'));
    }

    resumeBtn.addEventListener('click', () => {
      this.togglePause(false);
    });

    if (nextMissionBtn) {
      nextMissionBtn.addEventListener('click', () => {
        this.togglePause(false);
        this.missions.cycleMission();
      });
    }

    if (replayCutsceneBtn) {
      replayCutsceneBtn.addEventListener('click', () => {
        this.togglePause(false);
        this.cutscene.playPrisonReleaseIntro(() => {
          this.missions.startStoryFromBeginning();
        });
      });
    }

    const syncQuality = (val) => {
      this.renderer.setQuality(val);
      if (qualitySelect && qualitySelect.value !== val) qualitySelect.value = val;
      if (pauseQualitySelect && pauseQualitySelect.value !== val) pauseQualitySelect.value = val;
    };
    if (qualitySelect) {
      qualitySelect.addEventListener('change', (e) => syncQuality(e.target.value));
    }
    if (pauseQualitySelect) {
      pauseQualitySelect.value = this.renderer.quality;
      pauseQualitySelect.addEventListener('change', (e) => syncQuality(e.target.value));
    }

    const syncTouchPref = (val) => {
      this.mobileControls?.setPreference(val);
    };
    if (touchSelect) {
      touchSelect.value = this.mobileControls?.preference || 'auto';
      touchSelect.addEventListener('change', (e) => syncTouchPref(e.target.value));
    }
    if (pauseTouchSelect) {
      pauseTouchSelect.value = this.mobileControls?.preference || 'auto';
      pauseTouchSelect.addEventListener('change', (e) => syncTouchPref(e.target.value));
    }

    const fpsSelect = document.getElementById('fps-counter-select');
    const pauseFpsSelect = document.getElementById('pause-fps-select');
    const syncFpsPref = (val) => {
      this.hud?.setFpsVisible(val === 'on');
    };
    const initialFpsPref = this.hud?._fpsEnabled ? 'on' : 'off';
    if (fpsSelect) {
      fpsSelect.value = initialFpsPref;
      fpsSelect.addEventListener('change', (e) => syncFpsPref(e.target.value));
    }
    if (pauseFpsSelect) {
      pauseFpsSelect.value = initialFpsPref;
      pauseFpsSelect.addEventListener('change', (e) => syncFpsPref(e.target.value));
    }

    // Ensure Web Audio unlocks cleanly on mobile touch gestures
    const unlockMobileAudio = () => {
      this.audio?.init();
      this.audio?.resume();
    };
    window.addEventListener('touchend', unlockMobileAudio, { once: true, passive: true });
    window.addEventListener('pointerdown', unlockMobileAudio, { once: true, passive: true });

    window.addEventListener('keydown', (e) => {
      // Quick Multiplayer Chat [Y]
      if (chatModal && chatInput && document.activeElement === chatInput) {
        if (e.code === 'Enter') {
          const text = chatInput.value.trim();
          if (text) {
            this.network.broadcastEvent('chat', { text });
            const safe = text.replace(/[<>&"']/g, '');
            this.hud.pushMultiplayerFeed(
              `💬 <b style="color:${this.network.palette.css}">${this.network.callsign}:</b> ${safe}`,
              this.network.palette.css
            );
          }
          chatInput.value = '';
          chatModal.style.display = 'none';
          this.input.requestPointerLock();
          e.preventDefault();
        } else if (e.code === 'Escape') {
          chatInput.value = '';
          chatModal.style.display = 'none';
          this.input.requestPointerLock();
          e.preventDefault();
        }
        return;
      }

      if (e.code === 'KeyY' && this.gameMode === 'multiplayer' && this.isRunning && !this.isPaused && chatModal && chatInput) {
        chatModal.style.display = 'flex';
        this.input.exitPointerLock();
        setTimeout(() => chatInput.focus(), 10);
        e.preventDefault();
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.isRunning) {
          this.togglePause();
        }
      }
    });
  }

  findClosestEnterableVehicle(maxDist = 4.6) {
    let best = null;
    let bestD = maxDist;
    const candidates = [this.playerCar, ...this.traffic.vehicles, ...this.police.policeCars];
    for (const car of candidates) {
      if (!car || car.isDestroyed) continue;
      const d = this.player.position.distanceTo(car.position);
      if (d < bestD) {
        bestD = d;
        best = car;
      }
    }
    return best;
  }

  handleVehicleTransitions() {
    if (!this.player.isAlive) return;

    if (this.input.wasKeyJustPressed('KeyF')) {
      if (this.player.inVehicle && this.player.currentVehicle) {
        if (this.player.currentVehicle.isTrain && this.train) {
          this.train.exitLocomotive(this.player);
        } else {
          this.player.exitVehicle();
        }
        this.cameraController.setMode('FOOT', this.player.rotationY);
        this.speedometer.hide();
        this.audio.updateEngine(0, 0, false);
        this.audio.updateTires(0);
      } else if (this.train && this.train.canEnterLocomotive(this.player.position)) {
        const loco = this.train.enterLocomotive(this.player);
        if (loco) {
          this.cameraController.setMode('AIRCRAFT', loco.rotationY);
          this.speedometer.show(loco.modelName);
          this.hud.hideActionPrompt();
        }
      } else {
        const targetCar = this.findClosestEnterableVehicle(4.8);
        if (targetCar) {
          const wasHijack = targetCar.driver === 'traffic' || targetCar.driver === 'police';
          this.player.enterVehicle(targetCar, this.skyAndLighting.isNight);
          this.cameraController.setMode('VEHICLE', targetCar.rotationY);
          this.speedometer.show(targetCar.modelName);
          this.hud.hideActionPrompt();
          if (wasHijack) {
            this.police.addCrime(targetCar.isPolice ? 3 : 1);
            this.pedestrians.alertGunshot(targetCar.position, 22);
          }
        }
      }
    }

    // In-vehicle hotkeys: Radio [Q], Horn/Siren [E], Headlights [H], Camera [C]
    if (this.player.inVehicle && this.player.currentVehicle) {
      const car = this.player.currentVehicle;
      if (this.input.wasKeyJustPressed('KeyQ')) {
        this.radioWheel.cycleStation();
      }
      if (this.input.wasKeyJustPressed('KeyE') && !car.isTrain) {
        if (car.isPolice) {
          car.sirenOn = !car.sirenOn;
          this.audio.setSiren(car.sirenOn);
        } else {
          this.audio.play('horn', 1.0);
        }
      }
      if (this.input.wasKeyJustPressed('KeyH') || this.input.wasKeyJustPressed('KeyL')) {
        car.toggleHeadlights();
      }
      if (this.input.wasKeyJustPressed('KeyC')) {
        if (car.isTrain) {
          const nextMode = this.cameraController.mode === 'AIRCRAFT' ? 'VEHICLE' : 'AIRCRAFT';
          this.cameraController.setMode(nextMode, car.rotationY);
        } else {
          const nextMode = this.cameraController.mode === 'VEHICLE' ? 'HOOD' : 'VEHICLE';
          this.cameraController.setMode(nextMode, car.rotationY);
        }
      }
    }
  }

  updateInteractiveZonesAndPrompts() {
    if (!this.player.isAlive) {
      this.hud.hideActionPrompt();
      return;
    }

    const ammu = this.cityGen.zones.ammu;
    if (ammu && !this.player.inVehicle) {
      const d = Math.hypot(this.player.position.x - ammu.x, this.player.position.z - ammu.z);
      if (d < 5.5) {
        this.player.health = this.player.maxHealth;
        this.player.armor = this.player.maxArmor;
        this.weapons.refillAllAmmo();
        this.hud.showActionPrompt('AMMU-NATION: HEALTH, ARMOR & ALL WEAPONS REFILLED!');
        return;
      }
    }

    const isMobile = Boolean(this.mobileControls?.enabled);

    if (this.player.inVehicle && this.player.currentVehicle) {
      if (isMobile) {
        if (this.train && this.train.toastTimer > 0) {
          this.hud.showActionPrompt(this.train.toastMessage);
        } else {
          this.hud.hideActionPrompt();
        }
      } else if (this.player.currentVehicle.isTrain) {
        this.hud.showActionPrompt('PRESS [F] TO EXIT LOCOMOTIVE | [W/S] THROTTLE | [SPACE] BRAKE | [E] HORN');
      } else {
        this.hud.showActionPrompt('PRESS [F] TO EXIT VEHICLE');
      }
      return;
    }

    if (this.train && this.train.canEnterLocomotive(this.player.position)) {
      if (isMobile) {
        if (this.train.toastTimer > 0) {
          this.hud.showActionPrompt(this.train.toastMessage);
        } else {
          this.hud.hideActionPrompt();
        }
      } else {
        this.hud.showActionPrompt('PRESS [F] TO HIJACK GO LOCO FREIGHT TRAIN');
      }
      return;
    }

    const nearest = this.findClosestEnterableVehicle(4.8);
    if (nearest && !isMobile) {
      const action = nearest.driver ? 'HIJACK' : 'ENTER';
      this.hud.showActionPrompt(`PRESS [F] TO ${action} ${nearest.modelName}`);
    } else if (this.train && this.train.toastTimer > 0) {
      this.hud.showActionPrompt(this.train.toastMessage);
    } else {
      this.hud.hideActionPrompt();
    }
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    if (!this.isRunning || this.isPaused || this.isOrientationPaused) {
      this.mobileControls?.update();
      return;
    }

    const dt = Math.min(this.clock.getDelta(), 0.05);

    // 1. Traffic lights, street lamps & time/weather hotkey [T]
    if (this.input.wasKeyJustPressed('KeyT')) {
      this.skyAndLighting.cycleTimeAndWeather();
      if (this.gameMode === 'multiplayer') {
        this.network.broadcastEvent('weather', {
          timeOfDay: this.skyAndLighting.timeOfDay,
          weatherIndex: this.skyAndLighting.weatherIndex,
          weather: this.skyAndLighting.weather
        });
      }
    }
    this.layout.update(dt);
    if (this.bridge) this.bridge.update(this.skyAndLighting.time);
    this.props.updateTrafficLights((axis) => this.layout.getLightState(axis));
    this.props.updateNightLights(this.skyAndLighting.isNight, this.skyAndLighting.nightFactor);
    this.cityGen.updateNightLights(this.skyAndLighting.nightFactor);
    this.renderer.renderer.getDrawingBufferSize(this._viewportH);
    this.beacons.update(this.skyAndLighting.time, this.skyAndLighting.nightFactor, this._viewportH.y);

    // 1b. Active Cutscene Sequencer override (Story Mode only)
    if (this.gameMode === 'story' && this.cutscene && this.cutscene.isPlaying) {
      this.mobileControls?.update();
      this.input.consumeMouseDelta();
      this.cutscene.update(dt);
      if (this.romance) this.romance.updateHearts(dt);
      const focusPos = this.player.position;
      this.cityGen.updateIslandCulling(Math.min(focusPos.x, this.camera.position.x));
      this.cityGen.update(dt, focusPos);
      this.props.update(dt, focusPos, this.skyAndLighting.isNight, this.skyAndLighting.nightFactor);
      this.effects.update(dt);
      this.skyAndLighting.update(dt, focusPos);
      this.renderer.render(this.scene, this.camera);
      this.input.resetFrame();
      return;
    }

    // Hotkey [B] to replay the Prison Release Intro Cutscene anytime (Story Mode only)
    if (this.gameMode === 'story' && this.input.wasKeyJustPressed('KeyB')) {
      this.cutscene.playPrisonReleaseIntro(() => {
        this.missions.startStoryFromBeginning();
      });
      this.input.resetFrame();
      return;
    }

    // 2. Camera mouse look
    const mouseDelta = this.input.consumeMouseDelta();
    this.cameraController.handleMouseDelta(mouseDelta.x, mouseDelta.y);

    // 3. Enter / exit vehicles & prompts
    this.handleVehicleTransitions();
    this.updateInteractiveZonesAndPrompts();

    // 4. All active vehicles list + auto night headlights & wet-road grip sync
    const allCars = [this.playerCar];
    for (const c of this.traffic.vehicles) if (c !== this.playerCar) allCars.push(c);
    for (const c of this.police.policeCars) if (c !== this.playerCar) allCars.push(c);
    for (const rc of this.remotePlayers.getRemoteVehicles()) allCars.push(rc);

    const isNight = this.skyAndLighting.isNight;
    const weatherGrip = this.skyAndLighting.getWeatherGripMultiplier();
    for (let i = 0; i < allCars.length; i++) {
      allCars[i].weatherGrip = weatherGrip;
      allCars[i].updateAutoHeadlights(isNight);
    }

    // 4b. Go Loco Freight Train Consist (kinematics, rideable decks, juggernaut hits & derailment)
    if (this.train) {
      this.train.update(dt, this.player, allCars, this.pedestrians, this.effects, isNight, this.input);
    }

    // 5. Update Player or Player-driven Vehicle
    if (this.player.inVehicle && this.player.currentVehicle) {
      const car = this.player.currentVehicle;
      if (!car.isTrain) {
        car.updatePlayer(dt, this.input, this.effects);
      }
      this.player.update(dt, this.input, this.cameraController.yaw, this.cameraController.pitch);
      this.speedometer.update(car);
      this.cameraController.update(dt, car.position, car.rotationY, car.speed, car.isTrain ? 16.5 : 0);
    } else {
      this.player.update(dt, this.input, this.cameraController.yaw, this.cameraController.pitch);
      this.cameraController.setAiming(this.player.isAiming);
      this.cameraController.update(dt, this.player.position, this.player.rotationY, 0);
    }

    // Coast player's supercar if unoccupied
    if (this.playerCar.driver !== 'player') {
      this.playerCar.stepPhysics(dt, null, this.effects);
    }

    // 6. Combat & FX
    this.weapons.update(dt, this.input, allCars);
    this.effects.update(dt);

    // 7. Traffic, Pedestrians, Police, Props & Vehicle-to-Vehicle Collisions
    const focusPos = this.player.position;
    const island2Visible = this.cityGen.updateIslandCulling(Math.min(focusPos.x, this.camera.position.x));
    this.cityGen.update(dt, focusPos);
    if (island2Visible && this.cityGen.propsIsland2) {
      this.cityGen.propsIsland2.updateNightLights(this.skyAndLighting.isNight, this.skyAndLighting.nightFactor);
      this.cityGen.propsIsland2.update(dt, focusPos, this.skyAndLighting.isNight, this.skyAndLighting.nightFactor);
    }
    if (this.airportTraffic) {
      this.airportTraffic.update(dt);
    }
    this.props.update(dt, focusPos, this.skyAndLighting.isNight, this.skyAndLighting.nightFactor);
    this.traffic.update(dt, focusPos, allCars, this.effects);
    this.police.update(dt, this.player, this.effects, allCars);
    Vehicle.resolveVehiclePairs(allCars, this.audio, this.effects);

    this.pedestrians.update(dt, this.player, allCars, this.effects, (ped, car) => {
      this.effects.createBloodSplatter(ped.position);
      if (car.driver === 'player') {
        this.cameraController.addShake(0.3);
        this.police.addCrime(2);
        this.weapons.triggerHitMarkerUI();
        this.audio.play('crash', 0.55, 0.7);
      }
    });

    // 8. Story Missions, Multiplayer Sync & Waypoint Markers
    if (this.missions) {
      this.missions.update(dt);
    }
    if (this.gameMode === 'multiplayer') {
      this.remotePlayers.update(dt);
      this.network.update(dt, this.player, this.player.currentVehicle || this.playerCar, this.weapons);
    }

    // 9. Sky & Ocean follow
    this.skyAndLighting.update(dt, focusPos);

    // 10. HUD & Radar
    const activeRotY = (this.player.inVehicle && this.player.currentVehicle)
      ? this.player.currentVehicle.rotationY
      : this.player.rotationY;
    this.hud.update(
      focusPos,
      activeRotY,
      this.cameraController.yaw,
      allCars,
      this.police.policeCars,
      this.pedestrians.pedestrians,
      this.skyAndLighting,
      this.gameMode === 'story' && this.missions ? this.missions.getActiveWaypoint() : null,
      this.gameMode === 'multiplayer' ? this.network : null,
      this.gameMode === 'multiplayer' ? this.remotePlayers.getRemotePlayersList() : []
    );

    // 11. Render frame & mobile HUD state
    this.mobileControls?.update();
    this.renderer.render(this.scene, this.camera);
    this.hud.updateFps(performance.now(), this.renderer.renderer?.info?.render);
    this.input.resetFrame();
  }
}

window.addEventListener('DOMContentLoaded', async () => {
  const loadingScreen = document.getElementById('loading-screen');
  const barFill = document.getElementById('loading-bar-fill');
  const percentEl = document.getElementById('loading-percent');
  const stageEl = document.getElementById('loading-stage');
  const tipEl = document.getElementById('loading-tip');

  const tips = isTouchDevice()
    ? [
        'TIP: Rotate your phone horizontally for full-screen Vice City controls.',
        'TIP: Drag anywhere on screen to look around — drag FIRE to track targets!',
        'TIP: Tap the Weapon HUD at top-right to switch weapons, or tap Radar for the Map.',
        'TIP: Push the left joystick to the outer ring or tap RUN to sprint.'
      ]
    : [
        'TIP: Press [F] to hijack any vehicle, helicopter, or the Go Loco freight train.',
        'TIP: Press [M] anytime to open the interactive Leonida State Map.',
        'TIP: Invite friends with zero login using the Multiplayer Room link.',
        'TIP: Visit Ammu-Nation to refill health, armor, and all 6 weapons including RPG-7.'
      ];

  let tipIdx = 0;
  if (tipEl) tipEl.textContent = tips[0];
  const tipTimer = setInterval(() => {
    tipIdx = (tipIdx + 1) % tips.length;
    if (tipEl) tipEl.textContent = tips[tipIdx];
  }, 2400);

  const updateLoadingUI = (pct, label) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    if (barFill) barFill.style.width = `${clamped}%`;
    if (percentEl) percentEl.textContent = `${clamped}%`;
    if (stageEl && label) stageEl.textContent = label;
  };

  window.game = new Game();
  try {
    await window.game.init(updateLoadingUI);
  } catch (err) {
    console.error('Game initialization failed:', err);
    if (stageEl) stageEl.textContent = 'LOAD ERROR — PLEASE REFRESH';
    clearInterval(tipTimer);
    return;
  }

  clearInterval(tipTimer);
  setTimeout(() => {
    if (loadingScreen) {
      loadingScreen.classList.add('loading-hidden');
      setTimeout(() => {
        loadingScreen.style.display = 'none';
      }, 380);
    }
  }, 180);
});
