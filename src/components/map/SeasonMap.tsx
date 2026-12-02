"use client";

import dynamic from "next/dynamic";
import type { MapProps } from "./types";
import { GoogleSeasonMap } from "./GoogleSeasonMap";

// Leaflet touches `window` on import, so it only loads in the browser.
const LeafletSeasonMap = dynamic(() => import("./LeafletSeasonMap"), {
  ssr: false,
  loading: () => <div className="size-full animate-pulse bg-muted" />,
});

const GOOGLE_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

/** The season on a map: home, interviews, flight arcs and drives. Google Maps with a browser key, else OpenStreetMap. */
export function SeasonMap(props: MapProps) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-muted" style={{ height: props.height ?? 380 }}>
      {GOOGLE_KEY ? <GoogleSeasonMap apiKey={GOOGLE_KEY} {...props} /> : <LeafletSeasonMap {...props} />}
    </div>
  );
}

export type { MapPoint, MapRoute } from "./types";
