// Pure data description of the city: road grid, districts, sidewalks, lane graph,
// traffic-light timing and ground heights. No rendering here.
import { makeRng } from '../core/MathUtils.js';

export const GRID = 8;                // blocks per side (Island 1: Los Santos)
export const PITCH = 90;              // distance between road centre lines
export const ROAD_HALF = 8;           // half road width (2 lanes each direction)
export const SIDEWALK_W = 3;          // sidewalk width
export const CITY_HALF = (GRID * PITCH) / 2; // 360 -> outer road centre lines
export const ROAD_EXTENT = CITY_HALF + ROAD_HALF; // roads end here
export const LAND_HALF = 410;         // edge of solid land
export const BEACH_HALF = 460;        // edge of sand (slopes into water)
export const WORLD_LIMIT = 478;       // legacy Island 1 boundary
export const WORLD_BOUNDS = { minX: -1380, maxX: 478, minZ: -478, maxZ: 1180 };
export const CURB_H = 0.15;           // sidewalk / block slab height

// Island 3 ("Isla Perdida" — Abandoned Jungle Cartel Island in SW Ocean)
export const CARTEL_ISLAND = {
  cx: -560,
  cz: 860,
  halfExtent: 260,
  radius: 235,
  hqPlateauY: 9.0,
  hqPlateauRadius: 34,
  airstrip: {
    runway: { minX: -136, maxX: -114, minZ: -85, maxZ: 95, y: 2.2 },
    apron: { minX: -176, maxX: -134, minZ: -38, maxZ: 22, y: 2.2 }
  },
  dock: {
    cx: 175,
    cz: -70,
    minX: 152,
    maxX: 198,
    minZ: -74.5,
    maxZ: -65.5,
    y: 1.15
  }
};
export const LANE_OFFSETS = [2.0, 5.6]; // inner / outer lane centre offsets (right-hand traffic)
export const SIDEWALK_OFFSET = ROAD_HALF + SIDEWALK_W / 2; // 9.5

// Island 2 (Vice Island) across the Western Bay
export const ISLAND2_CX = -990;
export const ISLAND2_CZ = 0;
export const ISLAND2_GRID = 6;
export const ISLAND2_HALF = (ISLAND2_GRID * PITCH) / 2; // 270
export const ISLAND2_ROAD_EXTENT_X = ISLAND2_HALF + ROAD_HALF; // 278
export const ISLAND2_ROAD_EXTENT_Z = ISLAND2_HALF + ROAD_HALF; // 278
export const ISLAND2_LAND_HALF = 320;
export const ISLAND2_BEACH_HALF = 370;

// Ocean Bay Suspension Bridge connecting Island 1 (-368, 0) <-> Island 2 (-712, 0)
export const BRIDGE_X_MAX = -368;
export const BRIDGE_X_MIN = -712;
export const BRIDGE_CX = (BRIDGE_X_MIN + BRIDGE_X_MAX) / 2; // -540
export const BRIDGE_HALF_LEN = (BRIDGE_X_MAX - BRIDGE_X_MIN) / 2; // 172
export const BRIDGE_PEAK_H = 6.5;

// Single Double-Track Bay Steel Truss Railway Bridge (North of Road Bridge at z = -52)
export const RAIL_BRIDGE_Z = -52.0;
export const RAIL_BRIDGE_HALF_W = 5.3;
export const RAIL_TRACK_SPACING = 5.0; // North track z=-54.5 (EB), South track z=-49.5 (WB)
export const RAIL_BRIDGE_X0 = -655;
export const RAIL_BRIDGE_X1 = -433;
export const RAIL_BRIDGE_PEAK_H = 5.2;
export const RAIL_CORNER_RADIUS = 32;
export const RAIL_HEAD_Y = CURB_H + 0.22;

export const ROADS = [];
for (let i = 0; i <= GRID; i++) ROADS.push(-CITY_HALF + i * PITCH);

export const ISLAND2_ROADS_X = [];
export const ISLAND2_ROADS_Z = [];
for (let i = 0; i <= ISLAND2_GRID; i++) {
  ISLAND2_ROADS_X.push(ISLAND2_CX - ISLAND2_HALF + i * PITCH);
  ISLAND2_ROADS_Z.push(ISLAND2_CZ - ISLAND2_HALF + i * PITCH);
}

export const DISTRICT = {
  DOWNTOWN: 'downtown',
  MIDTOWN: 'midtown',
  RESIDENTIAL: 'residential',
  PARK: 'park',
  GRAND_PARK: 'grand_park',
  INDUSTRIAL: 'industrial',
  PARKING: 'parking',
  POLICE: 'police',
  HOSPITAL: 'hospital',
  AMMU: 'ammunation',
  MALL: 'mall',
  NIGHTCLUB: 'nightclub',
  BAR: 'bar',
  SAKURA: 'sakura',
  VICE_STRIP: 'vice_strip',
  VICE_DOWNTOWN: 'vice_downtown',
  VICE_MARINA: 'vice_marina',
  VICE_RESIDENTIAL: 'vice_residential',
  VICE_PARK: 'vice_park',
  VICE_AIRPORT: 'vice_airport',
  VICE_DESERT: 'vice_desert',
  VICE_DEALERSHIP: 'vice_dealership'
};

// Merged 2x2 Sandy Shores Desert zone in Northwest Vice Island: bx in [0, 1], bz in [0, 1]
// Internal intersection (1, 1) at (-1170, -180) and its 4 road segments are absorbed into open desert.
export const DESERT_BOUNDS = {
  minX: -1260 + ROAD_HALF, // -1252
  maxX: -1080 - ROAD_HALF, // -1088
  minZ: -270 + ROAD_HALF,  // -262
  maxZ: -90 - ROAD_HALF,   // -98
  cx: -1170,
  cz: -180
};

// Merged 2x2 Grand Central Park superblock in Los Santos: bx in [5, 6], bz in [1, 2]
// Internal intersection (180, -180) and its 4 road segments are absorbed into the park.
export const GRAND_PARK_BOUNDS = {
  minX: 90 + ROAD_HALF,   // 98
  maxX: 270 - ROAD_HALF,  // 262
  minZ: -270 + ROAD_HALF, // -262
  maxZ: -90 - ROAD_HALF,  // -98
  cx: 180,
  cz: -180
};

// Vice Island International Airport (Escobar International) compound bounds
// Occupies the south-eastern 2x3 block zone of Vice Island: bx in [4, 5], bz in [3, 4, 5]
export const AIRPORT_BOUNDS = {
  minX: -900 + ROAD_HALF, // -892
  maxX: -720 - ROAD_HALF, // -728
  minZ: 0 + ROAD_HALF,    // 8
  maxZ: 270 - ROAD_HALF,  // 262
  gateX: -810,            // Main North Security Gate on Airport Access Road (z = 0)
  gateZ: 8
};

const SPECIAL_BLOCKS = {
  '2,5': DISTRICT.PARK,
  '5,1': DISTRICT.GRAND_PARK,
  '6,1': DISTRICT.GRAND_PARK,
  '5,2': DISTRICT.GRAND_PARK,
  '6,2': DISTRICT.GRAND_PARK,
  '6,6': DISTRICT.PARK,
  '6,4': DISTRICT.INDUSTRIAL,
  '7,4': DISTRICT.INDUSTRIAL,
  '7,5': DISTRICT.INDUSTRIAL,
  '4,5': DISTRICT.PARKING,
  '1,2': DISTRICT.PARKING,
  '6,3': DISTRICT.PARKING,
  '2,2': DISTRICT.POLICE,
  '5,5': DISTRICT.HOSPITAL,
  '4,2': DISTRICT.AMMU,
  '4,4': DISTRICT.MALL,
  '5,3': DISTRICT.NIGHTCLUB,
  '3,5': DISTRICT.BAR,
  '2,4': DISTRICT.SAKURA,
  '3,4': DISTRICT.SAKURA
};

