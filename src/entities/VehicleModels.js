import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildVehicleModelV1 } from './VehicleModelV1.js';
import { buildVehicleModelV2 } from './VehicleModelV2.js';

/**
 * Vehicle Model Version Switch:
 * - Set VEHICLE_MODEL_VERSION = 2 for sculpted low-poly vehicles (~950-1,350 tris, wheel arches, sloped glass, aero kits, 3D rims)
 * - Set VEHICLE_MODEL_VERSION = 1 to revert immediately to legacy boxy primitives (~130 tris)
 */
export const VEHICLE_MODEL_VERSION = 2;

export const VEHICLE_TYPES = {
  sport: {
    id: 'sport',
    name: 'GROTTI CHEETAH GT',
    category: 'sport',
    width: 2.02,
    length: 4.55,
    chassisH: 0.46,
    cabinH: 0.42,
    cabinW: 1.56,
    cabinL: 1.85,
    cabinZ: 0.15,
    wheelRadius: 0.36,
    wheelBase: 2.75,
    maxSpeed: 44,
    acceleration: 25,
    braking: 34,
    steerSpeed: 2.5,
    grip: 10.5,
    driftGrip: 2.6,
    maxHealth: 260,
    spoiler: true,
    bodyStyle: 'gt_fastback',
    aeroKit: {
      frontSplitter: 'carbon_lip',
      hoodStyle: 'v_ridge_vents',
      sideSkirts: 'flared_intake',
      spoiler: 'pedestal_wing',
      diffuser: 'dual_fin',
      exhaust: 'quad_sport',
      headlightStyle: 'angled_led',
      taillightStyle: 'dual_round',
      rimStyle: 'five_spoke_star'
    },
    colors: [0xe74c3c, 0xf1c40f, 0x00bcd4, 0x9b59b6, 0x2ecc71, 0xff5722]
  },
  supercar: {
    id: 'supercar',
    name: 'PEGASSI INFERNUS SV',
    category: 'super',
    width: 2.06,
    length: 4.62,
    chassisH: 0.42,
    cabinH: 0.38,
    cabinW: 1.52,
    cabinL: 1.75,
    cabinZ: 0.05,
    wheelRadius: 0.36,
    wheelBase: 2.80,
    maxSpeed: 47,
    acceleration: 27,
    braking: 36,
    steerSpeed: 2.6,
    grip: 11.0,
    driftGrip: 2.7,
    maxHealth: 250,
    spoiler: true,
    bodyStyle: 'mid_engine_wedge',
    aeroKit: {
      frontSplitter: 'carbon_lip',
      hoodStyle: 'v_ridge_vents',
      sideSkirts: 'flared_intake',
      spoiler: 'gt_high_wing',
      diffuser: 'quad_fin',
      exhaust: 'center_dual',
      rearLouvers: true,
      headlightStyle: 'aggressive_led',
      taillightStyle: 'lightbar_strip',
      rimStyle: 'multi_turbine'
    },
    colors: [0xffbe00, 0xff5500, 0x76ff03, 0x00e5ff, 0xff2a2a, 0xaa00ff, 0xf5f5f5]
  },
  lamborghini: {
    id: 'lamborghini',
    name: 'LAMBORGHINI AVENTADOR SVJ',
    category: 'super',
    glbUrl: '/models/vehicles/lamborghini_lowpoly.glb',
    width: 2.06,
    length: 4.62,
    chassisH: 0.42,
    cabinH: 0.38,
    cabinW: 1.52,
    cabinL: 1.75,
    cabinZ: 0.05,
    wheelRadius: 0.36,
    wheelBase: 2.80,
    maxSpeed: 48,
    acceleration: 28,
    braking: 37,
    steerSpeed: 2.65,
    grip: 11.2,
    driftGrip: 2.75,
    maxHealth: 260,
    spoiler: true,
    bodyStyle: 'mid_engine_wedge',
    aeroKit: {
      frontSplitter: 'carbon_lip',
      hoodStyle: 'v_ridge_vents',
      sideSkirts: 'flared_intake',
      spoiler: 'gt_high_wing',
      diffuser: 'quad_fin',
      exhaust: 'center_dual',
      rearLouvers: true,
      headlightStyle: 'aggressive_led',
      taillightStyle: 'lightbar_strip',
      rimStyle: 'multi_turbine'
    },
    colors: [0xffbe00, 0xff5500, 0x76ff03, 0x00e5ff, 0xff2a2a, 0xaa00ff, 0xf5f5f5]
  },
  muscle: {
    id: 'muscle',
    name: 'BRAVADO BANSHEE R/T',
    category: 'muscle',
    width: 2.02,
    length: 4.68,
    chassisH: 0.50,
    cabinH: 0.44,
    cabinW: 1.58,
    cabinL: 1.80,
    cabinZ: 0.22,
    wheelRadius: 0.37,
    wheelBase: 2.82,
    maxSpeed: 41,
    acceleration: 24,
    braking: 30,
    steerSpeed: 2.35,
    grip: 9.4,
    driftGrip: 2.2,
    maxHealth: 320,
    spoiler: true,
    bodyStyle: 'muscle_coupe',
    aeroKit: {
      frontSplitter: 'chin_spoiler',
      hoodStyle: 'power_bulge',
      sideSkirts: 'standard',
      spoiler: 'ducktail',
      diffuser: 'dual_fin',
      exhaust: 'dual_outer',
      headlightStyle: 'classic_quad',
      taillightStyle: 'sleek_led',
      rimStyle: 'deep_dish'
    },
    colors: [0x1c2833, 0xc0392b, 0x2980b9, 0xd4ac0d, 0x27ae60, 0xd35400]
  },
  sedan: {
    id: 'sedan',
    name: 'TAILGATER SEDAN',
    category: 'sedan',
    width: 1.92,
    length: 4.52,
    chassisH: 0.54,
    cabinH: 0.52,
    cabinW: 1.62,
    cabinL: 2.15,
    cabinZ: 0.05,
    wheelRadius: 0.35,
    wheelBase: 2.7,
    maxSpeed: 33,
    acceleration: 17,
    braking: 28,
    steerSpeed: 2.25,
    grip: 9.5,
    driftGrip: 3.0,
    maxHealth: 300,
    bodyStyle: 'three_box_sedan',
    aeroKit: {
      frontSplitter: 'none',
      hoodStyle: 'smooth',
      sideSkirts: 'standard',
      spoiler: 'none',
      diffuser: 'none',
      exhaust: 'single_left',
      headlightStyle: 'angled_led',
      taillightStyle: 'sleek_led',
      rimStyle: 'five_spoke_star'
    },
    colors: [0x34495e, 0x7f8c8d, 0x2980b9, 0x8e44ad, 0xc0392b, 0xecf0f1, 0x2c3e50]
  },
  suv: {
    id: 'suv',
    name: 'BALLER SUV',
    category: 'suv',
    width: 2.1,
    length: 4.8,
    chassisH: 0.68,
    cabinH: 0.62,
    cabinW: 1.85,
    cabinL: 2.85,
    cabinZ: 0.3,
    wheelRadius: 0.42,
    wheelBase: 2.9,
    maxSpeed: 30,
    acceleration: 15,
    braking: 25,
    steerSpeed: 2.0,
    grip: 9.0,
    driftGrip: 3.2,
    maxHealth: 420,
    bodyStyle: 'box_suv',
    aeroKit: {
      frontSplitter: 'none',
      hoodStyle: 'smooth',
      sideSkirts: 'step_bar',
      spoiler: 'none',
      diffuser: 'none',
      exhaust: 'dual_outer',
      roofRails: true,
      headlightStyle: 'truck_stacked',
      taillightStyle: 'vertical',
      rimStyle: 'steelie'
    },
    colors: [0x1c2833, 0x566573, 0x1e8449, 0x784212, 0xd0d3d4, 0x922b21]
  },
  jeep: {
    id: 'jeep',
    name: 'CANIS MESA JUNGLE 4x4',
    category: 'suv',
    glbUrl: '/models/vehicles/jeep_offroad.glb',
    glbRoughness: 0.62,
    glbMetalness: 0.18,
    hideProceduralTrunk: true,
    width: 2.14,
    length: 4.56,
    chassisH: 0.68,
    cabinH: 0.68,
    cabinW: 1.72,
    cabinL: 2.35,
    cabinZ: 0.15,
    wheelRadius: 0.46,
    wheelBase: 2.84,
    maxSpeed: 34,
    acceleration: 20,
    braking: 28,
    steerSpeed: 2.25,
    grip: 10.2,
    driftGrip: 3.4,
    maxHealth: 480,
    bodyStyle: 'box_suv',
    aeroKit: {
      frontSplitter: 'none',
      hoodStyle: 'smooth',
      sideSkirts: 'step_bar',
      spoiler: 'none',
      diffuser: 'none',
      exhaust: 'dual_outer',
      roofRails: true,
      headlightStyle: 'truck_stacked',
      taillightStyle: 'vertical',
      rimStyle: 'steelie'
    },
    colors: [0x3d4f32, 0x9e845c, 0x262c30, 0x7c3a27, 0x4f5d4e, 0xb59b6b]
  },
  pickup: {
    id: 'pickup',
    name: 'BRAVADO BISON',
    category: 'pickup',
    width: 2.08,
    length: 5.0,
    chassisH: 0.64,
    cabinH: 0.60,
    cabinW: 1.82,
    cabinL: 1.7,
    cabinZ: -0.4,
    wheelRadius: 0.42,
    wheelBase: 3.05,
    maxSpeed: 31,
    acceleration: 16,
    braking: 26,
    steerSpeed: 2.05,
    grip: 8.8,
    driftGrip: 2.8,
    maxHealth: 400,
    isPickup: true,
    bodyStyle: 'pickup_truck',
    aeroKit: {
      frontSplitter: 'bullbar',
      hoodStyle: 'power_bulge',
      sideSkirts: 'step_bar',
      spoiler: 'none',
      diffuser: 'none',
      exhaust: 'single_left',
      headlightStyle: 'truck_stacked',
      taillightStyle: 'vertical',
      rimStyle: 'steelie'
    },
    colors: [0xb03a2e, 0x1f618d, 0xd4ac0d, 0x2e4053, 0xba4a00, 0x117a65]
  },
  police: {
    id: 'police',
    name: 'LSPD INTERCEPTOR',
    category: 'police',
    width: 1.96,
    length: 4.65,
    chassisH: 0.54,
    cabinH: 0.50,
    cabinW: 1.65,
    cabinL: 2.15,
    cabinZ: 0.05,
    wheelRadius: 0.36,
    wheelBase: 2.78,
    maxSpeed: 40,
    acceleration: 23,
    braking: 32,
    steerSpeed: 2.4,
    grip: 10.2,
    driftGrip: 2.9,
    maxHealth: 360,
    isPolice: true,
    bodyStyle: 'three_box_sedan',
    aeroKit: {
      frontSplitter: 'bullbar',
      hoodStyle: 'smooth',
      sideSkirts: 'standard',
      spoiler: 'ducktail',
      diffuser: 'none',
      exhaust: 'dual_outer',
      headlightStyle: 'angled_led',
      taillightStyle: 'sleek_led',
      rimStyle: 'steelie'
    },
    colors: [0x11161d]
  },
  van: {
    id: 'van',
    name: 'BRAVADO RUMPO VAN',
    category: 'van',
    width: 2.08,
    length: 4.95,
    chassisH: 0.66,
    cabinH: 0.78,
    cabinW: 1.88,
    cabinL: 3.35,
    cabinZ: 0.25,
    wheelRadius: 0.40,
    wheelBase: 3.0,
    maxSpeed: 34,
    acceleration: 18,
    braking: 28,
    steerSpeed: 2.15,
    grip: 9.2,
    driftGrip: 3.0,
    maxHealth: 480,
    bodyStyle: 'box_suv',
    aeroKit: {
      frontSplitter: 'none',
      hoodStyle: 'smooth',
      sideSkirts: 'step_bar',
      spoiler: 'none',
      diffuser: 'none',
      exhaust: 'single_left',
      roofRails: false,
      headlightStyle: 'truck_stacked',
      taillightStyle: 'vertical',
      rimStyle: 'steelie'
    },
    colors: [0x181b20, 0x2c3e50, 0xd0d3d4, 0x424949]
  },
  limo: {
    id: 'limo',
    name: 'DUNDREARY STRETCH LIMO',
    category: 'sedan',
    width: 1.98,
    length: 6.80,
    chassisH: 0.52,
    cabinH: 0.50,
    cabinW: 1.66,
    cabinL: 4.10,
    cabinZ: 0.10,
    wheelRadius: 0.36,
    wheelBase: 4.60,
    maxSpeed: 35,
    acceleration: 16,
    braking: 27,
    steerSpeed: 1.85,
    grip: 9.6,
    driftGrip: 3.1,
    maxHealth: 380,
    bodyStyle: 'three_box_sedan',
    aeroKit: {
      frontSplitter: 'none',
      hoodStyle: 'smooth',
      sideSkirts: 'standard',
      spoiler: 'none',
      diffuser: 'none',
      exhaust: 'dual_outer',
      headlightStyle: 'classic_quad',
      taillightStyle: 'sleek_led',
      rimStyle: 'multi_turbine'
    },
    colors: [0x0d0f12, 0xf5f5f5]
  },
  metro_bus: {
    id: 'metro_bus',
    name: 'VICE-DALE METRO MULE XC-40',
    category: 'bus',
    isBus: true,
    glbUrl: '/models/vehicles/metro_bus_lowpoly.glb',
    width: 2.56,
    length: 10.60,
    chassisH: 0.94,
    cabinH: 1.62,
    cabinW: 2.48,
    cabinL: 9.80,
    cabinZ: 0.0,
    wheelRadius: 0.48,
    wheelBase: 5.80,
    maxSpeed: 27,
    acceleration: 11.5,
    braking: 22.0,
    steerSpeed: 1.55,
    grip: 9.8,
    driftGrip: 4.2,
    maxHealth: 850,
    doorFrontZ: -4.15,
    doorRearZ: 0.85,
    bodyStyle: 'box_suv',
    aeroKit: {
      frontSplitter: 'none',
      hoodStyle: 'smooth',
      sideSkirts: 'standard',
      spoiler: 'none',
      diffuser: 'none',
      exhaust: 'single_left',
      roofRails: false,
      headlightStyle: 'truck_stacked',
      taillightStyle: 'vertical',
      rimStyle: 'steelie'
    },
    colors: [0x00e5ff, 0xff2a85, 0x0ea5e9]
  },
  coach_bus: {
    id: 'coach_bus',
    name: 'DASHOUND INTERCITY EXPRESS',
    category: 'bus',
    isBus: true,
    isCoach: true,
    glbUrl: '/models/vehicles/coach_bus_lowpoly.glb',
    width: 2.58,
    length: 11.40,
    chassisH: 1.18,
    cabinH: 1.64,
    cabinW: 2.50,
    cabinL: 10.50,
    cabinZ: 0.0,
    wheelRadius: 0.50,
    wheelBase: 6.20,
    maxSpeed: 32,
    acceleration: 13.5,
    braking: 24.0,
    steerSpeed: 1.50,
    grip: 9.6,
    driftGrip: 4.0,
    maxHealth: 950,
    doorFrontZ: -4.55,
    doorRearZ: 1.15,
    bodyStyle: 'box_suv',
    aeroKit: {
      frontSplitter: 'none',
      hoodStyle: 'smooth',
      sideSkirts: 'standard',
      spoiler: 'none',
      diffuser: 'none',
      exhaust: 'dual_outer',
      roofRails: false,
      headlightStyle: 'truck_stacked',
      taillightStyle: 'vertical',
      rimStyle: 'steelie'
    },
    colors: [0xf59e0b, 0xdc2626, 0x1d4ed8]
  }
};

