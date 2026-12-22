import { createInterface } from "node:readline/promises";
import { createAgent, gemini } from "./agent";
import { mcpTools } from "./mcp-tools";

const { GEMINI_API_KEY, TOKEN, GEMINI_MODEL = "gemini-3.8-flash", MCP_URL = "http://localhost:4001/mcp" } = process.env;
if (!GEMINI_API_KEY || !TOKEN) throw new Error("Set GEMINI_API_KEY and TOKEN");
const agent = createAgent(gemini(GEMINI_API_KEY, GEMINI_MODEL), await mcpTools(MCP_URL, TOKEN));
const rl = createInterface({ input: process.stdin, output: process.stdout });
console.log("Ask Genie. /confirm places the previewed order, /quit exits.");
for (;;) {
  const line = (await rl.question("> ")).trim();
  if (line === "/quit") break;
  if (!line) continue;
  try {
    if (line === "/confirm") console.log(await agent.confirm());
    else {
      const r = await agent.send(line);
      console.log(r.trace.map(t => `[${t.tool} ${t.ok ? "ok" : "failed"}]`).join(" "), "\n" + r.text);
      // shown by the app itself, so the model cannot misstate what is being confirmed
      if (r.preview) { const { confirmationId, ...shown } = r.preview; console.log(shown); }
    }
  } catch (e) { console.error((e as Error).message); }
}
rl.close();
process.exit(0);
