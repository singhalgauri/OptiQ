/**
 * RoadGraph — Traversable road network for OptiQ EV agent visualization.
 *
 * Canvas: 1400 × 700 px
 * HWY_Y = 350 (highway centre-line)
 * LANE_TOP = 322 (Eastbound: West → East)
 * LANE_BOT = 378 (Westbound: East → West)
 *
 * Vertical Cross-Road at DIV_X = 700:
 * LANE_DIV_SB = 685 (Southbound: North → South)
 * LANE_DIV_NB = 715 (Northbound: South → North)
 *
 * Completely straight corridors:
 * - Eastbound lane is straight at y = 322 all the way from x=0 to x=1400.
 * - Westbound lane is straight at y = 378 all the way from x=1400 to x=0.
 * - Southbound cross-road is straight at x = 685 all the way from y=0 to y=700.
 * - Northbound cross-road is straight at x = 715 all the way from y=700 to y=0.
 *
 * EV Charging Grids:
 * - Station A: North of Intersection A (y = 120, x = 250, 300, 350)
 * - Station B: South of Intersection B (flipped to South side: y = 580, x = 1050, 1100, 1150)
 */

export interface RoadNode {
  id: string;
  x: number;
  y: number;
  type:
    | "road_intersection"
    | "charging_station"
    | "road_waypoint"
    | "spawn";
  label?: string;
  townId?: "A" | "B" | "DIV";
  isSpawnPoint?: boolean;
  isChargingBay?: boolean;
  capacity?: number;
}

export interface RoadEdge {
  id: string;
  from: string;
  to: string;
  distanceM: number;
  speedLimitKph: number;
  travelTimeSec: number;
  directed: boolean;
  roadType: "highway" | "local" | "internal";
  lane?: "eastbound" | "westbound" | "southbound" | "northbound";
}

// ── Layout constants ───────────────────────────────────────────────────────────
export const CANVAS_WIDTH     = 1400;
export const CANVAS_HEIGHT    = 700;
export const PIXELS_PER_METER = 0.5;

export const INT_A_X = 300;
export const INT_B_X = 1100;
export const HWY_Y   = 350;

export const LANE_TOP = 322; // Eastbound (A → B)
export const LANE_BOT = 378; // Westbound (B → A)

export const DIV_X       = 700;
export const LANE_DIV_SB = 685; // Southbound (N → S)
export const LANE_DIV_NB = 715; // Northbound (S → N)