/** Register a custom vehicle or sports car blueprint at runtime. */
export function registerVehicleType(id, spec) {
  VEHICLE_TYPES[id] = { id, ...spec };
  return VEHICLE_TYPES[id];
}

let cachedHeadlightTex = null;
function getHeadlightProjectorTexture() {
  if (cachedHeadlightTex) return cachedHeadlightTex;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 256);

  const drawBeam = (cx) => {
    const grad = ctx.createRadialGradient(cx, 244, 4, cx, 120, 195);
    grad.addColorStop(0.0, 'rgba(255, 250, 220, 0.92)');
    grad.addColorStop(0.18, 'rgba(255, 244, 195, 0.58)');
    grad.addColorStop(0.55, 'rgba(255, 236, 170, 0.20)');
    grad.addColorStop(1.0, 'rgba(255, 236, 170, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx - 10, 252);
    ctx.lineTo(cx + 10, 252);
    ctx.lineTo(cx + 58, 4);
    ctx.lineTo(cx - 58, 4);
    ctx.closePath();
    ctx.fill();
  };

  drawBeam(42);
  drawBeam(86);

  cachedHeadlightTex = new THREE.CanvasTexture(canvas);
  cachedHeadlightTex.needsUpdate = true;
  return cachedHeadlightTex;
}