// Nightlife Hotspots (Nightclubs & Bars) where party/tipsy women hang out
export const NIGHTLIFE_VENUES = [
  {
    id: 'malibu_club',
    name: 'Malibu Nightclub',
    type: 'nightclub',
    cx: 135,
    cz: -45,
    entrance: { x: 135, z: -14 },
    radius: 46,
    hangoutSpots: [
      { x: 126.5, z: -15.5, yaw: 0.2 },
      { x: 131.5, z: -13.0, yaw: -0.15 },
      { x: 138.5, z: -13.0, yaw: 0.1 },
      { x: 143.5, z: -15.5, yaw: -0.3 },
      { x: 135.0, z: -18.0, yaw: 0.0 }
    ]
  },
  {
    id: 'roxy_bar',
    name: 'Vice Roxy Bar & Lounge',
    type: 'bar',
    cx: -45,
    cz: 135,
    entrance: { x: -45, z: 104 },
    radius: 46,
    hangoutSpots: [
      { x: -53.5, z: 105.5, yaw: Math.PI - 0.2 },
      { x: -48.5, z: 103.5, yaw: Math.PI + 0.1 },
      { x: -41.5, z: 103.5, yaw: Math.PI - 0.1 },
      { x: -36.5, z: 105.5, yaw: Math.PI + 0.25 }
    ]
  },
  {
    id: 'neon_palms_club',
    name: 'Neon Palms Club & Bar',
    type: 'nightclub',
    cx: -1215,
    cz: 45,
    entrance: { x: -1249, z: 45 },
    radius: 48,
    hangoutSpots: [
      { x: -1249.5, z: 36.0, yaw: Math.PI / 2 },
      { x: -1249.5, z: 45.0, yaw: Math.PI / 2 },
      { x: -1249.5, z: 54.0, yaw: Math.PI / 2 }
    ]
  }
];

// Central Plaza Shopping Mall (Block [4, 4]) multi-story geometry & rolling staircases
export const MALL_BOUNDS = {
  cx: 45,
  cz: 45,
  x0: 14,
  x1: 76,
  z0: 14,
  z1: 76,
  atrX0: 28,
  atrX1: 62,
  atrZ0: 28,
  atrZ1: 62,
  floorH: 5.0
};

export const MALL_LANDINGS = [
  { x0: 28, x1: 34, z0: 35, z1: 39, y: CURB_H + 5.0 },  // 2F West escalator landing
  { x0: 56, x1: 62, z0: 33, z1: 37, y: CURB_H + 5.0 },  // 2F East escalator landing
  { x0: 56, x1: 62, z0: 51, z1: 55, y: CURB_H + 10.0 }  // 3F East escalator landing
];

// Precinct 04 Police Station (Block [2, 2]) rooftop helipad & courtyard access ramp
export const POLICE_HELIPAD = {
  cx: -135,
  cz: -155,
  x0: -160,
  x1: -110,
  z0: -166,
  z1: -144,
  roofY: CURB_H + 14.3, // 14.45m (above building roof slab 14.15m)
  ramp: {
    x0: -115.2,
    x1: -110.2,
    zStart: -120,
    zEnd: -144,
    yStart: CURB_H,
    yEnd: CURB_H + 14.3
  },
  elevatorBase: { x: -118.5, z: -142.6, y: CURB_H },
  elevatorRoof: { x: -118.5, z: -147.0, y: CURB_H + 14.3 }
};

// Pillbox Hill Hospital (Block [5, 5]) rooftop helipad
export const HOSPITAL_HELIPAD = {
  cx: 135,
  cz: 135,
  x0: 113,
  x1: 157,
  z0: 118,
  z1: 152,
  roofY: CURB_H + 22.75 // 22.90m
};

export const MALL_ESCALATORS = [
  // West pair: Floor 1 <-> Floor 2
  { id: 'w_up',   x0: 29.0, x1: 31.2, zStart: 53, zEnd: 39, yStart: CURB_H,        yEnd: CURB_H + 5.0,  dirZ: -1, speed: 2.3 },
  { id: 'w_down', x0: 31.6, x1: 33.8, zStart: 39, zEnd: 53, yStart: CURB_H + 5.0,  yEnd: CURB_H,        dirZ:  1, speed: 2.3 },
  // East pair: Floor 2 <-> Floor 3
  { id: 'e_up',   x0: 56.2, x1: 58.4, zStart: 37, zEnd: 51, yStart: CURB_H + 5.0,  yEnd: CURB_H + 10.0, dirZ:  1, speed: 2.3 },
  { id: 'e_down', x0: 58.8, x1: 61.0, zStart: 51, zEnd: 37, yStart: CURB_H + 10.0, yEnd: CURB_H + 5.0,  dirZ: -1, speed: 2.3 }
];

// Vice Island Lamborghini Luxury Car Dealership & Showroom (Block [4, 2], right on z = 0 boulevard across from Airport)
export const LAMBO_DEALERSHIP = {
  bx: 4,
  bz: 2,
  cx: -855,
  cz: -45,
  // Building footprint inside block (48m wide x 34m deep, shifted slightly north for a grand front forecourt)
  x0: -879,
  x1: -831,
  z0: -68,
  z1: -34,
  doorX0: -861,
  doorX1: -849,
  height: 9.5,
  deskPos: { x: -855, z: -63.5 }
};

// Vice-Dale Metro Mule Central Bus Depot & Corporate HQ (Los Santos Industrial Block [7, 5])
export const METRO_DEPOT_BOUNDS = {
  bx: 7,
  bz: 5,
  cx: 315,
  cz: 135,
  x0: 278,
  x1: 352,
  z0: 98,
  z1: 172,
  hqPos: { x: 290, z: 135 }
};

/**
 * Helper to construct a bus stop with exact curb-bay coordinates, sidewalk shelter transform,
 * and 5 ordered NPC queue slots facing the approaching lane.
 * Heading convention: 0 = North (-Z), PI = South (+Z), -PI/2 = East (+X), +PI/2 = West (-X).
 */
function makeBusStop(id, name, island, roadCoord, midCoord, heading) {
  const fwdX = -Math.sin(heading);
  const fwdZ = -Math.cos(heading);
  const rightX = Math.cos(heading);
  const rightZ = -Math.sin(heading);

  // Center of road at mid-block
  const isNS = Math.abs(fwdZ) > 0.5;
  const rx = isNS ? roadCoord : midCoord;
  const rz = isNS ? midCoord : roadCoord;

  // Bus pull-in bay (6.2m right of centerline -> right curb doors sit 0.52m from 8.0m curb)
  const bayX = rx + rightX * 6.2;
  const bayZ = rz + rightZ * 6.2;

  // Sidewalk shelter at 10.25m right of centerline, facing toward the road
  const shelterX = rx + rightX * 10.25;
  const shelterZ = rz + rightZ * 10.25;
  const roadFacingYaw = Math.atan2(-rightX, -rightZ);

  // Totem sign 3.6m ahead of shelter along bus travel direction
  const signX = rx + rightX * 8.65 + fwdX * 3.6;
  const signZ = rz + rightZ * 8.65 + fwdZ * 3.6;

  // 5 neatly spaced NPC queue slots along the sidewalk curb (slot 0 near front door)
  const queueSlots = [];
  for (let i = 0; i < 5; i++) {
    const along = 2.6 - i * 1.15;
    const curbOff = i === 4 ? 9.85 : 8.95; // slot 4 sits on shelter bench
    queueSlots.push({
      x: rx + rightX * curbOff + fwdX * along,
      z: rz + rightZ * curbOff + fwdZ * along,
      yaw: roadFacingYaw,
      isBench: i === 4,
      occupiedBy: null
    });
  }

  return {
    id,
    name,
    island,
    x: bayX,
    z: bayZ,
    heading,
    roadX: rx,
    roadZ: rz,
    shelterX,
    shelterZ,
    shelterRotY: roadFacingYaw,
    signX,
    signZ,
    queueSlots
  };
}

