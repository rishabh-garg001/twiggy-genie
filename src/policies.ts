export type Diet = "veg" | "egg" | "nonveg";
export type UserDiet = "veg" | "jain" | "eggetarian" | "nonveg";
export interface Profile { userId: string; diet: UserDiet; allergens: string[]; defaultBudget?: number }
export interface Dish {
  id: string; restaurantId: string; price: number; isAvailable: boolean;
  diet?: Diet; isJainFriendly?: boolean; allergens?: string[]; // undefined = unknown
}
export interface Restaurant { id: string; isOpen: boolean; openHours: string }

const TRACKED = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];
const ALIASES: Record<string, string[]> = { nut: ["peanut", "tree_nut"], milk: ["dairy"], lactose: ["dairy"], wheat: ["gluten"] };
const expand = (s: string): string[] => {
  const k = s.trim().toLowerCase().replace(/[\s-]+/g, "_").replace(/s$/, "");
  return ALIASES[k] ?? [k];
};

/** Returns every reason a dish is unsafe for this user. Unknown data fails closed. */
export function dishViolations(p: Profile, d: Dish): string[] {
  const out: string[] = [];
  if (p.diet === "veg" && d.diet !== "veg") out.push("NOT_VEG");
  if (p.diet === "jain" && (d.diet !== "veg" || d.isJainFriendly !== true)) out.push("NOT_JAIN");
  if (p.diet === "eggetarian" && d.diet !== "veg" && d.diet !== "egg") out.push("NOT_EGGETARIAN");
  if (p.allergens.length) {
    if (!d.allergens) out.push("ALLERGENS_UNKNOWN");
    else {
      const has = new Set(d.allergens.flatMap(expand));
      const wanted = p.allergens.flatMap(expand);
      if (wanted.some(a => has.has(a))) out.push("ALLERGEN");
      // the data never records other allergens, so safety cannot be established
      if (wanted.some(a => !TRACKED.includes(a))) out.push("ALLERGEN_UNTRACKED");
    }
  }
  return out;
}