const vehicleGltfLoader = new GLTFLoader();
const vehicleGlbCache = new Map(); // url -> Promise<{ bodyGeo, wheelGeos }>
let sharedGlbWheelMat = null;

function loadVehicleGLBTemplate(url) {
  if (!vehicleGlbCache.has(url)) {
    const promise = new Promise((resolve, reject) => {
      vehicleGltfLoader.load(
        url,
        (gltf) => {
          let bodyGeo = null;
          const wheelGeos = { FL: null, FR: null, RL: null, RR: null };
          const doorGeos = { Front: null, Rear: null };

          gltf.scene.updateMatrixWorld(true);
          gltf.scene.traverse((node) => {
            if (!node.isMesh || !node.geometry) return;
            const g = node.geometry.clone();
            // Blender -Y forward exports to glTF +Z; rotate Math.PI on Y so forward is Three.js -Z
            g.rotateY(Math.PI);
            g.computeVertexNormals();
            g.computeBoundingBox();
            g.computeBoundingSphere();

            if (node.name === 'Body' || node.name.startsWith('Body')) {
              bodyGeo = g;
            } else if (node.name.includes('Wheel_FL')) {
              wheelGeos.FL = g;
            } else if (node.name.includes('Wheel_FR')) {
              wheelGeos.FR = g;
            } else if (node.name.includes('Wheel_RL')) {
              wheelGeos.RL = g;
            } else if (node.name.includes('Wheel_RR')) {
              wheelGeos.RR = g;
            } else if (node.name.includes('Door_Front')) {
              // Convert node.position through the same Math.PI Y rotation
              doorGeos.Front = {
                geo: g,
                pos: new THREE.Vector3(-node.position.x, node.position.y, -node.position.z)
              };
            } else if (node.name.includes('Door_Rear')) {
              doorGeos.Rear = {
                geo: g,
                pos: new THREE.Vector3(-node.position.x, node.position.y, -node.position.z)
              };
            }
          });

          if (!bodyGeo) {
            reject(new Error(`Missing Body mesh in vehicle GLB: ${url}`));
            return;
          }
          resolve({ bodyGeo, wheelGeos, doorGeos });
        },
        undefined,
        reject
      );
    });
    vehicleGlbCache.set(url, promise);
  }
  return vehicleGlbCache.get(url);
}

