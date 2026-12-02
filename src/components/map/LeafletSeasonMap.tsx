"use client";

import "leaflet/dist/leaflet.css";
import Link from "next/link";
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, Tooltip, useMap } from "react-leaflet";
import { useEffect } from "react";
import { bounds, byZ, COLORS, markerStyle, type LatLng, type MapProps } from "./types";

/** A gentle arc between two points, so flight routes read as flights. */
function arc(a: LatLng, b: LatLng, n = 24): [number, number][] {
  const mid = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
  const d = Math.hypot(b.lat - a.lat, b.lng - a.lng);
  const ctrl = { lat: mid.lat + d * 0.15, lng: mid.lng };
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const lat = (1 - t) ** 2 * a.lat + 2 * (1 - t) * t * ctrl.lat + t ** 2 * b.lat;
    const lng = (1 - t) ** 2 * a.lng + 2 * (1 - t) * t * ctrl.lng + t ** 2 * b.lng;
    return [lat, lng];
  });
}

/** Fits the view to the points once per change of points, not on every re-render (which undid panning). */
function Fit({ points }: { points: LatLng[] }) {
  const map = useMap();
  const key = points.map((p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`).join("|");
  useEffect(() => {
    const pts = key ? key.split("|").map((s) => ({ lat: Number(s.split(",")[0]), lng: Number(s.split(",")[1]) })) : [];
    const fit = () => {
      if (pts.length > 1) {
        const b = bounds(pts);
        map.fitBounds([[b.south, b.west], [b.north, b.east]], { padding: [32, 32], maxZoom: 9 });
      } else if (pts.length === 1) map.setView(pts[0], 11);
    };
    fit();
    // Leaflet measures its box once. When the box changes (the helper panel opens, a phone rotates), re-measure
    // and re-fit; otherwise the map stays cropped and shifted.
    const ro = new ResizeObserver(() => {
      map.invalidateSize();
      fit();
    });
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map, key]);
  return null;
}

export default function LeafletSeasonMap({ points, routes = [] }: MapProps) {
  return (
    <MapContainer center={[38.5, -96]} zoom={4} scrollWheelZoom={false} className="size-full" attributionControl>
      <TileLayer
        url={process.env.NEXT_PUBLIC_MAP_TILE_URL || "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
      />
      {routes.map((r, i) => (
        <Polyline
          key={i}
          positions={r.mode === "fly" ? arc(r.from, r.to) : [[r.from.lat, r.from.lng], [r.to.lat, r.to.lng]]}
          pathOptions={{
            color: r.warn ? COLORS.warn : r.highlight ? COLORS.route : r.mode === "drive" ? COLORS.local : COLORS.routeMuted,
            weight: r.highlight ? 3.5 : 2,
            opacity: 0.85,
            dashArray: r.mode === "drive" || r.warn ? "6 6" : undefined,
          }}
        />
      ))}
      {[...points].sort(byZ).map((p) => {
        const m = markerStyle(p);
        return (
          <CircleMarker key={p.id} center={p} radius={m.radius} pathOptions={{ color: m.stroke, weight: m.weight, fillColor: m.fill, fillOpacity: 1 }}>
            {p.focus && (
              <Tooltip permanent direction="top" offset={[0, -12]} className="map-focus-label">
                {p.label}
              </Tooltip>
            )}
            <Popup>
              <strong>{p.label}</strong>
              {p.sub && <div>{p.sub}</div>}
              {p.href && <Link href={p.href}>Open</Link>}
            </Popup>
          </CircleMarker>
        );
      })}
      <Fit points={points} />
    </MapContainer>
  );
}
