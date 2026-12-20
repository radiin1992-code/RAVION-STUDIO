import http from "node:http";
import crypto from "node:crypto";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.PORT || 10000);
const TOKEN = process.env.RAVION_CONNECTOR_TOKEN;
const WEB_ORIGIN = process.env.RAVION_WEB_ORIGIN || "https://ravion-studio.onrender.com";
if (!TOKEN) throw new Error("RAVION_CONNECTOR_TOKEN is required");

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_TOOLS = 180;
const MAX_PENDING_CALLS = 64;
const toolsByName = new Map();
const pending = new Map();
let editor = null;
let editorReady = false;

function json(res, status, data, extraHeaders = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraHeaders
  });
  res.end(JSON.stringify(data));
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function safeTokenEqual(value) {
  if (typeof value !== "string") return false;
  const a = Buffer.from(value);
  const b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function authorized(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") && safeTokenEqual(header.slice(7));
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw Object.assign(new Error("Invalid JSON"), { status: 400 });
  }
}

function toolFailure(message) {
  return { isError: true, content: [{ type: "text", text: String(message) }] };
}

function settlePending(callId, payload) {
  const item = pending.get(callId);
  if (!item) return;
  clearTimeout(item.timer);
  pending.delete(callId);
  json(item.res, 200, rpcResult(item.id, payload));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (url.pathname === "/healthz" && req.method === "OPTIONS") {
    const origin = req.headers.origin;
    if (origin !== WEB_ORIGIN) return json(res, 403, { error: "Origin not allowed" });
    res.writeHead(204, {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, OPTIONS",
      "access-control-max-age": "600",
      "vary": "Origin"
    });
    return res.end();
  }

  if (url.pathname === "/healthz" && req.method === "GET") {
    const origin = req.headers.origin;
    const cors = origin === WEB_ORIGIN ? { "access-control-allow-origin": origin, "vary": "Origin" } : {};
    return json(res, 200, {
      ok: true,
      service: "RAVION STUDIO Plugin",
      transport: "streamable-http",
      editorConnected: editorReady,
      registeredTools: toolsByName.size
    }, cors);
  }

  if (url.pathname === "/status" && req.method === "GET") {
    if (!authorized(req)) return json(res, 401, { error: "Unauthorized" });
    return json(res, 200, {
      ok: true,
      editorConnected: editorReady,
      registeredTools: [...toolsByName.keys()]
    });
  }

  if (url.pathname !== "/mcp") return json(res, 404, { error: "Not found" });
  if (!authorized(req)) return json(res, 401, { error: "Unauthorized" });

  // This stateless endpoint uses JSON responses to Streamable HTTP POST requests.
  // It does not open server-initiated event streams or maintain MCP sessions.
  if (req.method === "GET" || req.method === "DELETE") {
    res.writeHead(405, { allow: "POST", "cache-control": "no-store" });
    return res.end();
  }
  if (req.method !== "POST") {
    res.writeHead(405, { allow: "POST", "cache-control": "no-store" });
    return res.end();
  }

  let message;
  try {
    message = await readJsonBody(req);
  } catch (error) {
    return json(res, error.status || 400, { error: error.message || "Invalid request" });
  }

  if (!message || Array.isArray(message) || typeof message !== "object" || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return json(res, 400, rpcError(message?.id, -32600, "Invalid JSON-RPC request"));
  }

  const { id, method, params = {} } = message;
  const hasId = Object.prototype.hasOwnProperty.call(message, "id");

  if (!hasId && (method === "notifications/initialized" || method === "notifications/cancelled")) {
    res.writeHead(202, { "cache-control": "no-store" });
    return res.end();
  }

  if (method === "initialize" && hasId) {
    const requested = params.protocolVersion;
    const supported = new Set(["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]);
    const protocolVersion = supported.has(requested) ? requested : "2025-03-26";
    return json(res, 200, rpcResult(id, {
      protocolVersion,
      capabilities: { tools: { listChanged: true } },
      serverInfo: { name: "RAVION STUDIO Plugin", version: "1.1.0" },
      instructions: "RAVION is a live browser-based 3D editor. Pair one open RAVION tab through Agent > Remote RAVION Connector before calling scene tools. Read scene information before editing. Tool calls modify the currently paired scene; preserve user work and report limitations honestly."
    }));
  }

  if (method === "ping" && hasId) return json(res, 200, rpcResult(id, {}));

  if (method === "tools/list" && hasId) {
    const statusTool = {
      name: "ravion_editor_status",
      description: "Check whether a RAVION browser editor is paired and how many editor tools are currently registered.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true }
    };
    return json(res, 200, rpcResult(id, { tools: [statusTool, ...toolsByName.values()] }));
  }

  if (method === "tools/call" && hasId) {
    const name = params?.name;
    const args = params?.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? params.arguments : {};

    if (name === "ravion_editor_status") {
      return json(res, 200, rpcResult(id, {
        content: [{ type: "text", text: JSON.stringify({ connected: editorReady, registeredTools: toolsByName.size }) }],
        structuredContent: { connected: editorReady, registeredTools: toolsByName.size }
      }));
    }

    if (typeof name !== "string" || !toolsByName.has(name)) {
      return json(res, 200, rpcResult(id, toolFailure("Unknown RAVION tool. Open the editor's Agent panel and pair it with the connector to refresh the tool catalog.")));
    }
    if (!editorReady || !editor || editor.readyState !== 1) {
      return json(res, 200, rpcResult(id, toolFailure("RAVION editor is not connected. Open RAVION, choose Agent, and connect the remote plugin.")));
    }

    if (pending.size >= MAX_PENDING_CALLS) {
      return json(res, 200, rpcResult(id, toolFailure("RAVION connector is busy. Wait for current tool calls to finish and try again.")));
    }

    const callId = crypto.randomUUID();
    const timer = setTimeout(() => {
      settlePending(callId, toolFailure("RAVION editor did not respond within 25 seconds."));
    }, 25000);
    pending.set(callId, { res, id, timer });
    res.once("close", () => {
      if (res.writableEnded) return;
      const item = pending.get(callId);
      if (item) {
        clearTimeout(item.timer);
        pending.delete(callId);
      }
    });
    try {
      editor.send(JSON.stringify({ type: "tool_call", id: callId, name, args }));
    } catch (error) {
      settlePending(callId, toolFailure(error?.message || "Could not send tool call to RAVION."));
    }
    return;
  }

  if (!hasId && method.startsWith("notifications/")) {
    res.writeHead(202, { "cache-control": "no-store" });
    return res.end();
  }

  return json(res, 200, rpcError(id, -32601, "Method not found"));
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
server.on("upgrade", (req, socket, head) => {
  const origin = req.headers.origin;
  if (origin && origin !== WEB_ORIGIN) {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  if (new URL(req.url, "http://localhost").pathname !== "/bridge") {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
});

wss.on("connection", ws => {
  let authenticated = false;
  let isAlive = true;
  ws.on("pong", () => { isAlive = true; });
  const heartbeat = setInterval(() => {
    if (ws.readyState !== 1) {
      clearInterval(heartbeat);
      return;
    }
    if (!isAlive) {
      ws.terminate();
      return;
    }
    isAlive = false;
    ws.ping();
  }, 30000);
  heartbeat.unref?.();
  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (!authenticated) {
      if (msg.type !== "auth" || !safeTokenEqual(msg.token)) {
        ws.close(1008, "Unauthorized");
        return;
      }
      authenticated = true;
      if (editor && editor !== ws) editor.close(4001, "Replaced by new editor session");
      editor = ws;
      editorReady = true;
      ws.send(JSON.stringify({ type: "connected" }));
      return;
    }

    if (msg.type === "register_tools" && Array.isArray(msg.tools)) {
      toolsByName.clear();
      for (const tool of msg.tools.slice(0, MAX_TOOLS)) {
        if (
          typeof tool?.name === "string" &&
          /^[a-zA-Z0-9_]{1,80}$/.test(tool.name) &&
          typeof tool.description === "string" &&
          tool.description.length <= 2000 &&
          tool.inputSchema &&
          typeof tool.inputSchema === "object" &&
          !Array.isArray(tool.inputSchema)
        ) {
          toolsByName.set(tool.name, {
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: tool.annotations || {}
          });
        }
      }
      ws.send(JSON.stringify({ type: "tools_registered", count: toolsByName.size }));
      return;
    }

    if (msg.type === "tool_result" && typeof msg.id === "string") {
      const item = pending.get(msg.id);
      if (!item) return;
      const payload = msg.error
        ? toolFailure(msg.error)
        : {
            content: [{ type: "text", text: JSON.stringify(msg.result ?? {}) }],
            structuredContent: msg.result ?? {}
          };
      settlePending(msg.id, payload);
    }
  });

  ws.on("close", () => {
    clearInterval(heartbeat);
    if (editor === ws) {
      editor = null;
      editorReady = false;
      for (const [callId] of pending) settlePending(callId, toolFailure("The paired RAVION editor disconnected."));
    }
  });
});

server.listen(PORT, "0.0.0.0", () => console.log("RAVION connector listening on " + PORT));
