import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const HELICOPTER_TYPES = {
  police_maverick: {
    id: 'police_maverick',
    name: 'LSPD TACTICAL GUNSHIP',
    category: 'armed_police_heli',
    sizeClass: 'MEDIUM',
    glbUrl: '/models/vehicles/heli_police_maverick.glb',
    glbRoughness: 0.48,
    glbMetalness: 0.28,
    width: 4.8,
    length: 11.2,
    rotorRadius: 5.4,
    cameraDist: 15.0,
    maxSpeed: 54,
    climbSpeed: 16,
    descendSpeed: 14,
    acceleration: 24,
    turnSpeed: 1.65,
    strafeSpeed: 22,
    maxHealth: 420,
    hasMachineGuns: true,
    fireRate: 0.072, // ~830 RPM alternating twin pods
    gunDamage: 34,
    isPolice: true,
    defaultColor: 0x162032,
    accentColor: 0xf8fafc
  },
  hunter: {
    id: 'hunter',
    name: 'FH-1 HUNTER ATTACK CHOPPER',
    category: 'military_gunship',
    sizeClass: 'HEAVY',
    glbUrl: '/models/vehicles/heli_hunter.glb',
    glbRoughness: 0.64,
    glbMetalness: 0.30,
    width: 5.6,
    length: 12.8,
    rotorRadius: 6.0,
    cameraDist: 16.5,
    maxSpeed: 60,
    climbSpeed: 17,
    descendSpeed: 15,
    acceleration: 26,
    turnSpeed: 1.55,
    strafeSpeed: 24,
    maxHealth: 560,
    hasMachineGuns: true,
    fireRate: 0.062, // ~960 RPM heavy rotary autocannons
    gunDamage: 42,
    isPolice: false,
    defaultColor: 0x3b4738,
    accentColor: 0x1e241d
  },
  maverick: {
    id: 'maverick',
    name: 'BUCKINGHAM MAVERICK',
    category: 'civilian_heli',
    sizeClass: 'LIGHT',
    glbUrl: '/models/vehicles/heli_maverick.glb',
    glbRoughness: 0.34,
    glbMetalness: 0.30,
    width: 4.0,
    length: 10.6,
    rotorRadius: 5.0,
    cameraDist: 14.0,
    maxSpeed: 64,
    climbSpeed: 18,
    descendSpeed: 15,
    acceleration: 28,
    turnSpeed: 1.85,
    strafeSpeed: 26,
    maxHealth: 300,
    hasMachineGuns: false,
    isPolice: false,
    defaultColor: 0xb91c1c,
    accentColor: 0xf8fafc
  },
  medevac: {
    id: 'medevac',
    name: 'PILLBOX HILL AIR AMBULANCE',
    category: 'ems_heli',
    sizeClass: 'MEDIUM',
    glbUrl: '/models/vehicles/heli_medevac.glb',
    glbRoughness: 0.42,
    glbMetalness: 0.24,
    width: 4.2,
    length: 10.6,
    rotorRadius: 5.0,
    cameraDist: 14.2,
    maxSpeed: 62,
    climbSpeed: 18,
    descendSpeed: 15,
    acceleration: 27,
    turnSpeed: 1.80,
    strafeSpeed: 25,
    maxHealth: 360,
    hasMachineGuns: false,
    isPolice: false,
    isMedevac: true,
    defaultColor: 0xdc2626,
    accentColor: 0xf8fafc
  }
};

const heliGltfLoader = new GLTFLoader();
const heliGlbCache = new Map(); // url -> Promise<{ bodyGeo, mainRotor, tailRotor }>
let sharedGlbRotorMat = null;

