// Orthopaedic fellowship types. A program's `specialty` column holds one of these keys.
export const FELLOWSHIP_TYPES = {
  sports_medicine: "Sports Medicine",
  hand: "Hand & Upper Extremity",
  spine: "Spine",
  adult_reconstruction: "Adult Reconstruction (Joints)",
  trauma: "Trauma",
  pediatrics: "Pediatric Orthopaedics",
  foot_ankle: "Foot & Ankle",
  shoulder_elbow: "Shoulder & Elbow",
  oncology: "Musculoskeletal Oncology",
} as const;
export type FellowshipType = keyof typeof FELLOWSHIP_TYPES;
export const DEFAULT_FELLOWSHIP: FellowshipType = "sports_medicine";
export const isFellowshipType = (s: string): s is FellowshipType => s in FELLOWSHIP_TYPES;

/** Seeded ids look like "sm-hss"; the part after the type prefix is the slug that nicknames point at. */
export const slugOf = (id: string) => id.replace(/^(sm|hand|spine|recon|trauma|peds|fa|se|onc)-/, "");
