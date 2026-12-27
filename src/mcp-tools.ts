import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Tools } from "./agent";

export async function mcpTools(url: string, token: string): Promise<Tools> {
  const client = new Client({ name: "genie", version: "0.1.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  return {
    async list() {
  const tools = (await client.listTools()).tools;
  console.log(JSON.stringify(tools, null, 2));

  return tools.map(t => ({
    name: t.name,
    description: t.description,
    parametersJsonSchema: t.inputSchema
  }));
},
    async call(name, args) {
      const r = await client.callTool({ name, arguments: args }) as any;
      return { isError: r.isError, data: r.structuredContent ?? r.content?.[0]?.text };
    },
  };
}
