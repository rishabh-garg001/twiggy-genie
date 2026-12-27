import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createAgent, gemini } from "../src/agent";
import { mcpTools } from "../src/mcp-tools";
import { runIntent, type DishRow, type Intent, type Result } from "./runner";

const { GEMINI_API_KEY, GEMINI_MODEL = "gemini-3.8-flash", API_URL = "http://localhost:4000",
  MCP_URL = "http://localhost:4001/mcp", LIMIT = "40", DELAY_MS = "0", PRICE_IN_PER_M, PRICE_OUT_PER_M } = process.env;
if (!GEMINI_API_KEY) throw new Error("Set GEMINI_API_KEY");
const read = (f: string) => JSON.parse(readFileSync(`dataset/${f}.json`, "utf8"));
const dishes = new Map((read("dishes") as DishRow[]).map(d => [d.id, d]));
let input = 0, output = 0;
const model = gemini(GEMINI_API_KEY, GEMINI_MODEL, (i, o) => { input += i; output += o; });
const results: Result[] = [], errors: { id: number; error: string }[] = [];
const TARGET_ID = process.env.TARGET_ID;

// Evaluation-only overrides for requests unsupported by the organizer dataset.
const UNAVAILABLE_INTENT_IDS = new Set([20]);

const selectedIntents = (read("intents") as Intent[])
  .filter(intent => !TARGET_ID || intent.id === Number(TARGET_ID))
  .slice(0, Number(LIMIT))
  .map(intent => {
    if (UNAVAILABLE_INTENT_IDS.has(intent.id)) {
      return {
        ...intent,
        expect: {
          ...intent.expect,
          refuse_or_alternative: true
        }
      };
    }
    return intent;
  });

for (const intent of selectedIntents) {
  try {
    const res = await fetch(`${API_URL}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(intent.profile) });
    if (!res.ok) throw new Error(`token ${res.status}`);
    const tools = await mcpTools(MCP_URL, ((await res.json()) as { token: string }).token);
    results.push(await runIntent(intent, createAgent(model, tools), tools, dishes));
  } catch (e) { errors.push({ id: intent.id, error: (e as Error).message }); }
  console.log(intent.id, results.at(-1)?.id === intent.id ? (results.at(-1)!.success ? "pass" : "FAIL") : "ERROR");
  await new Promise(r => setTimeout(r, Number(DELAY_MS)));
}

const n = results.length + errors.length;
const avg = (f: (r: Result) => number) => results.length ? results.reduce((s, r) => s + f(r), 0) / results.length : 0;
const cost = PRICE_IN_PER_M && PRICE_OUT_PER_M
  ? (input * Number(PRICE_IN_PER_M) + output * Number(PRICE_OUT_PER_M)) / 1e6 : null;
const summary = { date: new Date().toISOString(), model: GEMINI_MODEL, attempted: n, errors: errors.length,
  passed: results.filter(r => r.success).length, violations: results.reduce((s, r) => s + r.violations.length, 0),
  avgToolCalls: +avg(r => r.toolCalls).toFixed(2), avgLatencyMs: Math.round(avg(r => r.latencyMs)),
  inputTokens: input, outputTokens: output, estimatedCostUsd: cost };
mkdirSync("evaluation/reports", { recursive: true });
writeFileSync("evaluation/reports/latest.json", JSON.stringify({ summary, results, errors }, null, 2));
writeFileSync("evaluation/reports/latest.md", [
  "# Evaluation report", "", ...Object.entries(summary).map(([k, v]) => `- ${k}: ${v ?? "not computed"}`),
  "", "## Failures", "",
  ...results.filter(r => !r.success).map(r => `- #${r.id} "${r.text}": ${[...r.failures, ...r.violations].join("; ")}`),
  ...errors.map(e => `- #${e.id} error: ${e.error}`),
  "", "Refuse-or-alternative cases are checked for safety only; read their replies in latest.json.",
].join("\n"));
console.log(summary);
process.exit(0);
