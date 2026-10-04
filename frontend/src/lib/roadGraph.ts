/**
 * RoadGraph — Traversable road network for OptiQ EV agent visualization.
 *
 * The graph is designed to be compatible with pathfinding algorithms
 * (Dijkstra, A*, etc.) and mirrors the visual layout of the map.
 *
 * Coordinate system: pixel coordinates on a 1400 × 700 canvas.
 *  - Town Square A: left side  (~60–400px x, 100–600px y)
 *  - Town Square B: right side (~1000–1340px x, 100–600px y)
 *  - Connecting road: center horizontal band (~400–1000px x, 290–410px y)
 *  - Tollbooth / lane cut: at x ≈ 700 (horizontal midpoint)
 */

export interface RoadNode {
  id: string;
  x: number;
  y: number;
  type:
    | "town_square"
    | "road_intersection"
    | "tollbooth"
    | "charging_station"
    | "road_waypoint"
    | "spawn";
  label?: string;
  townId?: "A" | "B";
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
  roadType: "highway" | "local" | "charging_lane" | "internal";
  lane?: "left" | "right";
}

export const CANVAS_WIDTH  = 1400;
export const CANVAS_HEIGHT = 700;
export const PIXELS_PER_METER = 0.5;

export const TOWN_A_BOUNDS = { x: 60,   y: 100, w: 340, h: 500 };
export const TOWN_B_BOUNDS = { x: 1000, y: 100, w: 340, h: 500 };

export const ROAD_CORRIDOR = {
  x: 400,
  y: 290,
  w: 600,
  h: 120,
  laneWidth: 60,
};

export const TOLLBOOTH_X = 700;

// Layout mirrors SimMap: INT_A_X=300, INT_B_X=1100, DIV_X=700, HWY_Y=350
export const ROAD_NODES: RoadNode[] = [
  // Intersection A (left 4-way)
  { id: "town_a_center",           x: 300,  y: 350, type: "road_intersection", label: "Intersection A",         townId: "A", capacity: 50 },
  { id: "town_a_road_entry",       x: 560,  y: 322, type: "road_waypoint",     label: "A → Divider (top)",     townId: "A" },
  { id: "town_a_road_entry_right", x: 560,  y: 378, type: "road_waypoint",     label: "Divider → A (bot)",     townId: "A" },
  { id: "town_a_spawn",            x: 100,  y: 350, type: "spawn",             label: "Spawn A (West)",         townId: "A", isSpawnPoint: true },
  // Chargers north of Intersection A (y = 350 - 60 - 60 = 230)
  { id: "town_a_charger_1",        x: 240,  y: 230, type: "charging_station",  label: "Charger A-1",            townId: "A", isChargingBay: true, capacity: 4 },
  { id: "town_a_charger_2",        x: 300,  y: 230, type: "charging_station",  label: "Charger A-2",            townId: "A", isChargingBay: true, capacity: 4 },
  { id: "town_a_charger_3",        x: 360,  y: 230, type: "charging_station",  label: "Charger A-3",            townId: "A", isChargingBay: true, capacity: 4 },
  // Vertical divider intersection (centre)
  { id: "tollbooth_left",          x: 700,  y: 322, type: "road_intersection", label: "Cross Road (top)" },
  { id: "tollbooth_right",         x: 700,  y: 378, type: "road_intersection", label: "Cross Road (bot)" },
  // Waypoints between intersections
  { id: "road_wp_left_1",          x: 560,  y: 322, type: "road_waypoint",     label: "WP Left 1" },
  { id: "road_wp_left_2",          x: 840,  y: 322, type: "road_waypoint",     label: "WP Left 2" },
  { id: "road_wp_right_1",         x: 560,  y: 378, type: "road_waypoint",     label: "WP Right 1" },
  { id: "road_wp_right_2",         x: 840,  y: 378, type: "road_waypoint",     label: "WP Right 2" },
  // Intersection B (right 4-way)
  { id: "town_b_road_entry",       x: 840,  y: 378, type: "road_waypoint",     label: "Divider → B (bot)",     townId: "B" },
  { id: "town_b_road_exit",        x: 840,  y: 322, type: "road_waypoint",     label: "B → Divider (top)",     townId: "B" },
  { id: "town_b_center",           x: 1100, y: 350, type: "road_intersection", label: "Intersection B",         townId: "B", capacity: 50 },
  { id: "town_b_spawn",            x: 1300, y: 350, type: "spawn",             label: "Spawn B (East)",         townId: "B", isSpawnPoint: true },
  // Chargers north of Intersection B
  { id: "town_b_charger_1",        x: 1040, y: 230, type: "charging_station",  label: "Charger B-1",            townId: "B", isChargingBay: true, capacity: 4 },
  { id: "town_b_charger_2",        x: 1100, y: 230, type: "charging_station",  label: "Charger B-2",            townId: "B", isChargingBay: true, capacity: 4 },
  { id: "town_b_charger_3",        x: 1160, y: 230, type: "charging_station",  label: "Charger B-3",            townId: "B", isChargingBay: true, capacity: 4 },
];

