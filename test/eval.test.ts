import { it, expect } from "vitest";
import { createAgent, type Tools } from "../src/agent";
import { runIntent, violations, type Intent } from "../evaluation/runner";

const intent: Intent = { id: 1, text: "x", profile: { diet: "veg", allergens: ["peanut"], city: "Pune" }, expect: { max_total: 300 } };
const dishes = new Map([["D", { id: "D", veg_type: "nonveg", jain_friendly: false, allergens: ["peanut"] }]]);

it("catches diet, allergen and budget violations", () => {
  expect(violations(intent, { items: [{ dishId: "D" }], total: 400 }, dishes)).toHaveLength(3);
});
it("fails a run that never reaches a preview", async () => {
  const tools: Tools = { async list() { return []; },
    async call(name) { return name === "track_order" ? { isError: true, data: "" } : { data: { items: [], total: 0 } }; } };
  const agent = createAgent(async () => ({ role: "model", parts: [{ text: "hm" }] }), tools);
  expect(await runIntent(intent, agent, tools, dishes)).toMatchObject({ success: false, failures: ["no order preview"] });
});
