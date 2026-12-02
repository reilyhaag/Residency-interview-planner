export type LatLng = { lat: number; lng: number };

export type MapPoint = LatLng & {
  id: string;
  label: string;
  sub?: string;
  href?: string;
  kind: "home" | "interview" | "local" | "program";
};

export type MapRoute = { from: LatLng; to: LatLng; mode: "fly" | "drive"; highlight?: boolean; warn?: boolean };

export type MapProps = { points: MapPoint[]; routes?: MapRoute[]; height?: number };

// Colors match the theme's chart tokens (globals.css); maps can't read CSS variables.
export const COLORS = { route: "#2885EF", routeMuted: "#8C95A2", warn: "#EA580C", home: "#1C2433", local: "#10B981", program: "#64748B" };

export function bounds(points: LatLng[]) {
  if (!points.length) return { south: 25, west: -124, north: 49, east: -67 };
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  return { south: Math.min(...lats), west: Math.min(...lngs), north: Math.max(...lats), east: Math.max(...lngs) };
}
