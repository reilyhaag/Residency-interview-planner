export type LatLng = { lat: number; lng: number };

export type MapPoint = LatLng & {
  id: string;
  label: string;
  sub?: string;
  href?: string;
  kind: "home" | "interview" | "local" | "program" | "hotel" | "airport";
  /** The place this map is about (the interview site): drawn biggest, on top, with its name always showing. */
  focus?: boolean;
  /** A picked hotel or flight end: stands out from the other options. */
  picked?: boolean;
};

export type MapRoute = { from: LatLng; to: LatLng; mode: "fly" | "drive"; highlight?: boolean; warn?: boolean };

export type MapProps = { points: MapPoint[]; routes?: MapRoute[]; height?: number };

// Colors match the theme's chart tokens (globals.css); maps can't read CSS variables.
export const COLORS = { route: "#2885EF", routeMuted: "#8C95A2", warn: "#1C2433", home: "#1C2433", local: "#6B7A90", program: "#8C95A2" };

/** How each point is drawn, shared by the Google and OpenStreetMap maps. Interviews are solid blue and big;
 * hotels and other options are small grey dots so the interview site reads first. */
export function markerStyle(p: MapPoint): { radius: number; fill: string; stroke: string; weight: number; z: number } {
  if (p.focus) return { radius: 12, fill: COLORS.route, stroke: "#FFFFFF", weight: 3, z: 100 };
  if (p.picked) return { radius: 8, fill: COLORS.home, stroke: "#FFFFFF", weight: 2, z: 50 };
  switch (p.kind) {
    case "home":
      return { radius: 8, fill: COLORS.home, stroke: "#FFFFFF", weight: 2, z: 40 };
    case "interview":
      return { radius: 8, fill: COLORS.route, stroke: "#FFFFFF", weight: 2, z: 30 };
    case "airport":
      return { radius: 7, fill: "#FFFFFF", stroke: COLORS.home, weight: 2.5, z: 20 };
    case "local":
      return { radius: 6, fill: COLORS.local, stroke: "#FFFFFF", weight: 2, z: 10 };
    default: // program, hotel
      return { radius: 5, fill: COLORS.program, stroke: "#FFFFFF", weight: 1.5, z: 1 };
  }
}

/** Least important first, so the focus point is drawn on top. */
export const byZ = (a: MapPoint, b: MapPoint) => markerStyle(a).z - markerStyle(b).z;

export function bounds(points: LatLng[]) {
  if (!points.length) return { south: 25, west: -124, north: 49, east: -67 };
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  return { south: Math.min(...lats), west: Math.min(...lngs), north: Math.max(...lats), east: Math.max(...lngs) };
}
