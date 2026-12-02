"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { APIProvider, Map, Marker, useMap } from "@vis.gl/react-google-maps";
import { bounds, COLORS, type MapProps } from "./types";

function Overlays({ points, routes = [] }: MapProps) {
  const map = useMap();
  // Redraw when the data changes, not on every re-render (which re-fit the view and undid panning).
  const key = JSON.stringify([points.map((p) => [p.lat, p.lng]), routes]);
  useEffect(() => {
    if (!map || typeof google === "undefined") return;
    const lines = routes.map(
      (r) =>
        new google.maps.Polyline({
          map,
          path: [r.from, r.to],
          geodesic: r.mode === "fly",
          strokeColor: r.warn ? COLORS.warn : r.highlight ? COLORS.route : r.mode === "drive" ? COLORS.local : COLORS.routeMuted,
          // Drives and legs that need a look are dashed (color alone stays within the slate/blue theme).
          strokeOpacity: r.mode === "drive" || r.warn ? 0 : 0.85,
          strokeWeight: r.highlight || r.warn ? 3.5 : 2,
          icons: r.mode === "drive" || r.warn ? [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 0.9, scale: r.warn ? 3.5 : 2.5 }, offset: "0", repeat: "12px" }] : undefined,
        }),
    );
    if (points.length > 1) {
      const b = bounds(points);
      map.fitBounds(b, 48);
    } else if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(11);
    }
    return () => lines.forEach((l) => l.setMap(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

export function GoogleSeasonMap({ apiKey, ...props }: MapProps & { apiKey: string }) {
  const router = useRouter();
  return (
    <APIProvider apiKey={apiKey}>
      <Map defaultCenter={{ lat: 38.5, lng: -96 }} defaultZoom={4} gestureHandling="cooperative" disableDefaultUI zoomControl className="size-full">
        {props.points.map((p) => (
          <Marker
            key={p.id}
            position={p}
            title={p.sub ? `${p.label} · ${p.sub}` : p.label}
            onClick={() => p.href && router.push(p.href)}
            icon={{
              path: 0, // google.maps.SymbolPath.CIRCLE
              scale: p.kind === "home" ? 8 : 6,
              fillColor: p.kind === "home" ? COLORS.home : p.kind === "local" ? COLORS.local : p.kind === "program" ? COLORS.program : "#FFFFFF",
              fillOpacity: 1,
              strokeColor: COLORS.home,
              strokeWeight: 2,
            }}
          />
        ))}
        <Overlays {...props} />
      </Map>
    </APIProvider>
  );
}