// ── Nodes ─────────────────────────────────────────────────────────────────────
export const ROAD_NODES: RoadNode[] = [
  // ── Eastbound Main Route (straight y = 322) ───────────────────────────────
  { id: "spawn_west",     x: 20,   y: LANE_TOP, type: "spawn",             label: "West Entry",        isSpawnPoint: true },
  { id: "int_a_in_top",   x: 240,  y: LANE_TOP, type: "road_waypoint",     label: "Int A (W Approach)" },
  { id: "int_a_top",      x: 300,  y: LANE_TOP, type: "road_intersection", label: "Int A (Top Lane)", townId: "A" },
  { id: "int_a_out_top",  x: 360,  y: LANE_TOP, type: "road_waypoint",     label: "Int A (E Exit)" },
  { id: "wp_mid_top_1",   x: 540,  y: LANE_TOP, type: "road_waypoint",     label: "WP Mid 1" },
  { id: "cross_top_sb",   x: LANE_DIV_SB, y: LANE_TOP, type: "road_waypoint", label: "Cross Top-SB" },
  { id: "cross_top_nb",   x: LANE_DIV_NB, y: LANE_TOP, type: "road_waypoint", label: "Cross Top-NB" },
  { id: "wp_mid_top_2",   x: 860,  y: LANE_TOP, type: "road_waypoint",     label: "WP Mid 2" },
  { id: "int_b_in_top",   x: 1040, y: LANE_TOP, type: "road_waypoint",     label: "Int B (W Approach)" },
  { id: "int_b_top",      x: 1100, y: LANE_TOP, type: "road_intersection", label: "Int B (Top Lane)", townId: "B" },
  { id: "int_b_out_top",  x: 1160, y: LANE_TOP, type: "road_waypoint",     label: "Int B (E Exit)" },
  { id: "exit_east",      x: 1380, y: LANE_TOP, type: "spawn",             label: "East Exit",         isSpawnPoint: true },

  // ── Westbound Main Route (straight y = 378) ───────────────────────────────
  { id: "spawn_east",     x: 1380, y: LANE_BOT, type: "spawn",             label: "East Entry",        isSpawnPoint: true },
  { id: "int_b_in_bot",   x: 1160, y: LANE_BOT, type: "road_waypoint",     label: "Int B (E Approach)" },
  { id: "int_b_bot",      x: 1100, y: LANE_BOT, type: "road_intersection", label: "Int B (Bot Lane)", townId: "B" },
  { id: "int_b_out_bot",  x: 1040, y: LANE_BOT, type: "road_waypoint",     label: "Int B (W Exit)" },
  { id: "wp_mid_bot_2",   x: 860,  y: LANE_BOT, type: "road_waypoint",     label: "WP Mid 4" },
  { id: "cross_bot_nb",   x: LANE_DIV_NB, y: LANE_BOT, type: "road_waypoint", label: "Cross Bot-NB" },
  { id: "cross_bot_sb",   x: LANE_DIV_SB, y: LANE_BOT, type: "road_waypoint", label: "Cross Bot-SB" },
  { id: "wp_mid_bot_1",   x: 540,  y: LANE_BOT, type: "road_waypoint",     label: "WP Mid 3" },
  { id: "int_a_in_bot",   x: 360,  y: LANE_BOT, type: "road_waypoint",     label: "Int A (E Approach)" },
  { id: "int_a_bot",      x: 300,  y: LANE_BOT, type: "road_intersection", label: "Int A (Bot Lane)", townId: "A" },
  { id: "int_a_out_bot",  x: 240,  y: LANE_BOT, type: "road_waypoint",     label: "Int A (W Exit)" },
  { id: "exit_west",      x: 20,   y: LANE_BOT, type: "spawn",             label: "West Exit",         isSpawnPoint: true },

  // ── Southbound Cross-Road Route (straight x = 685) ────────────────────────
  { id: "spawn_north_sb", x: LANE_DIV_SB, y: 20,  type: "spawn",         label: "North Entry (SB)", isSpawnPoint: true },
  { id: "div_sb_mid_1",   x: LANE_DIV_SB, y: 180, type: "road_waypoint", label: "Cross SB Mid 1" },
  { id: "div_sb_mid_2",   x: LANE_DIV_SB, y: 520, type: "road_waypoint", label: "Cross SB Mid 2" },
  { id: "exit_south_sb",  x: LANE_DIV_SB, y: 680, type: "spawn",         label: "South Exit (SB)",  isSpawnPoint: true },

  // ── Northbound Cross-Road Route (straight x = 715) ────────────────────────
  { id: "spawn_south_nb", x: LANE_DIV_NB, y: 680, type: "spawn",         label: "South Entry (NB)", isSpawnPoint: true },
  { id: "div_nb_mid_2",   x: LANE_DIV_NB, y: 520, type: "road_waypoint", label: "Cross NB Mid 2" },
  { id: "div_nb_mid_1",   x: LANE_DIV_NB, y: 180, type: "road_waypoint", label: "Cross NB Mid 1" },
  { id: "exit_north_nb",  x: LANE_DIV_NB, y: 20,  type: "spawn",         label: "North Exit (NB)",  isSpawnPoint: true },

  // ── Charging Grid A (North of Intersection A, y = 120) ────────────────────
  { id: "charger_a1",     x: 250,  y: 120, type: "charging_station", label: "Bay A-1", townId: "A", isChargingBay: true, capacity: 4 },
  { id: "charger_a2",     x: 300,  y: 120, type: "charging_station", label: "Bay A-2", townId: "A", isChargingBay: true, capacity: 4 },
  { id: "charger_a3",     x: 350,  y: 120, type: "charging_station", label: "Bay A-3", townId: "A", isChargingBay: true, capacity: 4 },

  // ── Charging Grid B (South of Intersection B, y = 580) ────────────────────
  { id: "charger_b1",     x: 1050, y: 580, type: "charging_station", label: "Bay B-1", townId: "B", isChargingBay: true, capacity: 4 },
  { id: "charger_b2",     x: 1100, y: 580, type: "charging_station", label: "Bay B-2", townId: "B", isChargingBay: true, capacity: 4 },
  { id: "charger_b3",     x: 1150, y: 580, type: "charging_station", label: "Bay B-3", townId: "B", isChargingBay: true, capacity: 4 },
];