function loadHelicopterGLBTemplate(url) {
  if (!heliGlbCache.has(url)) {
    const promise = new Promise((resolve, reject) => {
      heliGltfLoader.load(
        url,
        (gltf) => {
          let bodyGeo = null;
          let mainRotor = null;
          let tailRotor = null;

          gltf.scene.updateMatrixWorld(true);
          gltf.scene.traverse((node) => {
            if (!node.isMesh || !node.geometry) return;
            const g = node.geometry.clone();
            // Blender -Y forward exports to glTF +Z; rotate Math.PI on Y so forward is Three.js -Z
            g.rotateY(Math.PI);
            g.computeVertexNormals();
            g.computeBoundingBox();
            g.computeBoundingSphere();

            const mappedPos = new THREE.Vector3(-node.position.x, node.position.y, -node.position.z);
            if (node.name === 'Body' || node.name.startsWith('Body')) {
              bodyGeo = g;
            } else if (node.name.includes('MainRotor')) {
              mainRotor = { geo: g, pos: mappedPos };
            } else if (node.name.includes('TailRotor')) {
              tailRotor = { geo: g, pos: mappedPos };
            }
          });

          if (!bodyGeo) {
            reject(new Error(`Missing Body mesh in helicopter GLB: ${url}`));
            return;
          }
          resolve({ bodyGeo, mainRotor, tailRotor });
        },
        undefined,
        reject
      );
    });
    heliGlbCache.set(url, promise);
  }
  return heliGlbCache.get(url);
}

/**
 * Clones the 1-draw-call vertex-colored helicopter Body geometry and tints only
 * the paint-zone vertices (warm yellow base in COLOR_0) to `primaryColorHex`,
 * preserving livery stripes, EMS crosses, glass, weapons, skids, and lights.
 */
function createTintedGLBHeliGeometry(baseGeo, primaryColorHex) {
  const geo = baseGeo.clone();
  const colAttr = geo.attributes.color;
  if (!colAttr) return geo;

  const targetColor = new THREE.Color(primaryColorHex);
  const count = colAttr.count;
  for (let i = 0; i < count; i++) {
    const r = colAttr.getX(i);
    const g = colAttr.getY(i);
    const b = colAttr.getZ(i);
    if (r > 0.50 && g > 0.25 && b < 0.12) {
      const shade = r < 0.88 ? 0.78 : 1.0;
      colAttr.setXYZ(i, targetColor.r * shade, targetColor.g * shade, targetColor.b * shade);
    }
  }
  colAttr.needsUpdate = true;
  return geo;
}

function attachGLBHelicopterOverlay(modelObj, proceduralGroup, spec, primaryColor) {
  if (!spec.glbUrl) return;
  loadHelicopterGLBTemplate(spec.glbUrl)
    .then(({ bodyGeo, mainRotor, tailRotor }) => {
      const tintedGeo = createTintedGLBHeliGeometry(bodyGeo, primaryColor);
      const glbBodyMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: spec.glbRoughness ?? 0.42,
        metalness: spec.glbMetalness ?? 0.28,
        flatShading: true
      });

      // Preserve charred explosion state if destroyed before GLB finished streaming
      if (modelObj.bodyMat && modelObj.bodyMat.color.getHex() === 0x1f1f1f) {
        glbBodyMat.color.setHex(0x1f1f1f);
        glbBodyMat.roughness = 0.95;
        glbBodyMat.metalness = 0.1;
      }

      const glbBodyMesh = new THREE.Mesh(tintedGeo, glbBodyMat);
      glbBodyMesh.name = `GLB_${spec.id}_Body`;
      glbBodyMesh.castShadow = true;
      glbBodyMesh.receiveShadow = true;

      if (proceduralGroup) {
        proceduralGroup.visible = false;
      }
      modelObj.bodyGroup.add(glbBodyMesh);
      modelObj.bodyMat = glbBodyMat;

      if (!sharedGlbRotorMat) {
        sharedGlbRotorMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.44,
          metalness: 0.35,
          flatShading: true
        });
      }

      if (mainRotor && modelObj.mainRotor) {
        modelObj.mainRotor.clear();
        modelObj.mainRotor.position.copy(mainRotor.pos);
        const mrMesh = new THREE.Mesh(mainRotor.geo, sharedGlbRotorMat);
        mrMesh.castShadow = true;
        modelObj.mainRotor.add(mrMesh);
      }

      if (tailRotor && modelObj.tailRotor) {
        modelObj.tailRotor.clear();
        modelObj.tailRotor.position.copy(tailRotor.pos);
        const trMesh = new THREE.Mesh(tailRotor.geo, sharedGlbRotorMat);
        trMesh.castShadow = true;
        modelObj.tailRotor.add(trMesh);
      }
    })
    .catch((err) => {
      console.warn('[HelicopterModels] Failed to load helicopter GLB, keeping procedural fallback:', err);
    });
}

