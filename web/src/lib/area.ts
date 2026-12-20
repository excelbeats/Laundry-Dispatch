export type CityId = "whittier" | "la-habra";

export const CITIES: Record<CityId, { name: string; zips: string[] }> = {
  whittier: { name: "Whittier", zips: ["90601", "90602", "90603", "90604", "90605", "90606"] },
  "la-habra": { name: "La Habra", zips: ["90631"] },
};
export const CITY_IDS = Object.keys(CITIES) as CityId[];

export function cityForZip(zip: string): CityId | null {
  return CITY_IDS.find((id) => CITIES[id].zips.includes(zip)) ?? null;
}

export const WINDOWS = { early: "6am to 8am", morning: "Morning", afternoon: "Afternoon", evening: "After 5pm", either: "6am to 8am or after 5pm", any: "Any time" } as const;
export type WindowId = keyof typeof WINDOWS;
/** Where a pickup falls in a day's route: early ones first, after 5pm last, anything flexible in between. */
export const windowRank = (id: string) => ({ early: 0, morning: 0, evening: 2 })[id] ?? 1;
export const windowName = (id: string) => WINDOWS[id as WindowId] ?? WINDOWS.any;

export const DETERGENTS = { scented: "Scented", "fragrance-free": "Fragrance-free" } as const;
export type DetergentId = keyof typeof DETERGENTS;
export const detergentName = (id: string) => DETERGENTS[id as DetergentId] ?? id;
