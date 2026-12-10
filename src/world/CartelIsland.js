import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CARTEL_ISLAND } from './CityLayout.js';
import { Aircraft } from '../entities/Aircraft.js';
import { Helicopter } from '../entities/Helicopter.js';
import { Vehicle } from '../entities/Vehicle.js';

const JUNGLE_SHADOW_CASTERS = new Set([
  'jungle_canopy_tree',
  'coconut_palm',
  'watchtower_wood',
  'ruin_wall',
  'crate_stack',
  'smuggler_boat'
]);

/**
 * Lazy-loaded Island 3 ("Isla Perdida" — Abandoned Jungle Cartel Island)
 * centered at world (-560, 0, +860) in the open South-West ocean.
 *
 * - Adds 0 ms blocking work to initial game boot (loads tiny LOD silhouette + manifest async).
 * - Streams terrain.glb, airstrip.glb, heightmap.bin & colliders when player approaches < 620m.
 * - Disposes detail meshes & clears 'island3' colliders when player leaves > 780m.
 */
export class CartelIsland {
  constructor(scene, layout, colliders, game = null) {
    this.scene = scene;
    this.layout = layout;
    this.colliders = colliders;
    this.game = game;

    if (this.layout?.setCartelIsland) {
      this.layout.setCartelIsland(this);
    }

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'CartelIsland_Root';
    this.rootGroup.position.set(CARTEL_ISLAND.cx, 0, CARTEL_ISLAND.cz);
    this.scene.add(this.rootGroup);

    this.lodGroup = new THREE.Group();
    this.lodGroup.name = 'CartelIsland_LODGroup';
    this.rootGroup.add(this.lodGroup);

    this.detailGroup = new THREE.Group();
    this.detailGroup.name = 'CartelIsland_DetailGroup';
    this.rootGroup.add(this.detailGroup);

    this.manifest = null;
    this.hqManifest = null;
    this.jungleManifest = null;
    this.heightmap = null;
    this.heightmapSize = 128;
    this._loadingHeightmap = false;
    this.detailState = 'unloaded'; // 'unloaded' | 'loading' | 'loaded'
    this._baseCollidersRegistered = false;
    this._hqCollidersRegistered = false;
    this._jungleCollidersRegistered = false;
    this._hqLightsMounted = false;
    this._jungleLightsMounted = false;
    this._jungleInstancedMounted = false;
    this._jungleKitGltf = null;
    this._boatMesh = null;
    this._boatBase = null;
    this._boatTime = 0;
    this._boatEuler = new THREE.Euler();
    this._boatQuat = new THREE.Quaternion();
    this._boatPos = new THREE.Vector3();
    this._boatScale = new THREE.Vector3();
    this._boatMatrix = new THREE.Matrix4();
    this._spawnsCreated = false;
    this._hqHeliSpawned = false;
    this._loadToken = 0;

    this.islandVehicles = [];
    this.islandAircrafts = [];
    this.onManifestLoaded = null;

    this._loader = typeof window !== 'undefined' ? new GLTFLoader() : null;
    if (typeof window !== 'undefined') {
      this._loadManifest();
      this._loadLod();
    }
  }

  _loadManifest() {
    fetch('/maps/cartel_island/manifest.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        this.manifest = data;
        if (data.heightmapSize) this.heightmapSize = data.heightmapSize;
        if (this.detailState === 'loaded') {
          this._registerColliders();
          this._ensureIslandVehicles();
        }
        if (this.onManifestLoaded) {
          this.onManifestLoaded(this.manifest);
        }
      })
      .catch((err) => {
        console.warn('[CartelIsland] Failed to load manifest.json:', err);
      });