export const nodeMap = new Map<string, RoadNode>(
  ROAD_NODES.map((n) => [n.id, n])
);

// ── Edge factory ──────────────────────────────────────────────────────────────
function nodeById(id: string): RoadNode {
  const n = nodeMap.get(id);
  if (!n) throw new Error(`Node not found: ${id}`);
  return n;
}

function makeEdge(from: string, to: string, opts: Partial<RoadEdge> = {}): RoadEdge {
  const a = nodeById(from);
  const b = nodeById(to);
  const px = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2);
  const distanceM = px / PIXELS_PER_METER;
  const speedLimitKph = opts.speedLimitKph ?? 60;
  const travelTimeSec = (distanceM / 1000 / speedLimitKph) * 3600;
  return {
    id: `${from}→${to}`,
    from,
    to,
    distanceM,
    speedLimitKph,
    travelTimeSec,
    directed: opts.directed ?? true,
    roadType: opts.roadType ?? "highway",
    lane: opts.lane,
    ...opts,
  };
}

// ── Edges ─────────────────────────────────────────────────────────────────────
export const ROAD_EDGES: RoadEdge[] = [
  // ── Eastbound Main Corridor (perfect straight line y = 322) ────────────────
  makeEdge("spawn_west",     "int_a_in_top",  { speedLimitKph: 70, lane: "eastbound" }),
  makeEdge("int_a_in_top",   "int_a_top",     { speedLimitKph: 50, lane: "eastbound" }),
  makeEdge("int_a_top",      "int_a_out_top", { speedLimitKph: 50, lane: "eastbound" }),
  makeEdge("int_a_out_top",  "wp_mid_top_1",  { speedLimitKph: 80, lane: "eastbound" }),
  makeEdge("wp_mid_top_1",   "cross_top_sb",  { speedLimitKph: 80, lane: "eastbound" }),
  makeEdge("cross_top_sb",   "cross_top_nb",  { speedLimitKph: 60, lane: "eastbound" }),
  makeEdge("cross_top_nb",   "wp_mid_top_2",  { speedLimitKph: 80, lane: "eastbound" }),
  makeEdge("wp_mid_top_2",   "int_b_in_top",  { speedLimitKph: 80, lane: "eastbound" }),
  makeEdge("int_b_in_top",   "int_b_top",     { speedLimitKph: 50, lane: "eastbound" }),
  makeEdge("int_b_top",      "int_b_out_top", { speedLimitKph: 50, lane: "eastbound" }),
  makeEdge("int_b_out_top",  "exit_east",     { speedLimitKph: 70, lane: "eastbound" }),

  // ── Westbound Main Corridor (perfect straight line y = 378) ────────────────
  makeEdge("spawn_east",     "int_b_in_bot",  { speedLimitKph: 70, lane: "westbound" }),
  makeEdge("int_b_in_bot",   "int_b_bot",     { speedLimitKph: 50, lane: "westbound" }),
  makeEdge("int_b_bot",      "int_b_out_bot", { speedLimitKph: 50, lane: "westbound" }),
  makeEdge("int_b_out_bot",  "wp_mid_bot_2",  { speedLimitKph: 80, lane: "westbound" }),
  makeEdge("wp_mid_bot_2",   "cross_bot_nb",  { speedLimitKph: 80, lane: "westbound" }),
  makeEdge("cross_bot_nb",   "cross_bot_sb",  { speedLimitKph: 60, lane: "westbound" }),
  makeEdge("cross_bot_sb",   "wp_mid_bot_1",  { speedLimitKph: 80, lane: "westbound" }),
  makeEdge("wp_mid_bot_1",   "int_a_in_bot",  { speedLimitKph: 80, lane: "westbound" }),
  makeEdge("int_a_in_bot",   "int_a_bot",     { speedLimitKph: 50, lane: "westbound" }),
  makeEdge("int_a_bot",      "int_a_out_bot", { speedLimitKph: 50, lane: "westbound" }),
  makeEdge("int_a_out_bot",  "exit_west",     { speedLimitKph: 70, lane: "westbound" }),

  // ── Southbound Cross-Road Corridor (perfect straight line x = 685) ─────────
  makeEdge("spawn_north_sb", "div_sb_mid_1",  { speedLimitKph: 60, lane: "southbound" }),
  makeEdge("div_sb_mid_1",   "cross_top_sb",  { speedLimitKph: 60, lane: "southbound" }),
  makeEdge("cross_top_sb",   "cross_bot_sb",  { speedLimitKph: 45, lane: "southbound" }),
  makeEdge("cross_bot_sb",   "div_sb_mid_2",  { speedLimitKph: 60, lane: "southbound" }),
  makeEdge("div_sb_mid_2",   "exit_south_sb", { speedLimitKph: 60, lane: "southbound" }),

  // ── Northbound Cross-Road Corridor (perfect straight line x = 715) ─────────
  makeEdge("spawn_south_nb", "div_nb_mid_2",  { speedLimitKph: 60, lane: "northbound" }),
  makeEdge("div_nb_mid_2",   "cross_bot_nb",  { speedLimitKph: 60, lane: "northbound" }),
  makeEdge("cross_bot_nb",   "cross_top_nb",  { speedLimitKph: 45, lane: "northbound" }),
  makeEdge("cross_top_nb",   "div_nb_mid_1",  { speedLimitKph: 60, lane: "northbound" }),
  makeEdge("div_nb_mid_1",   "exit_north_nb", { speedLimitKph: 60, lane: "northbound" }),

  // ── Access Edges to Charging Station A (North of Intersection A) ───────────
  makeEdge("int_a_top",  "charger_a1", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("int_a_top",  "charger_a2", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("int_a_top",  "charger_a3", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("int_a_bot",  "charger_a1", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("int_a_bot",  "charger_a2", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("int_a_bot",  "charger_a3", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_a1", "int_a_out_top", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_a2", "int_a_out_top", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_a3", "int_a_out_top", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_a1", "int_a_out_bot", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_a2", "int_a_out_bot", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_a3", "int_a_out_bot", { roadType: "internal", speedLimitKph: 25 }),

  // ── Access Edges to Charging Station B (South of Intersection B) ───────────
  makeEdge("int_b_bot",  "charger_b1", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("int_b_bot",  "charger_b2", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("int_b_bot",  "charger_b3", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("int_b_top",  "charger_b1", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("int_b_top",  "charger_b2", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("int_b_top",  "charger_b3", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_b1", "int_b_out_bot", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_b2", "int_b_out_bot", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_b3", "int_b_out_bot", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_b1", "int_b_out_top", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_b2", "int_b_out_top", { roadType: "internal", speedLimitKph: 25 }),
  makeEdge("charger_b3", "int_b_out_top", { roadType: "internal", speedLimitKph: 25 }),
];

// ── Pathfinding ───────────────────────────────────────────────────────────────
export type AdjacencyMap = Map<string, Array<{ nodeId: string; edge: RoadEdge }>>;

export function buildAdjacencyMap(): AdjacencyMap {
  const map: AdjacencyMap = new Map();
  ROAD_NODES.forEach((n) => map.set(n.id, []));
  ROAD_EDGES.forEach((e) => {
    map.get(e.from)?.push({ nodeId: e.to, edge: e });
    if (!e.directed) {
      map.get(e.to)?.push({ nodeId: e.from, edge: e });
    }
  });
  return map;
}

export function shortestPath(
  fromId: string,
  toId: string,
  adj: AdjacencyMap,
  costFn: (e: RoadEdge) => number = (e) => e.travelTimeSec
): string[] {
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const visited = new Set<string>();

  ROAD_NODES.forEach((n) => dist.set(n.id, Infinity));
  dist.set(fromId, 0);
  prev.set(fromId, null);

  while (true) {
    let u: string | null = null;
    let best = Infinity;
    for (const [id, d] of dist) {
      if (!visited.has(id) && d < best) {
        best = d;
        u = id;
      }
    }
    if (!u || u === toId) break;
    visited.add(u);

    for (const { nodeId: v, edge } of adj.get(u) ?? []) {
      const alt = dist.get(u)! + costFn(edge);
      if (alt < (dist.get(v) ?? Infinity)) {
        dist.set(v, alt);
        prev.set(v, u);
      }
    }
  }

  const path: string[] = [];
  let cur: string | null = toId;
  while (cur) {
    path.unshift(cur);
    cur = prev.get(cur) ?? null;
  }
  return path[0] === fromId ? path : [];
}

// ── Predefined Routes ─────────────────────────────────────────────────────────

/** Straight West → East along top lane (y = 322) */
export const ROUTE_A_TO_B = [
  "spawn_west",
  "int_a_in_top",
  "int_a_top",
  "int_a_out_top",
  "wp_mid_top_1",
  "cross_top_sb",
  "cross_top_nb",
  "wp_mid_top_2",
  "int_b_in_top",
  "int_b_top",
  "int_b_out_top",
  "exit_east",
];

/** Straight East → West along bottom lane (y = 378) */
export const ROUTE_B_TO_A = [
  "spawn_east",
  "int_b_in_bot",
  "int_b_bot",
  "int_b_out_bot",
  "wp_mid_bot_2",
  "cross_bot_nb",
  "cross_bot_sb",
  "wp_mid_bot_1",
  "int_a_in_bot",
  "int_a_bot",
  "int_a_out_bot",
  "exit_west",
];

/** Straight North → South along middle cross-road (x = 685) */
export const ROUTE_N_TO_S = [
  "spawn_north_sb",
  "div_sb_mid_1",
  "cross_top_sb",
  "cross_bot_sb",
  "div_sb_mid_2",
  "exit_south_sb",
];

/** Straight South → North along middle cross-road (x = 715) */
export const ROUTE_S_TO_N = [
  "spawn_south_nb",
  "div_nb_mid_2",
  "cross_bot_nb",
  "cross_top_nb",
  "div_nb_mid_1",
  "exit_north_nb",
];

/** Route with charging stop at Station A */
export const ROUTE_A_TO_B_CHARGE = [
  "spawn_west",
  "int_a_in_top",
  "int_a_top",
  "charger_a2",
  "int_a_out_top",
  "wp_mid_top_1",
  "cross_top_sb",
  "cross_top_nb",
  "wp_mid_top_2",
  "int_b_in_top",
  "int_b_top",
  "int_b_out_top",
  "exit_east",
];

/** Route with charging stop at Station B */
export const ROUTE_B_TO_A_CHARGE = [
  "spawn_east",
  "int_b_in_bot",
  "int_b_bot",
  "charger_b2",
  "int_b_out_bot",
  "wp_mid_bot_2",
  "cross_bot_nb",
  "cross_bot_sb",
  "wp_mid_bot_1",
  "int_a_in_bot",
  "int_a_bot",
  "int_a_out_bot",
  "exit_west",
];