export const BUS_STOPS = [
  // Island 1: Los Santos (9 stops)
  makeBusStop('LS_MALL',     'Central Plaza Mall',         1,    0,   45,  0),
  makeBusStop('LS_AMMU',     'Midtown Ammu-Nation',        1,    0, -135,  0),
  makeBusStop('LS_PARK_N',   'Grand Central Park North',   1, -270,  180, -Math.PI / 2),
  makeBusStop('LS_DEPOT',    'Metro Mule Central Depot',   1,  270,  135,  Math.PI),
  makeBusStop('LS_HOSP',     'Pillbox Medical Center',     1,  180,  135,  Math.PI / 2),
  makeBusStop('LS_MARINA',   'Vespucci South Pier',        1,  360,  -45,  Math.PI / 2),
  makeBusStop('LS_PD',       'Mission Row Precinct 04',    1, -180, -135,  0),
  makeBusStop('LS_DOWNTOWN', 'Maze Financial Core',        1,    0,  -45, -Math.PI / 2),
  makeBusStop('LS_BRIDGE_W', 'Ocean Bay Bridge Plaza',     1,    0, -315,  Math.PI / 2),

  // Island 2: Vice Island (5 stops)
  makeBusStop('VC_AIRPORT',  'Escobar Airport & Lambo',    2,    0, -855,  Math.PI / 2),
  makeBusStop('VC_DOWNTOWN', 'Vice Downtown Metro',        2,    0,-1035,  Math.PI / 2),
  makeBusStop('VC_STRIP',    'Ocean Drive Neon Strip',     2,-1260,   45,  Math.PI),
  makeBusStop('VC_SOUTH',    'Vice South Palms',           2,  180,-1035, -Math.PI / 2),
  makeBusStop('VC_MARINA',   'Vice Bay Marina East',       2, -900,  -45,  0)
];

export const BUS_ROUTES = [
  {
    id: 'M1',
    name: 'METRO MULE M1 • LOS SANTOS LOOP',
    shortLabel: 'M1 DOWNTOWN',
    typeKey: 'metro_bus',
    color: 0x00e5ff,
    cssColor: '#00e5ff',
    fleetCount: 2,
    island: 1,
    stops: ['LS_MALL', 'LS_AMMU', 'LS_PARK_N', 'LS_DEPOT', 'LS_HOSP', 'LS_MARINA', 'LS_PD', 'LS_DOWNTOWN']
  },
  {
    id: 'M2',
    name: 'VICE MULE M2 • NEON STRIP LOOP',
    shortLabel: 'M2 VICE STRIP',
    typeKey: 'metro_bus',
    color: 0xff2a85,
    cssColor: '#ff2a85',
    fleetCount: 1,
    island: 2,
    stops: ['VC_AIRPORT', 'VC_DOWNTOWN', 'VC_STRIP', 'VC_SOUTH', 'VC_MARINA']
  },
  {
    id: 'X3',
    name: 'DASHOUND X3 • AIRPORT EXPRESS',
    shortLabel: 'X3 EXPRESS',
    typeKey: 'coach_bus',
    color: 0xf59e0b,
    cssColor: '#f59e0b',
    fleetCount: 1,
    crossBay: true,
    stops: ['LS_MALL', 'LS_BRIDGE_W', 'VC_AIRPORT', 'VC_MARINA', 'LS_DOWNTOWN'],
    lockedBridgeStops: ['LS_MALL', 'LS_BRIDGE_W', 'LS_DEPOT', 'LS_DOWNTOWN']
  }
];

const ISLAND2_SPECIAL_BLOCKS = {
  '0,0': DISTRICT.VICE_DESERT,
  '1,0': DISTRICT.VICE_DESERT,
  '0,1': DISTRICT.VICE_DESERT,
  '1,1': DISTRICT.VICE_DESERT,
  '2,2': DISTRICT.VICE_PARK,
  '3,4': DISTRICT.VICE_PARK,
  '4,2': DISTRICT.VICE_DEALERSHIP,
  '5,1': DISTRICT.VICE_MARINA,
  '4,3': DISTRICT.VICE_AIRPORT,
  '4,4': DISTRICT.VICE_AIRPORT,
  '4,5': DISTRICT.VICE_AIRPORT,
  '5,3': DISTRICT.VICE_AIRPORT,
  '5,4': DISTRICT.VICE_AIRPORT,
  '5,5': DISTRICT.VICE_AIRPORT
};

export class CityLayout {
  constructor(seed = 2026) {
    this.rng = makeRng(seed);
    this.blocks = [];
    this.island2Blocks = [];
    this.bridgeOpen = false;
    this.cartelIsland = null;
    this.dynamicHeightProviders = [];
    this.railSamples = [];
    this.railTotalLength = 0;
    this.buildBlocks();
    this.buildIsland2Blocks();
    this.buildLaneGraph();
    this.buildSidewalkGraph();
    this.buildPOIRegistry();
    this.buildRailLoop();
    this.lightTimer = 0;
    this.lightCycle = 22; // seconds for full cycle
  }

  // ---------------------------------------------------------------- blocks
  buildBlocks() {
    for (let bx = 0; bx < GRID; bx++) {
      for (let bz = 0; bz < GRID; bz++) {
        const x0 = ROADS[bx] + ROAD_HALF;
        const x1 = ROADS[bx + 1] - ROAD_HALF;
        const z0 = ROADS[bz] + ROAD_HALF;
        const z1 = ROADS[bz + 1] - ROAD_HALF;
        const c = (GRID - 1) / 2;
        const ring = Math.max(Math.abs(bx - c), Math.abs(bz - c));
        let type;
        const key = `${bx},${bz}`;
        if (SPECIAL_BLOCKS[key]) {
          type = SPECIAL_BLOCKS[key];
          if (key === '2,4') this.rng(); // preserve RNG sequence for downstream blocks
        }
        else if (ring < 1) type = DISTRICT.DOWNTOWN;
        else if (ring < 2) type = this.rng.chance(0.6) ? DISTRICT.DOWNTOWN : DISTRICT.MIDTOWN;
        else if (ring < 3) type = DISTRICT.MIDTOWN;
        else type = DISTRICT.RESIDENTIAL;
        this.blocks.push({
          bx, bz, type, ring, island: 1,
          x0, x1, z0, z1,
          cx: (x0 + x1) / 2,
          cz: (z0 + z1) / 2
        });
      }
    }
  }

  buildIsland2Blocks() {
    for (let bx = 0; bx < ISLAND2_GRID; bx++) {
      for (let bz = 0; bz < ISLAND2_GRID; bz++) {
        const x0 = ISLAND2_ROADS_X[bx] + ROAD_HALF;
        const x1 = ISLAND2_ROADS_X[bx + 1] - ROAD_HALF;
        const z0 = ISLAND2_ROADS_Z[bz] + ROAD_HALF;
        const z1 = ISLAND2_ROADS_Z[bz + 1] - ROAD_HALF;
        const c = (ISLAND2_GRID - 1) / 2;
        const ring = Math.max(Math.abs(bx - c), Math.abs(bz - c));
        const key = `${bx},${bz}`;
        let type;
        if (ISLAND2_SPECIAL_BLOCKS[key]) type = ISLAND2_SPECIAL_BLOCKS[key];
        else if (bx === 0) type = DISTRICT.VICE_STRIP; // Ocean Drive Art Deco beachfront strip
        else if (ring < 1.2) type = DISTRICT.VICE_DOWNTOWN;
        else if (bx >= 4) type = DISTRICT.VICE_MARINA;
        else type = DISTRICT.VICE_RESIDENTIAL;

        this.island2Blocks.push({
          bx, bz, type, ring, island: 2,
          x0, x1, z0, z1,
          cx: (x0 + x1) / 2,
          cz: (z0 + z1) / 2
        });
      }
    }
  }

  getBlock(bx, bz) {
    if (bx < 0 || bz < 0 || bx >= GRID || bz >= GRID) return null;
    return this.blocks[bx * GRID + bz];
  }

  findBlock(type) {
    return this.blocks.find((b) => b.type === type) || this.island2Blocks.find((b) => b.type === type);
  }