    fetch('/maps/cartel_island/hq_manifest.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        this.hqManifest = data;
        if (this.detailState === 'loaded') {
          this._registerColliders();
          this._mountHqLights();
          this._ensureIslandVehicles();
        }
      })
      .catch((err) => {
        console.warn('[CartelIsland] Failed to load hq_manifest.json:', err);
      });

    fetch('/maps/cartel_island/jungle_manifest.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        this.jungleManifest = data;
        if (this.detailState === 'loaded') {
          this._mountJungleInstances();
          this._mountJungleLights();
          this._registerColliders();
        }
        if (this.onManifestLoaded) {
          this.onManifestLoaded(this.manifest);
        }
      })
      .catch((err) => {
        console.warn('[CartelIsland] Failed to load jungle_manifest.json:', err);
      });
  }

  _loadLod() {
    if (!this._loader) return;
    this._loader.load(
      '/maps/cartel_island/lod.glb',
      (gltf) => {
        gltf.scene.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = false;
            child.receiveShadow = false;
          }
        });
        this.lodGroup.add(gltf.scene);
        this.lodGroup.visible = this.detailState !== 'loaded';
      },
      undefined,
      (err) => {
        console.warn('[CartelIsland] Failed to load lod.glb:', err);
      }
    );
  }

  _loadHeightmap() {
    if (this._loadingHeightmap || this.heightmap) return;
    this._loadingHeightmap = true;
    fetch('/maps/cartel_island/heightmap.bin')
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => {
        this._loadingHeightmap = false;
        if (!buf) return;
        this.heightmap = new Float32Array(buf);
        // Re-settle any unoccupied spawned entities onto exact baked heightmap elevation
        for (const v of [...this.islandVehicles, ...this.islandAircrafts]) {
          if (v && !v.isOccupied && !v.isDestroyed && !v.isAirborne) {
            v.position.y = Math.max(-0.4, this.getGroundHeight(v.position.x, v.position.z, v.position.y));
            if (v.mesh) v.mesh.position.y = v.position.y;
          }
        }
      })
      .catch((err) => {
        this._loadingHeightmap = false;
        console.warn('[CartelIsland] Failed to load heightmap.bin:', err);
      });
  }

  _loadGlb(url) {
    return new Promise((resolve, reject) => {
      this._loader.load(url, resolve, undefined, reject);
    });
  }

  _loadDetail() {
    if (!this._loader || this.detailState !== 'unloaded') return;
    this.detailState = 'loading';
    const token = ++this._loadToken;

    Promise.all([
      this._loadGlb('/maps/cartel_island/terrain.glb'),
      this._loadGlb('/maps/cartel_island/airstrip.glb'),
      this._loadGlb('/maps/cartel_island/hq_building.glb'),
      this._loadGlb('/maps/cartel_island/jungle_kit.glb')
    ])
      .then(([terrainGltf, airstripGltf, hqGltf, jungleKitGltf]) => {
        if (token !== this._loadToken || this.detailState !== 'loading') {
          this._disposeObject(terrainGltf.scene);
          this._disposeObject(airstripGltf.scene);
          this._disposeObject(hqGltf.scene);
          this._disposeObject(jungleKitGltf.scene);
          return;
        }
        terrainGltf.scene.traverse((child) => {
          if (child.isMesh) {
            child.receiveShadow = true;
            child.castShadow = false;
          }
        });
        airstripGltf.scene.traverse((child) => {
          if (child.isMesh) {
            child.receiveShadow = true;
            child.castShadow = true;
          }
        });
        hqGltf.scene.traverse((child) => {
          if (child.isMesh) {
            const isEmissive = child.material?.name?.includes('Emissive');
            child.receiveShadow = !isEmissive;
            child.castShadow = !isEmissive;
          }
        });

        this.detailGroup.add(terrainGltf.scene);
        this.detailGroup.add(airstripGltf.scene);
        this.detailGroup.add(hqGltf.scene);
        this._jungleKitGltf = jungleKitGltf.scene;
        this.lodGroup.visible = false;
        this.detailState = 'loaded';

        this._mountHqLights();
        this._mountJungleInstances();
        this._mountJungleLights();
        this._registerColliders();
        this._ensureIslandVehicles();
        this._setUnoccupiedVehiclesVisible(true);
      })
      .catch((err) => {
        if (token === this._loadToken) {
          this.detailState = 'unloaded';
        }
        console.warn('[CartelIsland] Failed to stream detail GLBs:', err);
      });
  }

  _mountHqLights() {
    if (this._hqLightsMounted || !this.hqManifest?.lights || this.detailState !== 'loaded') return;
    for (const l of this.hqManifest.lights) {
      const pt = new THREE.PointLight(l.color ?? 0xffd28a, l.intensity ?? 18, l.distance ?? 24, 1.6);
      pt.position.set(l.x, l.y, l.z);
      pt.castShadow = false;
      this.detailGroup.add(pt);
    }
    this._hqLightsMounted = true;
  }

  _mountJungleInstances() {
    if (this._jungleInstancedMounted || !this._jungleKitGltf || !this.jungleManifest?.instances || this.detailState !== 'loaded') {
      return;
    }
    this._jungleKitGltf.updateMatrixWorld(true);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();

    this._jungleKitGltf.traverse((child) => {
      if (!child.isMesh || !child.geometry) return;
      const key = (child.name || child.parent?.name || '').replace(/_Mesh$/, '');
      const list = this.jungleManifest.instances[key];
      if (!list || list.length === 0) return;

      const geo = child.geometry.clone();
      geo.applyMatrix4(child.matrixWorld);
      geo.computeBoundingSphere();

      const mat = Array.isArray(child.material) ? child.material[0].clone() : child.material.clone();
      const isEmissive = mat?.name?.includes('Emissive');
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      inst.name = `CartelJungle_${key}`;
      inst.castShadow = !isEmissive && JUNGLE_SHADOW_CASTERS.has(key);
      inst.receiveShadow = !isEmissive;

      for (let i = 0; i < list.length; i++) {
        const [x, y, z, rotY, sc] = list[i];
        q.setFromAxisAngle(up, rotY);
        pos.set(x, y, z);
        scl.set(sc, sc, sc);
        m4.compose(pos, q, scl);
        inst.setMatrixAt(i, m4);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      this.detailGroup.add(inst);

      if (key === 'smuggler_boat') {
        this._boatMesh = inst;
        this._boatBase = list[0];
      }
    });

    this._disposeObject(this._jungleKitGltf);
    this._jungleKitGltf = null;
    this._jungleInstancedMounted = true;
  }

  _mountJungleLights() {
    if (this._jungleLightsMounted || !this.jungleManifest?.lights || this.detailState !== 'loaded') return;
    for (const l of this.jungleManifest.lights) {
      const pt = new THREE.PointLight(l.color ?? 0xff7b2e, l.intensity ?? 15, l.distance ?? 22, 1.6);
      pt.position.set(l.x, l.y, l.z);
      pt.castShadow = false;
      this.detailGroup.add(pt);
    }
    this._jungleLightsMounted = true;
  }

  _registerColliders() {
    if (!this.colliders) return;
    const cx = CARTEL_ISLAND.cx;
    const cz = CARTEL_ISLAND.cz;
    if (!this._baseCollidersRegistered && this.manifest?.colliders) {
      for (const c of this.manifest.colliders) {
        this.colliders.addBox(
          cx + c.minX, c.minY, cz + c.minZ,
          cx + c.maxX, c.maxY, cz + c.maxZ,
          'island3'
        );
      }
      this._baseCollidersRegistered = true;
    }
    if (!this._hqCollidersRegistered && this.hqManifest?.colliders) {
      for (const c of this.hqManifest.colliders) {
        this.colliders.addBox(
          cx + c.minX, c.minY, cz + c.minZ,
          cx + c.maxX, c.maxY, cz + c.maxZ,
          'island3'
        );
      }
      this._hqCollidersRegistered = true;
    }
    if (!this._jungleCollidersRegistered && this.jungleManifest?.colliders) {
      for (const c of this.jungleManifest.colliders) {
        this.colliders.addBox(
          cx + c.minX, c.minY, cz + c.minZ,
          cx + c.maxX, c.maxY, cz + c.maxZ,
          'island3'
        );
      }
      this._jungleCollidersRegistered = true;
    }
  }

  _ensureIslandVehicles() {
    const cx = CARTEL_ISLAND.cx;
    const cz = CARTEL_ISLAND.cz;
    const audio = this.game?.audio || null;

    if (!this._spawnsCreated && this.manifest?.spawns) {
      this._spawnsCreated = true;

      const ad = this.manifest.spawns.aircraft_dodo;
      if (ad) {
        const dodo = new Aircraft(
          this.scene,
          this.layout,
          this.colliders,
          audio,
          'dodo',
          cx + ad.x,
          cz + ad.z,
          ad.rotY ?? -Math.PI / 2,
          0xfef08a
        );
        this.islandAircrafts.push(dodo);
      }

      const sv = this.manifest.spawns.vehicle_suv;
      if (sv) {
        const airstripJeep = new Vehicle(
          this.scene,
          this.layout,
          this.colliders,
          audio,
          'jeep',
          cx + sv.x,
          cz + sv.z,
          sv.rotY ?? Math.PI,
          0x3d4f32
        );
        this.islandVehicles.push(airstripJeep);
      }

      const hqJeep = new Vehicle(
        this.scene,
        this.layout,
        this.colliders,
        audio,
        'jeep',
        cx + 8.5,
        cz - 28.5,
        -0.25,
        0x9e845c
      );
      this.islandVehicles.push(hqJeep);
    }

    if (!this._hqHeliSpawned) {
      this._hqHeliSpawned = true;
      const pad = this.hqManifest?.anchors?.helipad || { x: -2.0, y: 22.65, z: 1.0, rotY: 0 };
      const heli = new Helicopter(
        this.scene,
        this.layout,
        this.colliders,
        audio,
        'maverick',
        cx + pad.x,
        cz + pad.z,
        pad.rotY ?? 0,
        0x1e293b,
        pad.y
      );
      this.islandAircrafts.push(heli);
    }
  }

  _setUnoccupiedVehiclesVisible(visible) {
    for (const v of [...this.islandVehicles, ...this.islandAircrafts]) {
      if (!v || !v.mesh) continue;
      if (v.isOccupied || v.driver === 'player') {
        v.mesh.visible = true;
      } else {
        v.mesh.visible = visible;
      }
    }
  }

  _disposeObject(root) {
    if (!root) return;
    root.traverse((obj) => {
      if (obj.isMesh) {
        if (obj.geometry) obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && typeof m.dispose === 'function') m.dispose();
        }
      }
    });
  }

  _unloadDetail() {
    this._loadToken++;
    if (this._jungleKitGltf) {
      this._disposeObject(this._jungleKitGltf);
      this._jungleKitGltf = null;
    }
    for (const child of [...this.detailGroup.children]) {
      this.detailGroup.remove(child);
      this._disposeObject(child);
    }
    if ((this._baseCollidersRegistered || this._hqCollidersRegistered || this._jungleCollidersRegistered) && this.colliders) {
      this.colliders.removeByTag('island3');
    }
    this._baseCollidersRegistered = false;
    this._hqCollidersRegistered = false;
    this._jungleCollidersRegistered = false;
    this._hqLightsMounted = false;
    this._jungleLightsMounted = false;
    this._jungleInstancedMounted = false;
    this._boatMesh = null;
    this._boatBase = null;
    this._setUnoccupiedVehiclesVisible(false);
    this.lodGroup.visible = true;
    this.detailState = 'unloaded';
  }

  update(playerPos, dt = 0.016) {
    if (!playerPos) return;
    const dist = Math.hypot(playerPos.x - CARTEL_ISLAND.cx, playerPos.z - CARTEL_ISLAND.cz);
    if (dist < 850 && !this.heightmap && !this._loadingHeightmap) {
      this._loadHeightmap();
    }
    if (dist < 620 && this.detailState === 'unloaded') {
      this._loadDetail();
    } else if (dist > 780 && this.detailState === 'loaded') {
      this._unloadDetail();
    }

    if (this.detailState === 'loaded' && this._boatMesh && this._boatBase) {
      this._boatTime += dt;
      const [bx, by, bz, rotY, sc] = this._boatBase;
      const bobY = by + Math.sin(this._boatTime * 1.5) * 0.14;
      const rollZ = Math.sin(this._boatTime * 1.1) * 0.04;
      this._boatEuler.set(0, rotY, rollZ, 'YXZ');
      this._boatQuat.setFromEuler(this._boatEuler);
      this._boatPos.set(bx, bobY, bz);
      this._boatScale.set(sc, sc, sc);
      this._boatMatrix.compose(this._boatPos, this._boatQuat, this._boatScale);
      this._boatMesh.setMatrixAt(0, this._boatMatrix);
      this._boatMesh.instanceMatrix.needsUpdate = true;
    }
  }

  _sampleHeightmapLocal(lx, lz) {
    const H = CARTEL_ISLAND.halfExtent;
    const N = this.heightmapSize;
    const u = Math.max(0, Math.min(N - 1, ((lx + H) / (2 * H)) * (N - 1)));
    const v = Math.max(0, Math.min(N - 1, ((lz + H) / (2 * H)) * (N - 1)));
    const x0 = Math.floor(u);
    const z0 = Math.floor(v);
    const x1 = Math.min(N - 1, x0 + 1);
    const z1 = Math.min(N - 1, z0 + 1);
    const tx = u - x0;
    const tz = v - z0;

    const hm = this.heightmap;
    const h00 = hm[z0 * N + x0];
    const h10 = hm[z0 * N + x1];
    const h01 = hm[z1 * N + x0];
    const h11 = hm[z1 * N + x1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  _analyticalFallbackLocal(lx, lz) {
    const r = Math.hypot(lx, lz);
    const rw = CARTEL_ISLAND.airstrip.runway;
    const ap = CARTEL_ISLAND.airstrip.apron;
    if ((lx >= rw.minX && lx <= rw.maxX && lz >= rw.minZ && lz <= rw.maxZ) ||
        (lx >= ap.minX && lx <= ap.maxX && lz >= ap.minZ && lz <= ap.maxZ)) {
      return rw.y;
    }
    if (r <= 32) return CARTEL_ISLAND.hqPlateauY;
    if (r >= 225) return -2.8;
    const t = Math.max(0, Math.min(1, (r - 32) / (225 - 32)));
    return CARTEL_ISLAND.hqPlateauY * (1 - t) - 2.8 * t;
  }

  getGroundHeight(worldX, worldZ, currentY = 0) {
    const lx = worldX - CARTEL_ISLAND.cx;
    const lz = worldZ - CARTEL_ISLAND.cz;

    let h = this.heightmap ? this._sampleHeightmapLocal(lx, lz) : this._analyticalFallbackLocal(lx, lz);

    // Wooden NE Smuggling Dock deck surface
    const dock = CARTEL_ISLAND.dock;
    if (lx >= dock.minX && lx <= dock.maxX && lz >= dock.minZ && lz <= dock.maxZ) {
      h = Math.max(h, dock.y);
    }

    // Multi-floor Abandoned Cartel HQ slabs & interior staircases
    const hq = this.hqManifest;
    if (hq && lx >= hq.bounds.minX && lx <= hq.bounds.maxX && lz >= hq.bounds.minZ && lz <= hq.bounds.maxZ) {
      const candidates = [h];
      for (let i = 0; i < hq.floors.length; i++) {
        const f = hq.floors[i];
        if (lx >= f.minX && lx <= f.maxX && lz >= f.minZ && lz <= f.maxZ) {
          let inHole = false;
          if (f.holes && f.holes.length > 0) {
            for (let j = 0; j < f.holes.length; j++) {
              const hole = f.holes[j];
              if (lx > hole.minX && lx < hole.maxX && lz > hole.minZ && lz < hole.maxZ) {
                inHole = true;
                break;
              }
            }
          }
          if (!inHole) candidates.push(f.y);
        }
      }
      for (let i = 0; i < hq.ramps.length; i++) {
        const r = hq.ramps[i];
        const zMin = Math.min(r.zStart, r.zEnd) - 0.35;
        const zMax = Math.max(r.zStart, r.zEnd) + 0.35;
        if (lx >= r.minX && lx <= r.maxX && lz >= zMin && lz <= zMax) {
          const t = Math.max(0, Math.min(1, (lz - r.zStart) / (r.zEnd - r.zStart)));
          candidates.push(r.yStart + t * (r.yEnd - r.yStart));
        }
      }

      let best = h;
      const maxReachY = currentY + 0.85;
      for (let i = 0; i < candidates.length; i++) {
        if (candidates[i] <= maxReachY && candidates[i] > best) {
          best = candidates[i];
        }
      }
      return best;
    }

    return h;
  }
}