export function buildHelicopterModel(typeKey = 'maverick', colorHex = null) {
  const spec = HELICOPTER_TYPES[typeKey] || HELICOPTER_TYPES.maverick;
  const isHunter = typeKey === 'hunter';
  const isPolice = typeKey === 'police_maverick';
  const isMedevac = typeKey === 'medevac';

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const proceduralGroup = new THREE.Group();
  bodyGroup.add(proceduralGroup);
  root.add(bodyGroup);

  const primaryColor = colorHex != null ? colorHex : spec.defaultColor;
  const bodyMat = new THREE.MeshStandardMaterial({
    color: primaryColor,
    roughness: isHunter ? 0.68 : 0.36,
    metalness: isHunter ? 0.35 : 0.25
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    roughness: 0.42,
    metalness: 0.2
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e2229,
    roughness: 0.52,
    metalness: 0.65
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.12,
    metalness: 0.85,
    transparent: true,
    opacity: 0.82
  });
  const gunMetalMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f36,
    roughness: 0.4,
    metalness: 0.8
  });

  // --- 1. LANDING SKIDS ---
  const skidW = isHunter ? 1.35 : 1.15;
  const skidLen = isHunter ? 4.4 : 3.9;
  const skidGeo = new THREE.CylinderGeometry(0.065, 0.065, skidLen, 8);
  skidGeo.rotateX(Math.PI / 2);
  const strutGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.95, 6);

  for (const side of [-1, 1]) {
    const skid = new THREE.Mesh(skidGeo, darkMetalMat);
    skid.position.set(side * skidW, 0.12, -0.2);
    skid.castShadow = true;
    proceduralGroup.add(skid);

    // Curved upturned front toe on each skid
    const toe = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.55), darkMetalMat);
    toe.position.set(side * skidW, 0.24, -skidLen * 0.5 - 0.35);
    toe.rotation.x = 0.48;
    proceduralGroup.add(toe);

    // Front & rear landing struts
    for (const sz of [-1.05, 0.9]) {
      const strut = new THREE.Mesh(strutGeo, darkMetalMat);
      strut.position.set(side * (skidW * 0.82), 0.58, sz);
      strut.rotation.z = side * 0.28;
      proceduralGroup.add(strut);
    }
  }

  // --- 2. FUSELAGE & COCKPIT ---
  if (isHunter) {
    // Sleek armored tandem attack hull
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.45, 5.2), bodyMat);
    hull.position.set(0, 1.55, 0.1);
    hull.castShadow = true;
    proceduralGroup.add(hull);

    // Sloped armored nose cone
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.0, 2.2), bodyMat);
    nose.position.set(0, 1.38, -3.2);
    nose.rotation.x = 0.16;
    nose.castShadow = true;
    proceduralGroup.add(nose);

    // Tandem stepped canopy glass
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.72, 3.0), glassMat);
    canopy.position.set(0, 2.32, -1.05);
    canopy.rotation.x = 0.12;
    proceduralGroup.add(canopy);

    // Twin side turbine nacelles
    for (const side of [-1, 1]) {
      const turbine = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 2.5, 8), accentMat);
      turbine.rotation.x = Math.PI / 2;
      turbine.position.set(side * 1.02, 2.18, 0.9);
      proceduralGroup.add(turbine);
    }
  } else {
    // Maverick / LSPD Tactical Gunship / Medevac cabin
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.65, 4.1), bodyMat);
    cabin.position.set(0, 1.68, -0.15);
    cabin.castShadow = true;
    proceduralGroup.add(cabin);

    // White LSPD upper stripe / executive two-tone stripe
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.42, 4.05), accentMat);
    stripe.position.set(0, 1.55, -0.15);
    proceduralGroup.add(stripe);

    // Aerodynamic rounded nose & panoramic cockpit glass
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.78, 1.15, 1.75), bodyMat);
    nose.position.set(0, 1.42, -2.75);
    nose.rotation.x = 0.22;
    nose.castShadow = true;
    proceduralGroup.add(nose);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.92, 1.95), glassMat);
    windshield.position.set(0, 2.02, -2.18);
    windshield.rotation.x = 0.42;
    proceduralGroup.add(windshield);

    // Side cabin windows
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.72, 2.1), glassMat);
    sideGlass.position.set(0, 1.98, -0.55);
    proceduralGroup.add(sideGlass);

    // Top engine cowling / turbine fairing
    const cowling = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.65, 2.85), accentMat);
    cowling.position.set(0, 2.75, 0.45);
    proceduralGroup.add(cowling);
  }

  // --- 3. TAIL BOOM & VERTICAL FIN ---
  const tailLen = isHunter ? 5.8 : 5.2;
  const tailBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.46, tailLen, 8), bodyMat);
  tailBoom.rotation.x = Math.PI / 2;
  tailBoom.position.set(0, 1.92, 2.1 + tailLen * 0.46);
  tailBoom.castShadow = true;
  proceduralGroup.add(tailBoom);

  // Horizontal tail stabilizer wings
  const hStab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.62), accentMat);
  hStab.position.set(0, 1.95, 2.1 + tailLen * 0.72);
  proceduralGroup.add(hStab);

  // Vertical tail fin
  const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.85, 1.05), bodyMat);
  vFin.position.set(0, 2.55, 2.1 + tailLen * 0.9);
  vFin.rotation.x = -0.25;
  vFin.castShadow = true;
  proceduralGroup.add(vFin);

  // --- 4. MAIN ROTOR MAST & 4-BLADE ASSEMBLY ---
  const mastY = isHunter ? 2.85 : 3.18;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.68, 8), darkMetalMat);
  mast.position.set(0, mastY, 0.05);
  proceduralGroup.add(mast);

  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, mastY + 0.32, 0.05);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.18, 10), darkMetalMat);
  mainRotor.add(hub);

  const bladeLen = spec.rotorRadius * 2;
  const blade1 = new THREE.Mesh(new THREE.BoxGeometry(bladeLen, 0.045, 0.28), darkMetalMat);
  const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, bladeLen), darkMetalMat);
  // Subtle yellow rotor tips for visual readability while spinning
  const tipMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  for (const dir of [-1, 1]) {
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.055, 0.3), tipMat);
    t1.position.x = dir * (spec.rotorRadius - 0.22);
    mainRotor.add(t1);
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.055, 0.45), tipMat);
    t2.position.z = dir * (spec.rotorRadius - 0.22);
    mainRotor.add(t2);
  }
  mainRotor.add(blade1, blade2);
  bodyGroup.add(mainRotor);

  // --- 5. TAIL ROTOR ASSEMBLY ---
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.26, 2.65, 2.1 + tailLen * 0.92);
  const tBlade1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.55, 0.16), darkMetalMat);
  const tBlade2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 1.55), darkMetalMat);
  tailRotor.add(tBlade1, tBlade2);
  bodyGroup.add(tailRotor);

  // --- 6. ARMED HELICOPTER STUB WINGS & TWIN MACHINE GUN PODS ---
  const gunMuzzles = [];
  if (spec.hasMachineGuns) {
    const wingSpan = isHunter ? 5.0 : 3.9;
    const stubWing = new THREE.Mesh(new THREE.BoxGeometry(wingSpan, 0.18, 1.05), isHunter ? bodyMat : darkMetalMat);
    stubWing.position.set(0, 1.48, -0.35);
    stubWing.castShadow = true;
    proceduralGroup.add(stubWing);

    const podOffsetX = isHunter ? 2.15 : 1.72;
    for (const side of [-1, 1]) {
      // Weapon housing pod
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.38, 1.55), gunMetalMat);
      pod.position.set(side * podOffsetX, 1.24, -0.65);
      pod.castShadow = true;
      proceduralGroup.add(pod);

      // Twin rotary machine gun barrels protruding forward
      for (const bOff of [-0.09, 0.09]) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.045, 1.45, 6), darkMetalMat);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(side * podOffsetX + bOff, 1.22, -1.95);
        proceduralGroup.add(barrel);
      }

      // Muzzle flash node (pulsed when firing; kept outside proceduralGroup)
      const muzzleFlash = new THREE.Mesh(
        new THREE.ConeGeometry(0.24, 0.85, 6),
        new THREE.MeshBasicMaterial({ color: 0xffd24c, transparent: true, opacity: 0.92 })
      );
      muzzleFlash.rotation.x = -Math.PI / 2;
      muzzleFlash.position.set(side * podOffsetX, 1.22, -2.95);
      muzzleFlash.visible = false;
      bodyGroup.add(muzzleFlash);

      gunMuzzles.push({
        localOffset: new THREE.Vector3(side * podOffsetX, 1.22, -2.75),
        flashMesh: muzzleFlash
      });
    }

    // Chin turret sensor/cannon pod on Hunter & Police Gunship
    const turret = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), darkMetalMat);
    turret.position.set(0, 0.92, -3.15);
    proceduralGroup.add(turret);
  }

  // --- 7. SEARCHLIGHT / HEADLIGHT & POLICE / EMS STROBE LIGHTS ---
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0x2c3038 });
  const searchLens = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), headlightMat);
  searchLens.position.set(0, 0.96, isHunter ? -3.45 : -3.5);
  bodyGroup.add(searchLens);

  const spotLight = new THREE.SpotLight(0xfff6d8, 4.5, 95, Math.PI / 5, 0.45, 1.2);
  spotLight.position.set(0, 0.95, -3.55);
  const spotTarget = new THREE.Object3D();
  spotTarget.position.set(0, -18, -32);
  bodyGroup.add(spotTarget);
  spotLight.target = spotTarget;
  spotLight.visible = false;
  bodyGroup.add(spotLight);

  let policeRed = null;
  let policeBlue = null;
  if (isPolice) {
    policeRed = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.16, 0.28),
      new THREE.MeshBasicMaterial({ color: 0x440008 })
    );
    policeRed.position.set(-0.92, 0.95, -2.15);
    bodyGroup.add(policeRed);

    policeBlue = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.16, 0.28),
      new THREE.MeshBasicMaterial({ color: 0x081844 })
    );
    policeBlue.position.set(0.92, 0.95, -2.15);
    bodyGroup.add(policeBlue);
  }

  let emsStrobeA = null;
  let emsStrobeB = null;
  if (isMedevac) {
    emsStrobeA = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.14, 0.24),
      new THREE.MeshBasicMaterial({ color: 0x3b080a })
    );
    emsStrobeA.position.set(-0.86, 0.96, -2.15);
    bodyGroup.add(emsStrobeA);

    emsStrobeB = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.14, 0.24),
      new THREE.MeshBasicMaterial({ color: 0x2a2f36 })
    );
    emsStrobeB.position.set(0.86, 0.96, -2.15);
    bodyGroup.add(emsStrobeB);
  }

  const modelObj = {
    root,
    bodyGroup,
    bodyMat,
    mainRotor,
    tailRotor,
    gunMuzzles,
    headlightMat,
    spotLight,
    policeRed,
    policeBlue,
    emsStrobeA,
    emsStrobeB
  };

  if (spec.glbUrl) {
    attachGLBHelicopterOverlay(modelObj, proceduralGroup, spec, primaryColor);
  }

  return modelObj;
}
