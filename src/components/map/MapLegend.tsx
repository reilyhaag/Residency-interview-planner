import { markerStyle, type MapPoint } from "./types";

type Kind = "focus" | "picked" | MapPoint["kind"];

/** A one-line key under a map, drawn with the same dots the map uses. */
export function MapLegend({ items }: { items: readonly (readonly [Kind, string])[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground">
      {items.map(([kind, label]) => {
        const m = markerStyle({
          id: "",
          label: "",
          lat: 0,
          lng: 0,
          kind: kind === "focus" || kind === "picked" ? "hotel" : kind,
          focus: kind === "focus",
          picked: kind === "picked",
        });
        const size = Math.max(8, Math.min(14, m.radius * 1.2));
        return (
          <li key={label} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block rounded-full"
              style={{ width: size, height: size, background: m.fill, boxShadow: `0 0 0 ${Math.min(m.weight, 2)}px ${m.stroke === "#FFFFFF" ? "#CBD2DC" : m.stroke}` }}
            />
            {label}
          </li>
        );
      })}
    </ul>
  );
}