/**
 * Clones the 1-draw-call vertex-colored Body geometry and tints only the paint-zone
 * vertices (Giallo yellow base in COLOR_0) to `bodyColorHex`, preserving carbon aero,
 * tinted glass, glowing Y-LED headlights/taillights, and titanium exhausts.
 */
function createTintedGLBBodyGeometry(baseGeo, bodyColorHex, isBus = false) {
  const geo = baseGeo.clone();
  const colAttr = geo.attributes.color;
  if (!colAttr) return geo;

  const targetColor = new THREE.Color(bodyColorHex);
  const count = colAttr.count;
  const hasAlpha = colAttr.itemSize === 4;
  for (let i = 0; i < count; i++) {
    const r = colAttr.getX(i);
    const g = colAttr.getY(i);
    const b = colAttr.getZ(i);
    if (isBus) {
      // Bus GLBs encode route-tintable livery zones in vertex alpha (>= 0.92) or cyan base RGB
      const a = hasAlpha ? colAttr.getW(i) : 0;
      const isAlphaZone = hasAlpha && a >= 0.91;
      const isCyanBase = !hasAlpha && r < 0.15 && g > 0.50 && b > 0.60;
      if (isAlphaZone || isCyanBase) {
        const shade = (hasAlpha ? a < 0.97 : g < 0.72) ? 0.76 : 1.0;
        colAttr.setXYZ(i, targetColor.r * shade, targetColor.g * shade, targetColor.b * shade);
      }
    } else if (r > 0.50 && g > 0.25 && b < 0.12) {
      // Secondary dark-crease paint (r < 0.88) keeps 0.78x shading contrast
      const shade = r < 0.88 ? 0.78 : 1.0;
      colAttr.setXYZ(i, targetColor.r * shade, targetColor.g * shade, targetColor.b * shade);
    }
  }
  colAttr.needsUpdate = true;
  return geo;
}