  blockAt(x, z) {
    if (x < -540) {
      for (let i = 0; i < ISLAND2_GRID; i++) {
        if (x > ISLAND2_ROADS_X[i] && x < ISLAND2_ROADS_X[i + 1]) {
          for (let j = 0; j < ISLAND2_GRID; j++) {
            if (z > ISLAND2_ROADS_Z[j] && z < ISLAND2_ROADS_Z[j + 1]) {
              return this.island2Blocks[i * ISLAND2_GRID + j];
            }
          }
        }
      }
      return null;
    }
    for (let i = 0; i < GRID; i++) {
      if (x > ROADS[i] && x < ROADS[i + 1]) {
        for (let j = 0; j < GRID; j++) {
          if (z > ROADS[j] && z < ROADS[j + 1]) return this.getBlock(i, j);
        }
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- queries
  setCartelIsland(ci) {
    this.cartelIsland = ci;
  }

  isOnCartelIsland(x, z) {
    return Math.abs(x - CARTEL_ISLAND.cx) <= CARTEL_ISLAND.halfExtent &&
           Math.abs(z - CARTEL_ISLAND.cz) <= CARTEL_ISLAND.halfExtent;
  }

  getIslandAt(x, z) {
    if (this.isOnCartelIsland(x, z)) return 3;
    if (x < -620) return 2;
    if (x <= -410) return 'bridge';
    return 1;
  }

  getBridgeHeight(x) {
    if (x <= BRIDGE_X_MIN || x >= BRIDGE_X_MAX) return 0;
    const u = (x - BRIDGE_CX) / BRIDGE_HALF_LEN;
    return Math.max(0, BRIDGE_PEAK_H * Math.cos(u * Math.PI * 0.5));
  }

  getRailBridgeDeckHeight(x) {
    if (x <= RAIL_BRIDGE_X0 || x >= RAIL_BRIDGE_X1) return CURB_H;
    const t = (x - RAIL_BRIDGE_X0) / (RAIL_BRIDGE_X1 - RAIL_BRIDGE_X0);
    return CURB_H + Math.sin(t * Math.PI) * RAIL_BRIDGE_PEAK_H;
  }

  isNearRailTrack(x, z, pad = 6.0) {
    const samples = this.railSamples;
    if (!samples || samples.length === 0) return false;
    const thr2 = (pad + 1.5) * (pad + 1.5);
    for (let i = 0; i < samples.length; i += 4) {
      const dx = samples[i].x - x;
      const dz = samples[i].z - z;
      if (dx * dx + dz * dz <= thr2) return true;
    }
    return false;
  }

  buildRailLoop() {
    const raw = [];

    const pushSample = (x, z) => {
      if (raw.length > 0) {
        const last = raw[raw.length - 1];
        if ((last.x - x) * (last.x - x) + (last.z - z) * (last.z - z) < 0.0025) return;
      }
      const isBridge =
        x >= RAIL_BRIDGE_X0 &&
        x <= RAIL_BRIDGE_X1 &&
        Math.abs(z - RAIL_BRIDGE_Z) <= RAIL_BRIDGE_HALF_W;
      const y = isBridge ? (this.getRailBridgeDeckHeight(x) + 0.22) : RAIL_HEAD_Y;
      raw.push({ x, y, z, isBridge });
    };

    const appendStraight = (ax, az, bx, bz) => {
      const len = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.round(len / 2.0));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        pushSample(ax + (bx - ax) * t, az + (bz - az) * t);
      }
    };

    const appendKeyholeBulb = (xBulb, zMid, h, rIn, rBulb, dirX) => {
      const dx = Math.sqrt((rBulb + rIn) * (rBulb + rIn) - (h + rIn) * (h + rIn));
      const phi = Math.atan2(dx, h + rIn);
      const emitLocal = (lx, lz) => {
        if (dirX < 0) pushSample(xBulb + lx, zMid + lz);
        else pushSample(xBulb - lx, zMid - lz);
      };

      // 1. Lead-in arc centered at (dx, h + rIn), theta from -PI/2 to -PI/2 - phi
      for (let k = 0; k <= 16; k++) {
        const th = -Math.PI * 0.5 - (k / 16) * phi;
        emitLocal(dx + rIn * Math.cos(th), h + rIn + rIn * Math.sin(th));
      }
      // 2. Main bulb arc centered at (0, 0), angle from PI/2 - phi to 3PI/2 + phi
      const a0 = Math.PI * 0.5 - phi;
      const a1 = Math.PI * 1.5 + phi;
      for (let k = 1; k < 48; k++) {
        const a = a0 + (k / 48) * (a1 - a0);
        emitLocal(rBulb * Math.cos(a), rBulb * Math.sin(a));
      }
      // 3. Lead-out arc centered at (dx, -(h + rIn)), theta from PI/2 + phi to PI/2
      for (let k = 0; k <= 16; k++) {
        const th = Math.PI * 0.5 + phi - (k / 16) * phi;
        emitLocal(dx + rIn * Math.cos(th), -(h + rIn) + rIn * Math.sin(th));
      }
    };

    const appendPolylineWithFillets = (pts, R) => {
      let curX = pts[0][0];
      let curZ = pts[0][1];
      for (let i = 1; i < pts.length - 1; i++) {
        const pPrev = pts[i - 1];
        const pCurr = pts[i];
        const pNext = pts[i + 1];

        const inDx = pCurr[0] - pPrev[0];
        const inDz = pCurr[1] - pPrev[1];
        const inLen = Math.hypot(inDx, inDz);
        const uInX = inDx / inLen;
        const uInZ = inDz / inLen;

        const outDx = pNext[0] - pCurr[0];
        const outDz = pNext[1] - pCurr[1];
        const outLen = Math.hypot(outDx, outDz);
        const uOutX = outDx / outLen;
        const uOutZ = outDz / outLen;

        const tInX = pCurr[0] - uInX * R;
        const tInZ = pCurr[1] - uInZ * R;
        const tOutX = pCurr[0] + uOutX * R;
        const tOutZ = pCurr[1] + uOutZ * R;

        appendStraight(curX, curZ, tInX, tInZ);

        const cx = tInX + uOutX * R;
        const cz = tInZ + uOutZ * R;
        for (let k = 1; k < 28; k++) {
          const th = (k / 28) * (Math.PI * 0.5);
          const cosT = Math.cos(th);
          const sinT = Math.sin(th);
          pushSample(
            cx + (-uOutX * cosT + uInX * sinT) * R,
            cz + (-uOutZ * cosT + uInZ * sinT) * R
          );
        }
        curX = tOutX;
        curZ = tOutZ;
      }
      const last = pts[pts.length - 1];
      appendStraight(curX, curZ, last[0], last[1]);
    };

    const xTanLS = -380 + Math.sqrt(47 * 47 - 24.5 * 24.5);   // ~ -339.8908
    const xTanVI = -692 - Math.sqrt(38 * 38 - 20.5 * 20.5);   // ~ -723.9961

    // 1. SW Los Santos turnaround bulb (-339.89, 399.5) -> (-339.89, 394.5)
    appendKeyholeBulb(-380, 397.0, 2.5, 22, 25, -1);

    // 2. Inner Los Santos CCW -> Westbound Bay Bridge track (z = -49.5) -> Inner Vice Island CCW
    appendPolylineWithFillets([
      [xTanLS,  394.5],
      [ 394.5,  394.5],
      [ 394.5, -394.5],
      [-394.5, -394.5],
      [-394.5,  -49.5],
      [-693.5,  -49.5],
      [-693.5, -293.5],
      [-1283.5, -293.5],
      [-1283.5,  293.5],
      [xTanVI,  293.5]
    ], 27);

    // 3. SE Vice Island turnaround bulb (-724.0, 293.5) -> (-724.0, 298.5)
    appendKeyholeBulb(-692, 296.0, 2.5, 18, 20, 1);

    // 4. Outer Vice Island CW -> Eastbound Bay Bridge track (z = -54.5) -> Outer Los Santos CW
    appendPolylineWithFillets([
      [xTanVI,  298.5],
      [-1288.5,  298.5],
      [-1288.5, -298.5],
      [-688.5, -298.5],
      [-688.5,  -54.5],
      [-399.5,  -54.5],
      [-399.5, -399.5],
      [ 399.5, -399.5],
      [ 399.5,  399.5],
      [xTanLS,  399.5]
    ], 32);

    // Re-parameterize into an exact uniform 1.0m arc-length Lookup Table (LUT)
    const cumS = [0];
    let total = 0;
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i];
      const b = raw[(i + 1) % raw.length];
      total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      cumS.push(total);
    }

