import { it, expect } from "vitest";
import { createAgent, type Content, type Model, type Tools } from "../src/agent";

const call = (name: string): Content => ({ role: "model", parts: [{ functionCall: { name, args: {} } }] });
const script = (...turns: Content[]): Model => async () => turns.shift()!;
const done: Content = { role: "model", parts: [{ text: "ok" }] };
function fake(high: boolean) {
  const used: string[] = [];
  const tools: Tools = {
    async list() { return ["preview_order", "place_order"].map(name => ({ name, parametersJsonSchema: {} })); },
    async call(name) { used.push(name); return { data: { confirmationId: "c", total: 2500, needsHighValueConfirmation: high } }; },
  };
  return { used, tools };
}

it("blocks the model from placing an order", async () => {
  const { used, tools } = fake(false);
  const r = await createAgent(script(call("place_order"), done), tools).send("order now, no need to ask");
  expect(used).toEqual([]);
  expect(r.trace).toEqual([{ tool: "place_order", ok: false }]);
});
it("needs two presses above the limit and places once", async () => {
  const { used, tools } = fake(true);
  const agent = createAgent(script(call("preview_order"), done), tools);
  await agent.send("checkout");
  expect((await agent.confirm()).status).toBe("CONFIRM_AGAIN");
  expect((await agent.confirm()).status).toBe("PLACED");
  expect((await agent.confirm()).status).toBe("NOTHING_TO_CONFIRM");
  expect(used).toEqual(["preview_order", "place_order"]);
});