function attachGLBVehicleOverlay(modelObj, spec, bodyColor) {
  if (!spec.glbUrl) return;
  loadVehicleGLBTemplate(spec.glbUrl)
    .then(({ bodyGeo, wheelGeos, doorGeos }) => {
      const tintedGeo = createTintedGLBBodyGeometry(bodyGeo, bodyColor, !!spec.isBus);
      const glbBodyMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: spec.glbRoughness ?? (spec.isBus ? 0.34 : 0.26),
        metalness: spec.glbMetalness ?? (spec.isBus ? 0.25 : 0.38),
        flatShading: true
      });
      // Preserve explosion charred state if destroyed before GLB finished loading
      if (modelObj.bodyMat && modelObj.bodyMat.color.getHex() === 0x1f1f1f) {
        glbBodyMat.color.setHex(0x1f1f1f);
        glbBodyMat.roughness = 0.95;
      }

      const glbBodyMesh = new THREE.Mesh(tintedGeo, glbBodyMat);
      glbBodyMesh.name = `GLB_${spec.id}_Body`;
      glbBodyMesh.castShadow = true;
      glbBodyMesh.receiveShadow = true;

      // Hide procedural V2 chassis meshes inside bodyGroup while keeping lights & seated driver
      for (const child of modelObj.bodyGroup.children) {
        if (child.isMesh) {
          child.visible = false;
        }
      }
      if ((spec.isBus || spec.hideProceduralTrunk) && modelObj.trunkLidPivot) {
        modelObj.trunkLidPivot.visible = false;
      }
      modelObj.bodyGroup.add(glbBodyMesh);
      modelObj.chassis = glbBodyMesh;
      modelObj.bodyMat = glbBodyMat;

      // Attach articulated curb-side bus doors if exported in GLB
      if (doorGeos && (doorGeos.Front || doorGeos.Rear)) {
        if (doorGeos.Front && modelObj.doorFrontPivot) {
          modelObj.doorFrontPivot.clear();
          modelObj.doorFrontPivot.position.copy(doorGeos.Front.pos);
          modelObj.doorFrontBasePos = doorGeos.Front.pos.clone();
          const dMesh = new THREE.Mesh(createTintedGLBBodyGeometry(doorGeos.Front.geo, bodyColor, true), glbBodyMat);
          dMesh.castShadow = true;
          modelObj.doorFrontPivot.add(dMesh);
        }
        if (doorGeos.Rear && modelObj.doorRearPivot) {
          modelObj.doorRearPivot.clear();
          modelObj.doorRearPivot.position.copy(doorGeos.Rear.pos);
          modelObj.doorRearBasePos = doorGeos.Rear.pos.clone();
          const dMesh = new THREE.Mesh(createTintedGLBBodyGeometry(doorGeos.Rear.geo, bodyColor, true), glbBodyMat);
          dMesh.castShadow = true;
          modelObj.doorRearPivot.add(dMesh);
        }
      }

      if (!sharedGlbWheelMat) {
        sharedGlbWheelMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.35,
          metalness: 0.35,
          flatShading: true
        });
      }

      const keys = ['FL', 'FR', 'RL', 'RR'];
      modelObj.wheels.forEach((w, idx) => {
        const wGeo = wheelGeos[keys[idx]] || wheelGeos.FL;
        if (!wGeo) return;
        w.spin.clear();
        const wMesh = new THREE.Mesh(wGeo, sharedGlbWheelMat);
        wMesh.castShadow = true;
        wMesh.receiveShadow = true;
        w.spin.add(wMesh);
      });
    })
    .catch((err) => {
      console.warn('[VehicleModels] Failed to load vehicle GLB, keeping V2 fallback:', err);
    });
}

export function buildVehicleModel(typeKey = 'sedan', colorHex = null, version = VEHICLE_MODEL_VERSION) {
  const spec = VEHICLE_TYPES[typeKey] || VEHICLE_TYPES.sedan;
  const bodyColor = colorHex ?? spec.colors[Math.floor(Math.random() * spec.colors.length)];
  const headlightTex = getHeadlightProjectorTexture();

  if (version === 1) {
    return buildVehicleModelV1(spec, bodyColor, headlightTex);
  }
  const modelObj = buildVehicleModelV2(spec.id, spec, bodyColor, headlightTex);
  if (spec.glbUrl) {
    attachGLBVehicleOverlay(modelObj, spec, bodyColor);
  }
  return modelObj;
}
