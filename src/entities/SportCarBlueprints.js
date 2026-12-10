// Declarative vehicle body profiles & modular aero kits.
// Adding a new sports car or supercar only requires adding a preset entry
// with a `bodyStyle` and `aeroKit` configuration.

export const BODY_PROFILES = {
  // Ultra-low cab-forward wedge supercar (e.g. Pegassi Infernus SV)
  mid_engine_wedge: {
    noseTipY: 0.24,
    hoodStartY: 0.42,
    cowlY: 0.68,
    beltY: 0.74,
    rearDeckY: 0.80,
    tailY: 0.64,
    noseZ: -0.98,
    hoodZ: -0.62,
    cowlZ: -0.34,
    rearDeckZ: 0.52,
    tailZ: 0.98,
    noseW: 0.86,
    midW: 1.00,
    tailW: 0.95,
    tumblehome: 0.14,
    roofFrontRatio: -0.22,
    roofRearRatio: 0.36,
    roofWidthRatio: 0.74,
    fastback: true,
    sideIntake: true
  },

  // Sleek front/mid-engine GT coupe (e.g. Grotti Cheetah GT)
  gt_fastback: {
    noseTipY: 0.28,
    hoodStartY: 0.50,
    cowlY: 0.72,
    beltY: 0.76,
    rearDeckY: 0.78,
    tailY: 0.66,
    noseZ: -0.98,
    hoodZ: -0.66,
    cowlZ: -0.26,
    rearDeckZ: 0.56,
    tailZ: 0.98,
    noseW: 0.88,
    midW: 1.00,
    tailW: 0.94,
    tumblehome: 0.13,
    roofFrontRatio: -0.14,
    roofRearRatio: 0.40,
    roofWidthRatio: 0.76,
    fastback: true,
    sideIntake: true
  },

  // Long-hood aggressive muscle coupe (e.g. Bravado Banshee R/T)
  muscle_coupe: {
    noseTipY: 0.36,
    hoodStartY: 0.66,
    cowlY: 0.78,
    beltY: 0.80,
    rearDeckY: 0.78,
    tailY: 0.70,
    noseZ: -1.00,
    hoodZ: -0.78,
    cowlZ: -0.16,
    rearDeckZ: 0.56,
    tailZ: 0.98,
    noseW: 0.93,
    midW: 1.00,
    tailW: 0.96,
    tumblehome: 0.10,
    roofFrontRatio: -0.08,
    roofRearRatio: 0.42,
    roofWidthRatio: 0.80,
    fastback: true,
    sideIntake: false
  },

  // Balanced 3-box executive sedan & police interceptor
  three_box_sedan: {
    noseTipY: 0.34,
    hoodStartY: 0.62,
    cowlY: 0.76,
    beltY: 0.78,
    rearDeckY: 0.78,
    tailY: 0.70,
    noseZ: -0.98,
    hoodZ: -0.74,
    cowlZ: -0.30,
    rearDeckZ: 0.56,
    tailZ: 0.98,
    noseW: 0.92,
    midW: 1.00,
    tailW: 0.94,
    tumblehome: 0.10,
    roofFrontRatio: -0.20,
    roofRearRatio: 0.36,
    roofWidthRatio: 0.82,
    fastback: false,
    sideIntake: false
  },

  // Tall full-size SUV with flat roofline
  box_suv: {
    noseTipY: 0.42,
    hoodStartY: 0.78,
    cowlY: 0.92,
    beltY: 0.94,
    rearDeckY: 0.94,
    tailY: 0.86,
    noseZ: -0.98,
    hoodZ: -0.76,
    cowlZ: -0.34,
    rearDeckZ: 0.88,
    tailZ: 0.98,
    noseW: 0.94,
    midW: 1.00,
    tailW: 0.97,
    tumblehome: 0.08,
    roofFrontRatio: -0.24,
    roofRearRatio: 0.84,
    roofWidthRatio: 0.85,
    fastback: false,
    sideIntake: false
  },

  // Heavy-duty pickup truck with open cargo bed
  pickup_truck: {
    noseTipY: 0.42,
    hoodStartY: 0.80,
    cowlY: 0.92,
    beltY: 0.92,
    rearDeckY: 0.90,
    tailY: 0.84,
    noseZ: -0.98,
    hoodZ: -0.76,
    cowlZ: -0.36,
    rearDeckZ: 0.24,
    tailZ: 0.98,
    noseW: 0.94,
    midW: 1.00,
    tailW: 0.98,
    tumblehome: 0.07,
    roofFrontRatio: -0.26,
    roofRearRatio: 0.18,
    roofWidthRatio: 0.86,
    fastback: false,
    sideIntake: false
  }
};

export function getBodyProfile(style) {
  return BODY_PROFILES[style] || BODY_PROFILES.three_box_sedan;
}
