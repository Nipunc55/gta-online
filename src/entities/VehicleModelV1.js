import * as THREE from 'three';
import { createLightBeamMaterial } from '../world/LightBeamMaterial.js';

// Legacy V1 (~130-triangle boxy primitive vehicle builder) kept for instant fallback.

export function buildVehicleModelV1(spec, bodyColor, headlightTex) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    roughness: 0.32,
    metalness: 0.65,
    flatShading: true
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.8, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1d2b3a,
    roughness: 0.15,
    metalness: 0.85,
    transparent: true,
    opacity: 0.78
  });

  const baseY = spec.wheelRadius + spec.chassisH * 0.5 - 0.05;

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(spec.width, spec.chassisH, spec.length), bodyMat);
  chassis.position.y = baseY;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  bodyGroup.add(chassis);

  const fBumper = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.98, 0.22, 0.22), trimMat);
  fBumper.position.set(0, baseY - spec.chassisH * 0.25, -spec.length / 2 - 0.06);
  bodyGroup.add(fBumper);

  const rBumper = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.98, 0.24, 0.22), trimMat);
  rBumper.position.set(0, baseY - spec.chassisH * 0.25, spec.length / 2 + 0.06);
  bodyGroup.add(rBumper);

  const cabinY = baseY + spec.chassisH * 0.5 + spec.cabinH * 0.5 - 0.02;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(spec.cabinW, spec.cabinH, spec.cabinL), glassMat);
  cabin.position.set(0, cabinY, spec.cabinZ);
  cabin.castShadow = true;
  bodyGroup.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(spec.cabinW - 0.1, 0.08, spec.cabinL - 0.18), bodyMat);
  roof.position.set(0, cabinY + spec.cabinH * 0.5 + 0.02, spec.cabinZ);
  bodyGroup.add(roof);

  if (spec.spoiler) {
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.92, 0.08, 0.32), trimMat);
    spoiler.position.set(0, baseY + spec.chassisH * 0.5 + 0.22, spec.length * 0.45);
    bodyGroup.add(spoiler);
  }

  if (spec.isPickup) {
    const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.88, 0.08, 1.65), trimMat);
    bedFloor.position.set(0, baseY + spec.chassisH * 0.5 + 0.02, 1.35);
    bodyGroup.add(bedFloor);
  }

  const driverGroup = new THREE.Group();
  const dTorso = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.40, 0.25),
    new THREE.MeshStandardMaterial({ color: spec.isPolice ? 0x1b263b : 0x16a085, roughness: 0.7 })
  );
  dTorso.position.set(-0.36, cabinY - 0.06, spec.cabinZ - 0.1);
  const dHead = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.24, 0.22),
    new THREE.MeshStandardMaterial({ color: 0xe0ac69, roughness: 0.7 })
  );
  dHead.position.set(-0.36, cabinY + 0.24, spec.cabinZ - 0.1);
  driverGroup.add(dTorso, dHead);
  driverGroup.visible = false;
  bodyGroup.add(driverGroup);

  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff8d6 });
  const blMat = new THREE.MeshBasicMaterial({ color: 0x990011 });
  const headlightGroup = new THREE.Group();
  bodyGroup.add(headlightGroup);

  const beamLen = 9.0;
  const beamGeo = new THREE.ConeGeometry(1.5, beamLen, 18, 1, true);
  beamGeo.translate(0, -beamLen * 0.5, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = createLightBeamMaterial({ color: 0xfff1c8, intensity: 0.22, lengthFalloff: 1.6, edgeFalloff: 2.0 });

  [-spec.width * 0.34, spec.width * 0.34].forEach((lx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.13, 0.05), hlMat);
    hl.position.set(lx, baseY + 0.05, -spec.length / 2 - 0.03);
    bodyGroup.add(hl);

    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(lx, baseY + 0.05, -spec.length / 2 - 0.04);
    beam.rotation.x = -0.075;
    headlightGroup.add(beam);

    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.05), blMat);
    bl.position.set(lx, baseY + 0.06, spec.length / 2 + 0.03);
    bodyGroup.add(bl);
  });

  const poolW = spec.width * 2.55;
  const poolL = 13.0;
  const poolGeo = new THREE.PlaneGeometry(poolW, poolL);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    map: headlightTex,
    color: 0xfff7d6,
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2
  });
  const groundPool = new THREE.Mesh(poolGeo, poolMat);
  groundPool.position.set(0, 0.03, -spec.length / 2 - poolL * 0.5 + 0.2);
  groundPool.renderOrder = 1;
  root.add(groundPool);

  const spotLight = new THREE.SpotLight(0xfff5d6, 26, 38, Math.PI * 0.28, 0.55, 1.2);
  spotLight.position.set(0, baseY + 0.12, -spec.length / 2 - 0.05);
  spotLight.castShadow = false;
  const spotTarget = new THREE.Object3D();
  spotTarget.position.set(0, -0.5, -spec.length / 2 - 18);
  bodyGroup.add(spotLight);
  bodyGroup.add(spotTarget);
  spotLight.target = spotTarget;

  let policeRed = null, policeBlue = null;
  if (spec.isPolice) {
    const doorMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.4 });
    [-spec.width / 2 - 0.01, spec.width / 2 + 0.01].forEach((dx) => {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.02, spec.chassisH * 0.88, 1.65), doorMat);
      door.position.set(dx, baseY, 0.05);
      bodyGroup.add(door);
    });
    const barY = cabinY + spec.cabinH * 0.5 + 0.12;
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.10, 0.24), trimMat);
    barBase.position.set(0, barY, spec.cabinZ);
    bodyGroup.add(barBase);

    policeRed = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.22), new THREE.MeshBasicMaterial({ color: 0xff1122 }));
    policeRed.position.set(-0.30, barY + 0.01, spec.cabinZ);
    bodyGroup.add(policeRed);

    policeBlue = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.22), new THREE.MeshBasicMaterial({ color: 0x1177ff }));
    policeBlue.position.set(0.30, barY + 0.01, spec.cabinZ);
    bodyGroup.add(policeBlue);
  }

  const wheelGeo = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.28, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(spec.wheelRadius * 0.58, spec.wheelRadius * 0.58, 0.30, 8);
  rimGeo.rotateZ(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.85, flatShading: true });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd5d8dc, metalness: 0.8, roughness: 0.25 });

  const wx = spec.width * 0.5;
  const wz = spec.wheelBase * 0.5;
  const wheelCoords = [
    { x: -wx, z: -wz, isFront: true },
    { x: wx, z: -wz, isFront: true },
    { x: -wx, z: wz, isFront: false },
    { x: wx, z: wz, isFront: false }
  ];
  const wheels = [];
  let frontL = null, frontR = null;

  wheelCoords.forEach((wc) => {
    const wg = new THREE.Group();
    wg.position.set(wc.x, spec.wheelRadius, wc.z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    spin.add(tire, rim);
    wg.add(spin);
    root.add(wg);
    wheels.push({ group: wg, spin, isFront: wc.isFront });
    if (wc.isFront && wc.x < 0) frontL = wg;
    if (wc.isFront && wc.x > 0) frontR = wg;
  });

  return {
    root,
    bodyGroup,
    chassis,
    bodyMat,
    brakeMat: blMat,
    headlightMat: hlMat,
    headlightGroup,
    groundPool,
    spotLight,
    spotTarget,
    driverGroup,
    wheels,
    frontL,
    frontR,
    policeRed,
    policeBlue,
    spec
  };
}