function nodeById(id: string): RoadNode {
  const n = ROAD_NODES.find((n) => n.id === id);
  if (!n) throw new Error(`Node not found: ${id}`);
  return n;
}

function makeEdge(
  from: string,
  to: string,
  opts: Partial<RoadEdge> = {}
): RoadEdge {
  const a = nodeById(from);
  const b = nodeById(to);
  const px = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2);
  const distanceM = px / PIXELS_PER_METER;
  const speedLimitKph = opts.speedLimitKph ?? 50;
  const travelTimeSec = (distanceM / 1000 / speedLimitKph) * 3600;
  return {
    id: `${from}→${to}`,
    from,
    to,
    distanceM,
    speedLimitKph,
    travelTimeSec,
    directed: opts.directed ?? false,
    roadType: opts.roadType ?? "local",
    lane: opts.lane,
    ...opts,
  };
}

export const ROAD_EDGES: RoadEdge[] = [
  makeEdge("town_a_spawn",            "town_a_center",           { roadType: "internal", speedLimitKph: 30 }),
  makeEdge("town_a_center",           "town_a_charger_1",        { roadType: "internal", speedLimitKph: 10 }),
  makeEdge("town_a_center",           "town_a_charger_2",        { roadType: "internal", speedLimitKph: 10 }),
  makeEdge("town_a_center",           "town_a_charger_3",        { roadType: "internal", speedLimitKph: 10 }),
  makeEdge("town_a_center",           "town_a_road_entry",       { roadType: "local",    speedLimitKph: 30, directed: true, lane: "left" }),
  makeEdge("town_a_road_entry_right", "town_a_center",           { roadType: "local",    speedLimitKph: 30, directed: true, lane: "right" }),
  makeEdge("town_a_road_entry",       "road_wp_left_1",          { roadType: "highway",  speedLimitKph: 60, directed: true, lane: "left" }),
  makeEdge("road_wp_left_1",          "tollbooth_left",          { roadType: "highway",  speedLimitKph: 30, directed: true, lane: "left" }),
  makeEdge("tollbooth_left",          "road_wp_left_2",          { roadType: "highway",  speedLimitKph: 30, directed: true, lane: "left" }),
  makeEdge("road_wp_left_2",          "town_b_road_exit",        { roadType: "highway",  speedLimitKph: 60, directed: true, lane: "left" }),
  makeEdge("town_b_road_entry",       "road_wp_right_2",         { roadType: "highway",  speedLimitKph: 60, directed: true, lane: "right" }),
  makeEdge("road_wp_right_2",         "tollbooth_right",         { roadType: "highway",  speedLimitKph: 30, directed: true, lane: "right" }),
  makeEdge("tollbooth_right",         "road_wp_right_1",         { roadType: "highway",  speedLimitKph: 30, directed: true, lane: "right" }),
  makeEdge("road_wp_right_1",         "town_a_road_entry_right", { roadType: "highway",  speedLimitKph: 60, directed: true, lane: "right" }),
  makeEdge("town_b_road_exit",        "town_b_center",           { roadType: "local",    speedLimitKph: 30, directed: true }),
  makeEdge("town_b_center",           "town_b_road_entry",       { roadType: "local",    speedLimitKph: 30, directed: true }),
  makeEdge("town_b_center",           "town_b_spawn",            { roadType: "internal", speedLimitKph: 30 }),
  makeEdge("town_b_center",           "town_b_charger_1",        { roadType: "internal", speedLimitKph: 10 }),
  makeEdge("town_b_center",           "town_b_charger_2",        { roadType: "internal", speedLimitKph: 10 }),
  makeEdge("town_b_center",           "town_b_charger_3",        { roadType: "internal", speedLimitKph: 10 }),
];

export type AdjacencyMap = Map<string, Array<{ nodeId: string; edge: RoadEdge }>>;

export function buildAdjacencyMap(): AdjacencyMap {
  const map: AdjacencyMap = new Map();
  ROAD_NODES.forEach((n) => map.set(n.id, []));
  ROAD_EDGES.forEach((e) => {
    map.get(e.from)!.push({ nodeId: e.to, edge: e });
    if (!e.directed) {
      map.get(e.to)!.push({ nodeId: e.from, edge: e });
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
      if (!visited.has(id) && d < best) { best = d; u = id; }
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
  while (cur) { path.unshift(cur); cur = prev.get(cur) ?? null; }
  return path[0] === fromId ? path : [];
}

export const ROUTE_A_TO_B = [
  "town_a_spawn", "town_a_center", "town_a_road_entry",
  "road_wp_left_1", "tollbooth_left", "road_wp_left_2",
  "town_b_road_exit", "town_b_center", "town_b_spawn",
];

export const ROUTE_B_TO_A = [
  "town_b_spawn", "town_b_center", "town_b_road_entry",
  "road_wp_right_2", "tollbooth_right", "road_wp_right_1",
  "town_a_road_entry_right", "town_a_center", "town_a_spawn",
];

export const nodeMap = new Map<string, RoadNode>(
  ROAD_NODES.map((n) => [n.id, n])
);