    const sampleCount = Math.max(16, Math.round(total));
    const step = total / sampleCount;
    this.railTotalLength = total;
    this.railSamples = new Array(sampleCount);

    let rIdx = 0;
    for (let i = 0; i < sampleCount; i++) {
      const s = i * step;
      while (rIdx < raw.length - 1 && cumS[rIdx + 1] < s) rIdx++;
      const a = raw[rIdx];
      const b = raw[(rIdx + 1) % raw.length];
      const segLen = cumS[rIdx + 1] - cumS[rIdx];
      const t = segLen > 1e-6 ? (s - cumS[rIdx]) / segLen : 0;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const z = a.z + (b.z - a.z) * t;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const horiz = Math.hypot(dx, dz) || 1e-6;
      this.railSamples[i] = {
        x, y, z,
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, horiz),
        isBridge: a.isBridge || b.isBridge
      };
    }
  }

  /** O(1) wrapped spline LUT sampler writing into `out` (zero allocations per frame). */
  sampleRail(distance, out) {
    const samples = this.railSamples;
    const n = samples.length;
    const total = this.railTotalLength;
    let d = distance % total;
    if (d < 0) d += total;
    const fIdx = (d / total) * n;
    const i0 = Math.floor(fIdx) % n;
    const i1 = (i0 + 1) % n;
    const t = fIdx - Math.floor(fIdx);
    const a = samples[i0];
    const b = samples[i1];
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.z = a.z + (b.z - a.z) * t;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const horiz = Math.hypot(dx, dz);
    if (horiz > 1e-5) {
      out.yaw = Math.atan2(-dx, -dz);
      out.pitch = Math.atan2(dy, horiz);
    } else {
      out.yaw = a.yaw;
      out.pitch = a.pitch;
    }
    out.isBridge = a.isBridge || b.isBridge;
    return out;
  }

  nearestRoadCoord(v, roads = ROADS) {
    let best = roads[0], bd = Infinity;
    for (const r of roads) {
      const d = Math.abs(v - r);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  isOnBridgeCorridor(x, z) {
    return x >= BRIDGE_X_MIN - 42 && x <= BRIDGE_X_MAX + 42 && Math.abs(z) <= ROAD_HALF + SIDEWALK_W;
  }

  isInsideAirport(x, z) {
    return x >= AIRPORT_BOUNDS.minX && x <= AIRPORT_BOUNDS.maxX &&
           z >= AIRPORT_BOUNDS.minZ && z <= AIRPORT_BOUNDS.maxZ;
  }

  isInsideDesert(x, z) {
    return x >= ISLAND2_CX - ISLAND2_LAND_HALF && x <= DESERT_BOUNDS.maxX &&
           z >= ISLAND2_CZ - ISLAND2_LAND_HALF && z <= DESERT_BOUNDS.maxZ;
  }

  isInsideGrandPark(x, z) {
    return x >= GRAND_PARK_BOUNDS.minX && x <= GRAND_PARK_BOUNDS.maxX &&
           z >= GRAND_PARK_BOUNDS.minZ && z <= GRAND_PARK_BOUNDS.maxZ;
  }

  isOnRoad(x, z) {
    // Bridge roadway & approach aprons (z in [-ROAD_HALF, +ROAD_HALF])
    if (x >= -678 && x <= -360 && Math.abs(z) < ROAD_HALF) return true;
    // Island 2 roads
    if (x < -620) {
      if (x < ISLAND2_CX - ISLAND2_ROAD_EXTENT_X || x > ISLAND2_CX + ISLAND2_ROAD_EXTENT_X) return false;
      if (Math.abs(z) > ISLAND2_ROAD_EXTENT_Z) return false;
      // Internal city streets removed inside the unified Airport compound (runway/apron is at CURB_H)
      if (x > -892 && x < -728 && z > 8 && z < 262) return false;
      // City streets removed inside the unified 2x2 Sandy Shores Desert (including NW outer roads)
      if (x < DESERT_BOUNDS.maxX && z < DESERT_BOUNDS.maxZ) return false;
      return Math.abs(x - this.nearestRoadCoord(x, ISLAND2_ROADS_X)) < ROAD_HALF ||
        Math.abs(z - this.nearestRoadCoord(z, ISLAND2_ROADS_Z)) < ROAD_HALF;
    }
    // Island 1 roads
    if (Math.abs(x) > ROAD_EXTENT || Math.abs(z) > ROAD_EXTENT) return false;
    // Internal city streets removed inside the unified 2x2 Grand Central Park
    if (x > GRAND_PARK_BOUNDS.minX && x < GRAND_PARK_BOUNDS.maxX &&
        z > GRAND_PARK_BOUNDS.minZ && z < GRAND_PARK_BOUNDS.maxZ) return false;
    return Math.abs(x - this.nearestRoadCoord(x, ROADS)) < ROAD_HALF ||
      Math.abs(z - this.nearestRoadCoord(z, ROADS)) < ROAD_HALF;
  }

  isOnLand(x, z) {
    if (this.isOnCartelIsland(x, z)) {
      return this.getGroundHeight(x, z) > -0.15;
    }
    if (x >= BRIDGE_X_MIN && x <= BRIDGE_X_MAX && Math.abs(z) <= ROAD_HALF + SIDEWALK_W) return true;
    if (x < -540) {
      return Math.abs(x - ISLAND2_CX) <= ISLAND2_LAND_HALF && Math.abs(z - ISLAND2_CZ) <= ISLAND2_LAND_HALF;
    }
    return Math.abs(x) <= LAND_HALF && Math.abs(z) <= LAND_HALF;
  }

  /** Height of the walkable/drivable surface at x,z (and optional currentY for multi-story interiors). */
  getGroundHeight(x, z, currentY = 0) {
    if (this.isOnCartelIsland(x, z)) {
      return this.cartelIsland ? this.cartelIsland.getGroundHeight(x, z, currentY) : -1.2;
    }
    // Bridge deck & sidewalks
    if (x > BRIDGE_X_MIN && x < BRIDGE_X_MAX && Math.abs(z) <= ROAD_HALF + SIDEWALK_W + 0.6) {
      const bh = this.getBridgeHeight(x);
      return Math.abs(z) < ROAD_HALF ? bh : bh + CURB_H;
    }
    // Single Double-Track Bay Railway Truss Bridge (z = -52)
    if (x >= RAIL_BRIDGE_X0 - 2 && x <= RAIL_BRIDGE_X1 + 2 && Math.abs(z - RAIL_BRIDGE_Z) <= RAIL_BRIDGE_HALF_W + 0.4) {
      return this.getRailBridgeDeckHeight(x);
    }
    // Bridge approach aprons (asphalt cut through beach/grass)
    if (x >= -678 && x <= -360 && Math.abs(z) < ROAD_HALF) return 0;

    let baseY = CURB_H;

    // Island 2
    if (x < -540) {
      const m = Math.max(Math.abs(x - ISLAND2_CX), Math.abs(z - ISLAND2_CZ));
      if (m > ISLAND2_LAND_HALF) {
        const t = Math.min((m - ISLAND2_LAND_HALF) / (ISLAND2_BEACH_HALF - ISLAND2_LAND_HALF), 1.6);
        baseY = -t * 0.75;
      } else {
        baseY = this.isOnRoad(x, z) ? 0 : CURB_H;
      }
      return this._applyDynamicHeights(x, z, currentY, baseY);
    }

    // Island 1
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (m > LAND_HALF) {
      // Beach slopes from 0 down into the water
      const t = Math.min((m - LAND_HALF) / (BEACH_HALF - LAND_HALF), 1.6);
      baseY = -t * 0.75;
      return this._applyDynamicHeights(x, z, currentY, baseY);
    }
    if (this.isOnRoad(x, z)) {
      return this._applyDynamicHeights(x, z, currentY, 0);
    }

    // Central Plaza Shopping Mall multi-story floors & rolling staircases
    if (x >= MALL_BOUNDS.x0 && x <= MALL_BOUNDS.x1 && z >= MALL_BOUNDS.z0 && z <= MALL_BOUNDS.z1) {
      const candidates = [CURB_H];
      const inAtrium = x > MALL_BOUNDS.atrX0 && x < MALL_BOUNDS.atrX1 && z > MALL_BOUNDS.atrZ0 && z < MALL_BOUNDS.atrZ1;
      if (!inAtrium) {
        candidates.push(CURB_H + MALL_BOUNDS.floorH);
        candidates.push(CURB_H + MALL_BOUNDS.floorH * 2);
      }
      for (const l of MALL_LANDINGS) {
        if (x >= l.x0 && x <= l.x1 && z >= l.z0 && z <= l.z1) {
          candidates.push(l.y);
        }
      }
      for (const esc of MALL_ESCALATORS) {
        const minZ = Math.min(esc.zStart, esc.zEnd);
        const maxZ = Math.max(esc.zStart, esc.zEnd);
        if (x >= esc.x0 && x <= esc.x1 && z >= minZ && z <= maxZ) {
          const t = Math.max(0, Math.min(1, (z - esc.zStart) / (esc.zEnd - esc.zStart)));
          candidates.push(esc.yStart + t * (esc.yEnd - esc.yStart));
        }
      }
      let best = CURB_H;
      const maxReachY = currentY + 0.65;
      for (let i = 0; i < candidates.length; i++) {
        if (candidates[i] <= maxReachY && candidates[i] > best) {
          best = candidates[i];
        }
      }
      return this._applyDynamicHeights(x, z, currentY, best);
    }

    // Precinct 04 Police Station rooftop helipad & courtyard access staircase/ramp
    const pr = POLICE_HELIPAD.ramp;
    if (x >= pr.x0 && x <= pr.x1 && z >= pr.zEnd - 1.2 && z <= pr.zStart + 0.6) {
      const t = Math.max(0, Math.min(1, (pr.zStart - z) / (pr.zStart - pr.zEnd)));
      const rampY = pr.yStart + t * (pr.yEnd - pr.yStart);
      if (rampY <= currentY + 1.15) return this._applyDynamicHeights(x, z, currentY, rampY);
    }
    if (x >= POLICE_HELIPAD.x0 && x <= POLICE_HELIPAD.x1 &&
        z >= POLICE_HELIPAD.z0 && z <= POLICE_HELIPAD.z1 &&
        currentY >= POLICE_HELIPAD.roofY - 1.2) {
      return this._applyDynamicHeights(x, z, currentY, POLICE_HELIPAD.roofY);
    }

    // Pillbox Hill Hospital rooftop helipad
    if (x >= HOSPITAL_HELIPAD.x0 && x <= HOSPITAL_HELIPAD.x1 &&
        z >= HOSPITAL_HELIPAD.z0 && z <= HOSPITAL_HELIPAD.z1 &&
        currentY >= HOSPITAL_HELIPAD.roofY - 1.2) {
      return this._applyDynamicHeights(x, z, currentY, HOSPITAL_HELIPAD.roofY);
    }

    return this._applyDynamicHeights(x, z, currentY, CURB_H);
  }

  _applyDynamicHeights(x, z, currentY, baseY) {
    if (!this.dynamicHeightProviders || this.dynamicHeightProviders.length === 0) return baseY;
    let best = baseY;
    const maxReachY = currentY + 1.15;
    for (let i = 0; i < this.dynamicHeightProviders.length; i++) {
      const h = this.dynamicHeightProviders[i](x, z, currentY);
      if (h !== null && h !== undefined && h <= maxReachY && h > best) {
        best = h;
      }
    }
    return best;
  }

  /** Returns conveyor velocity { vx, vz } if standing on a mall rolling staircase, else null. */
  getMallEscalatorVelocity(x, z, y) {
    if (x < MALL_BOUNDS.x0 || x > MALL_BOUNDS.x1 || z < MALL_BOUNDS.z0 || z > MALL_BOUNDS.z1) return null;
    for (const esc of MALL_ESCALATORS) {
      const minZ = Math.min(esc.zStart, esc.zEnd);
      const maxZ = Math.max(esc.zStart, esc.zEnd);
      if (x >= esc.x0 && x <= esc.x1 && z >= minZ && z <= maxZ) {
        const t = Math.max(0, Math.min(1, (z - esc.zStart) / (esc.zEnd - esc.zStart)));
        const rampY = esc.yStart + t * (esc.yEnd - esc.yStart);
        if (Math.abs(y - rampY) < 0.75) {
          return { vx: 0, vz: esc.dirZ * esc.speed };
        }
      }
    }
    return null;
  }

  /** Surface grip multiplier used by vehicles. */
  getSurfaceGrip(x, z) {
    if (x >= BRIDGE_X_MIN && x <= BRIDGE_X_MAX && Math.abs(z) <= ROAD_HALF + SIDEWALK_W) return 1;
    if (x < -540) {
      if (this.isInsideDesert(x, z)) return 0.62; // loose desert sand
      const m = Math.max(Math.abs(x - ISLAND2_CX), Math.abs(z - ISLAND2_CZ));
      if (m > ISLAND2_LAND_HALF) return 0.55;
      return 1;
    }
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (m > LAND_HALF) return 0.55; // sand
    return 1;
  }

  /** District-ish name for the HUD. */
  getAreaName(x, z) {
    if (x > BRIDGE_X_MIN && x < BRIDGE_X_MAX && Math.abs(z) <= 22) {
      return 'Ocean Bay Bridge';
    }
    if (x < -540) {
      if (this.isInsideAirport(x, z)) return 'Escobar International Airport';
      if (this.isInsideDesert(x, z)) return 'Sandy Shores Desert';
      const m = Math.max(Math.abs(x - ISLAND2_CX), Math.abs(z - ISLAND2_CZ));
      if (m > ISLAND2_LAND_HALF) return 'Vice Beach';
      const b = this.blockAt(x, z);
      if (!b) return 'Vice Island';
      const vNames = {
        vice_strip: 'Ocean Drive Strip',
        vice_downtown: 'Vice Downtown',
        vice_marina: 'Vice Marina',
        vice_residential: 'Starfish Estates',
        vice_park: 'Vice Bay Park',
        vice_airport: 'Escobar International Airport',
        vice_desert: 'Sandy Shores Desert'
      };
      return vNames[b.type] || 'Vice Island';
    }
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (m > LAND_HALF) return 'Vespucci Beach';
    const b = this.blockAt(x, z);
    if (!b) return 'Los Santos';
    const names = {
      downtown: 'Downtown',
      midtown: x > 0 ? (z > 0 ? 'Pillbox Hill' : 'Alta') : (z > 0 ? 'Strawberry' : 'Burton'),
      residential: x > 0 ? (z > 0 ? 'Mirror Park' : 'Vinewood Hills') : (z > 0 ? 'Davis' : 'Rockford Hills'),
      park: 'Legion Square Park',
      grand_park: 'Grand Central Park',
      industrial: 'Cypress Flats Industrial',
      parking: 'Public Parking',
      police: 'Mission Row Police',
      hospital: 'Pillbox Medical',
      ammunation: 'Ammu-Nation',
      mall: 'Central Plaza Mall',
      nightclub: 'Malibu Nightclub',
      bar: 'Vice Roxy Bar & Lounge'
    };
    return names[b.type] || 'Los Santos';
  }

  // ---------------------------------------------------------------- lanes
  // Intersections are nodes (i, j) at (ROADS[i], ROADS[j]).
  nodeId(i, j) { return i * (GRID + 1) + j; }

  island2NodeId(i, j) { return (GRID + 1) * (GRID + 1) + i * (ISLAND2_GRID + 1) + j; }

  buildLaneGraph() {
    this.nodes = [];
    this.island1Nodes = [];
    this.island2Nodes = [];

    // Island 1 nodes (0..80)
    for (let i = 0; i <= GRID; i++) {
      for (let j = 0; j <= GRID; j++) {
        const node = { id: this.nodeId(i, j), i, j, x: ROADS[i], z: ROADS[j], island: 1, neighbors: [] };
        this.nodes.push(node);
        this.island1Nodes.push(node);
      }
    }
    for (const n of this.island1Nodes) {
      // Skip internal intersection (6, 2) absorbed into Grand Central Park
      if (n.i === 6 && n.j === 2) continue;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [di, dj] of dirs) {
        const ni = n.i + di, nj = n.j + dj;
        if (ni < 0 || nj < 0 || ni > GRID || nj > GRID) continue;
        if (ni === 6 && nj === 2) continue;
        n.neighbors.push(this.nodeId(ni, nj));
      }
    }

    // Island 2 nodes (81..129)
    for (let i = 0; i <= ISLAND2_GRID; i++) {
      for (let j = 0; j <= ISLAND2_GRID; j++) {
        const node = {
          id: this.island2NodeId(i, j),
          i, j,
          x: ISLAND2_ROADS_X[i],
          z: ISLAND2_ROADS_Z[j],
          island: 2,
          neighbors: []
        };
        this.nodes.push(node);
        this.island2Nodes.push(node);
      }
    }
    for (const n of this.island2Nodes) {
      // Skip all intersections absorbed into Sandy Shores Desert (NW 2x2 open desert: i<=1, j<=1)
      if (n.i <= 1 && n.j <= 1) continue;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [di, dj] of dirs) {
        const ni = n.i + di, nj = n.j + dj;
        if (ni < 0 || nj < 0 || ni > ISLAND2_GRID || nj > ISLAND2_GRID) continue;
        // Skip road segments absorbed into Sandy Shores Desert
        if (ni <= 1 && nj <= 1) continue;
        // Skip internal road segments absorbed into Escobar International Airport
        if (n.i === 5 && ni === 5 && Math.min(n.j, nj) >= 3) continue;
        if (n.j === 4 && nj === 4 && Math.min(n.i, ni) >= 4) continue;
        if (n.j === 5 && nj === 5 && Math.min(n.i, ni) >= 4) continue;
        n.neighbors.push(this.island2NodeId(ni, nj));
      }
    }

    // Bridge endpoint node IDs: Island 1 (-360, 0) <-> Island 2 (-720, 0)
    this.bridgeNodeEastId = this.nodeId(0, 4);
    this.bridgeNodeWestId = this.island2NodeId(ISLAND2_GRID, 3);
    this.setBridgeOpen(this.bridgeOpen);
  }

  /** Toggle the road-graph connection across the Ocean Bay Bridge. */
  setBridgeOpen(open) {
    this.bridgeOpen = !!open;
    const east = this.nodes[this.bridgeNodeEastId];
    const west = this.nodes[this.bridgeNodeWestId];
    if (!east || !west) return;

    const addEdge = (a, bId) => {
      if (!a.neighbors.includes(bId)) a.neighbors.push(bId);
    };
    const removeEdge = (a, bId) => {
      const idx = a.neighbors.indexOf(bId);
      if (idx !== -1) a.neighbors.splice(idx, 1);
    };

    if (this.bridgeOpen) {
      addEdge(east, west.id);
      addEdge(west, east.id);
    } else {
      removeEdge(east, west.id);
      removeEdge(west, east.id);
    }
  }

  getNodesForIsland(islandId) {
    if (islandId === 2) {
      return this.island2Nodes.filter((n) => n.neighbors && n.neighbors.length > 0);
    }
    return this.island1Nodes.filter((n) => n.neighbors && n.neighbors.length > 0);
  }

  getNode(id) { return this.nodes[id]; }

  nearestNode(x, z) {
    let best = null, bd = Infinity;
    for (const n of this.nodes) {
      if (!n.neighbors || n.neighbors.length === 0) continue;
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  /** Breadth-first path between intersection nodes (grid graph). */
  findPath(fromId, toId) {
    if (fromId === toId) return [fromId];
    const prev = new Map([[fromId, -1]]);
    const queue = [fromId];
    while (queue.length) {
      const cur = queue.shift();
      if (cur === toId) break;
      for (const nb of this.nodes[cur].neighbors) {
        if (!prev.has(nb)) { prev.set(nb, cur); queue.push(nb); }
      }
    }
    if (!prev.has(toId)) return [fromId];
    const path = [];
    let c = toId;
    while (c !== -1) { path.push(c); c = prev.get(c); }
    return path.reverse();
  }

  /** Right-hand lane point for travelling from node a to node b at fraction t. */
  lanePoint(a, b, lane, t, out = {}) {
    const dx = Math.sign(b.x - a.x), dz = Math.sign(b.z - a.z);
    const rx = -dz, rz = dx; // right-hand vector
    const off = LANE_OFFSETS[lane];
    out.x = a.x + (b.x - a.x) * t + rx * off;
    out.z = a.z + (b.z - a.z) * t + rz * off;
    out.dx = dx; out.dz = dz;
    return out;
  }

  // ---------------------------------------------------------------- traffic lights
  update(dt) {
    this.lightTimer = (this.lightTimer + dt) % this.lightCycle;
  }

  /** Returns 'green' | 'yellow' | 'red' for traffic moving along axis ('x' or 'z'). */
  getLightState(axis) {
    const half = this.lightCycle / 2;
    const t = this.lightTimer;
    const yellow = 2.5;
    const zPhase = t < half; // first half: traffic moving along Z (north/south) has green
    const local = zPhase ? t : t - half;
    const myTurn = axis === 'z' ? zPhase : !zPhase;
    if (!myTurn) return 'red';
    return local > half - yellow ? 'yellow' : 'green';
  }

  // ---------------------------------------------------------------- sidewalks
  // Sidewalk nodes sit on every combination of ROAD ± SIDEWALK_OFFSET.
  buildSidewalkGraph() {
    const coords = [];
    for (const r of ROADS) {
      coords.push(r - SIDEWALK_OFFSET, r + SIDEWALK_OFFSET);
    }
    coords.sort((a, b) => a - b);
    this.walkCoords = coords;

    // Island 2 (Vice Island) sidewalk graph — excludes Sandy Shores Desert & Airport compound
    const i2x = [];
    for (const r of ISLAND2_ROADS_X) i2x.push(r - SIDEWALK_OFFSET, r + SIDEWALK_OFFSET);
    i2x.sort((a, b) => a - b);
    const i2z = [];
    for (const r of ISLAND2_ROADS_Z) i2z.push(r - SIDEWALK_OFFSET, r + SIDEWALK_OFFSET);
    i2z.sort((a, b) => a - b);
    this.island2WalkX = i2x;
    this.island2WalkZ = i2z;

    this.validIsland2WalkNodes = [];
    for (let ix = 0; ix < i2x.length; ix++) {
      for (let iz = 0; iz < i2z.length; iz++) {
        if (!this.isValidIsland2WalkNode(ix, iz)) continue;
        if (this.island2WalkNeighbors(ix, iz).length > 0) {
          this.validIsland2WalkNodes.push([ix, iz]);
        }
      }
    }
  }

  /** True if an Island 2 sidewalk node sits on a real city sidewalk (outside Desert & Airport). */
  isValidIsland2WalkNode(ix, iz) {
    if (ix < 0 || iz < 0 || ix >= this.island2WalkX.length || iz >= this.island2WalkZ.length) return false;
    const x = this.island2WalkX[ix];
    const z = this.island2WalkZ[iz];
    if (this.isInsideDesert(x, z)) return false;
    if (this.isInsideAirport(x, z)) return false;
    return true;
  }

  island2WalkPoint(ix, iz) {
    return { x: this.island2WalkX[ix], z: this.island2WalkZ[iz], ix, iz };
  }

  /** Valid neighbouring sidewalk nodes on Vice Island (never cuts through Desert or Airport). */
  island2WalkNeighbors(ix, iz) {
    const out = [];
    const x = this.island2WalkX[ix];
    const z = this.island2WalkZ[iz];
    const candidates = [
      [ix - 1, iz],
      [ix + 1, iz],
      [ix, iz - 1],
      [ix, iz + 1]
    ];
    for (let k = 0; k < candidates.length; k++) {
      const [nx, nz] = candidates[k];
      if (!this.isValidIsland2WalkNode(nx, nz)) continue;
      const tx = this.island2WalkX[nx];
      const tz = this.island2WalkZ[nz];
      const mx = (x + tx) * 0.5;
      const mz = (z + tz) * 0.5;
      // Never step across open desert sand or airport tarmac
      if (this.isInsideDesert(mx, mz) || this.isInsideAirport(mx, mz)) continue;
      // If this step is a crosswalk (short span ~19m), ensure there is actually a paved road underneath
      const span = Math.abs(tx - x) + Math.abs(tz - z);
      if (span < SIDEWALK_OFFSET * 2 + 1 && !this.isOnRoad(mx, mz)) continue;
      out.push([nx, nz]);
    }
    return out;
  }

  isIsland2Crossing(ax, az, bx, bz) {
    const d = Math.abs(this.island2WalkX[ax] - this.island2WalkX[bx]) +
              Math.abs(this.island2WalkZ[az] - this.island2WalkZ[bz]);
    return d < SIDEWALK_OFFSET * 2 + 1;
  }

  nearestIsland2WalkNode(x, z) {
    let best = this.validIsland2WalkNodes[0] || [6, 6];
    let bd = Infinity;
    for (let i = 0; i < this.validIsland2WalkNodes.length; i++) {
      const [ix, iz] = this.validIsland2WalkNodes[i];
      const dx = this.island2WalkX[ix] - x;
      const dz = this.island2WalkZ[iz] - z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = [ix, iz]; }
    }
    return best;
  }

  randomIsland2WalkNode() {
    if (!this.validIsland2WalkNodes.length) return [6, 6];
    return this.validIsland2WalkNodes[Math.floor(Math.random() * this.validIsland2WalkNodes.length)];
  }

  /** Index of the closest sidewalk coordinate. */
  nearestWalkIndex(v) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.walkCoords.length; i++) {
      const d = Math.abs(this.walkCoords[i] - v);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  walkPoint(ix, iz) {
    return { x: this.walkCoords[ix], z: this.walkCoords[iz], ix, iz };
  }

  /** Neighbouring sidewalk nodes: along the sidewalk or across a crosswalk. */
  walkNeighbors(ix, iz) {
    const out = [];
    const n = this.walkCoords.length;
    if (ix > 0) out.push([ix - 1, iz]);
    if (ix < n - 1) out.push([ix + 1, iz]);
    if (iz > 0) out.push([ix, iz - 1]);
    if (iz < n - 1) out.push([ix, iz + 1]);
    return out;
  }

  /** True if the segment between two walk nodes crosses a road. */
  isCrossing(ax, az, bx, bz) {
    const ca = this.walkCoords;
    const d = Math.abs(ca[ax] - ca[bx]) + Math.abs(ca[az] - ca[bz]);
    return d < SIDEWALK_OFFSET * 2 + 1;
  }

  /**
   * Fast BFS pathfinding across the 18x18 sidewalk graph.
   * Returns an array of [ix, iz] step pairs toward the goal.
   */
  findSidewalkPath(startIx, startIz, goalIx, goalIz) {
    if (startIx === goalIx && startIz === goalIz) return [];
    const n = this.walkCoords.length;
    const startIndex = startIx * n + startIz;
    const goalIndex = goalIx * n + goalIz;

    const queue = [startIndex];
    const prev = new Int16Array(n * n).fill(-1);
    prev[startIndex] = startIndex;

    let head = 0;
    let found = false;

    while (head < queue.length) {
      const curr = queue[head++];
      if (curr === goalIndex) {
        found = true;
        break;
      }
      const cx = Math.floor(curr / n);
      const cz = curr % n;
      const nbs = this.walkNeighbors(cx, cz);
      for (let i = 0; i < nbs.length; i++) {
        const [nx, nz] = nbs[i];
        const nextIdx = nx * n + nz;
        if (prev[nextIdx] === -1) {
          prev[nextIdx] = curr;
          queue.push(nextIdx);
        }
      }
    }

    if (!found) return [];

    const path = [];
    let curr = goalIndex;
    while (curr !== startIndex) {
      const cx = Math.floor(curr / n);
      const cz = curr % n;
      path.push([cx, cz]);
      curr = prev[curr];
    }
    path.reverse();
    return path;
  }

  // ---------------------------------------------------------------- POI Registry
  /**
   * Catalog sidewalk nodes by district/purpose for goal-driven NPC behaviors.
   */
  buildPOIRegistry() {
    this.pois = {
      offices: [],     // Downtown commercial / skyscrapers
      shops: [],       // Midtown storefronts & Ammunation
      parks: [],       // Park plazas & leisure walkways
      homes: [],       // Residential neighborhoods
      turf: [],        // Gang turf corners / alleyways
      police: [],      // Police precinct surroundings
      nightlife: [],   // Midtown neon & boulevard curbs for nightwalkers
      beach: [],       // Vespucci Beach shoreline & sand strolling
      transitStops: [] // Metro Mule & Dashound public bus stops
    };

    const offsets = [
      [-6, -6], [6, -6], [-6, 6], [6, 6],
      [-12, 0], [12, 0], [0, -12], [0, 12]
    ];

    const n = this.walkCoords.length;
    for (let ix = 0; ix < n; ix++) {
      for (let iz = 0; iz < n; iz++) {
        const x = this.walkCoords[ix];
        const z = this.walkCoords[iz];
        const node = { ix, iz, x, z };

        // Test adjacent blocks to classify this sidewalk node
        const nearbyTypes = new Set();
        for (let k = 0; k < offsets.length; k++) {
          const b = this.blockAt(x + offsets[k][0], z + offsets[k][1]);
          if (b) nearbyTypes.add(b.type);
        }

        if (nearbyTypes.has(DISTRICT.DOWNTOWN)) {
          this.pois.offices.push(node);
        }
        if (nearbyTypes.has(DISTRICT.MIDTOWN) || nearbyTypes.has(DISTRICT.AMMU)) {
          this.pois.shops.push(node);
        }
        if (nearbyTypes.has(DISTRICT.MIDTOWN)) {
          this.pois.nightlife.push(node);
        }
        if (nearbyTypes.has(DISTRICT.PARK) || nearbyTypes.has(DISTRICT.GRAND_PARK)) {
          this.pois.parks.push(node);
        }
        if (nearbyTypes.has(DISTRICT.RESIDENTIAL)) {
          this.pois.homes.push(node);
        }
        if (nearbyTypes.has(DISTRICT.POLICE)) {
          this.pois.police.push(node);
        }

        // Gang turf: south/east residential perimeter or near outer edges
        const isOuterRing = ix <= 2 || ix >= n - 3 || iz <= 2 || iz >= n - 3;
        if (nearbyTypes.has(DISTRICT.RESIDENTIAL) && isOuterRing) {
          this.pois.turf.push(node);
        }
      }
    }

    // Vespucci Beach shoreline points (x ≈ 416..428, z ∈ [-360..360])
    for (let bz = -360; bz <= 360; bz += 24) {
      this.pois.beach.push({
        ix: n - 1,
        iz: Math.max(0, Math.min(n - 1, Math.round(((bz + 360) / 720) * (n - 1)))),
        x: 418 + Math.sin(bz * 0.05) * 5,
        z: bz
      });
    }

    // Transit bus stops on Island 1 mapped to nearest sidewalk node for NPC commuters
    for (const stop of BUS_STOPS) {
      if (stop.island !== 1) continue;
      this.pois.transitStops.push({
        ix: this.nearestWalkIndex(stop.shelterX),
        iz: this.nearestWalkIndex(stop.shelterZ),
        x: stop.shelterX,
        z: stop.shelterZ,
        stopId: stop.id
      });
    }
  }

  getRandomPOI(category) {
    const list = this.pois && this.pois[category];
    if (!list || list.length === 0) {
      // Fallback to random sidewalk node
      const ix = Math.floor(Math.random() * this.walkCoords.length);
      const iz = Math.floor(Math.random() * this.walkCoords.length);
      return { ix, iz, x: this.walkCoords[ix], z: this.walkCoords[iz] };
    }
    return list[Math.floor(Math.random() * list.length)];
  }

  getNearestPOI(category, x, z) {
    const list = this.pois && this.pois[category];
    if (!list || list.length === 0) return null;
    let best = null, bestDist = Infinity;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }
}
