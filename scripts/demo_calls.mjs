// Demo harness: spawns the MCP server over stdio and calls each tool,
// printing exactly what an MCP client (Claude Desktop, Claude Code) receives.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const entry = path.resolve(__dirname, "..", "src", "index.js");

const child = spawn(process.execPath, [entry], { stdio: ["pipe", "pipe", "pipe"] });
child.stderr.on("data", (d) => process.stderr.write("[server] " + d));

let buf = "";
const pending = new Map();
child.stdout.on("data", (d) => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});

let id = 0;
function send(method, params) {
  const myId = ++id;
  return new Promise((res) => {
    pending.set(myId, res);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: myId, method, params }) + "\n");
  });
}
function notify(method, params) {
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
}

const init = await send("initialize", {
  protocolVersion: "2024-11-05",
  capabilities: {},
  clientInfo: { name: "demo", version: "1.0.0" },
});
notify("notifications/initialized", {});
console.log("### initialize ->", JSON.stringify(init.result.serverInfo));

const tools = await send("tools/list", {});
console.log("\n### tools/list ->");
for (const t of tools.result.tools) console.log(`  - ${t.name}: ${t.description.slice(0, 90)}`);

async function call(name, args) {
  const r = await send("tools/call", { name, arguments: args ?? {} });
  console.log(`\n### ${name}(${JSON.stringify(args ?? {})}) ->`);
  console.log(r.result?.content?.[0]?.text ?? JSON.stringify(r.error));
}

await call("summarize_throughput");
await call("find_anomalies", { threshold: 2.5 });
await call("query_downtime", { cause_code: "JAM" });

child.kill();
