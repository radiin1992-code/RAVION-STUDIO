#!/usr/bin/env node
/**
 * RAVION STUDIO connector diagnostic.
 *
 * Usage:
 *   RAVION_CONNECTOR_TOKEN="..." node doctor.js
 * Optional:
 *   RAVION_CONNECTOR_URL="https://ravion-studio-connector.onrender.com"
 *
 * The token is read from the environment and is never printed.
 */
const base = (process.env.RAVION_CONNECTOR_URL || "https://ravion-studio-connector.onrender.com").replace(/\/+$/, "");
const token = process.env.RAVION_CONNECTOR_TOKEN;

function report(label, value) {
  console.log(`[${label}] ${value}`);
}

async function request(path, { method = "GET", body, auth = false } = {}) {
  const headers = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (auth) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
    cache: "no-store"
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error(`${path} returned non-JSON HTTP ${response.status}`); }
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}: ${data.error || "request failed"}`);
  return data;
}

async function main() {
  report("RAVION", base);
  const health = await request("/healthz");
  if (health.ok !== true) throw new Error("Connector health response is not valid");
  report("HTTP", "connector online");
  report("Editor", health.editorConnected ? "paired and ready" : "not paired");
  report("Registered", String(health.registeredTools ?? 0) + " editor tools");

  if (!token) {
    report("MCP", "skipped: set RAVION_CONNECTOR_TOKEN to run authenticated checks");
    process.exitCode = 2;
    return;
  }

  const rpc = async (id, method, params = {}) => {
    const data = await request("/mcp", {
      method: "POST",
      auth: true,
      body: { jsonrpc: "2.0", id, method, params }
    });
    if (data.error) throw new Error(`MCP ${method}: ${data.error.message || "JSON-RPC error"}`);
    return data.result;
  };

  const initialized = await rpc(1, "initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "ravion-connector-doctor", version: "1.0.0" }
  });
  if (!initialized?.serverInfo?.name?.includes("RAVION")) {
    throw new Error("Unexpected MCP server identity");
  }
  report("MCP", `initialize OK (${initialized.protocolVersion})`);

  const listed = await rpc(2, "tools/list");
  const tools = Array.isArray(listed?.tools) ? listed.tools : [];
  const names = new Set(tools.map(tool => tool.name));
  const required = ["ravion_editor_status", "get_scene_info", "create_mesh", "create_mesh_plan"];
  const missing = required.filter(name => !names.has(name));
  if (missing.length) throw new Error("Missing MCP tools: " + missing.join(", "));
  report("Tools", `${tools.length} discovered; core scene tools present`);

  const statusResult = await rpc(3, "tools/call", {
    name: "ravion_editor_status",
    arguments: {}
  });
  const statusText = statusResult?.content?.find(item => item.type === "text")?.text;
  let editorStatus = {};
  try { editorStatus = JSON.parse(statusText || "{}"); } catch {}
  report("Pairing", editorStatus.connected ? "editor connection confirmed" : "editor is not paired yet");
  report("Ready", editorStatus.connected && tools.length > 1 ? "MCP can control the live scene" : "open RAVION > Agent and connect the remote connector");

  if (!editorStatus.connected) process.exitCode = 2;
}

main().catch(error => {
  report("ERROR", error?.message || String(error));
  process.exitCode = 1;
});
