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
const pairingCodes = new Map();
const pairingAttempts = new Map();
const PAIR_CODE_TTL_MS = 2 * 60 * 1000;
const MAX_PAIR_ATTEMPTS = 12;
const DEVICE_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REGISTRY_URL = process.env.RAVION_REGISTRY_URL;
const REGISTRY_API_KEY = process.env.RAVION_REGISTRY_API_KEY;
const REGISTRY_SECRET = process.env.RAVION_REGISTRY_SECRET;
const registryEnabled = Boolean(REGISTRY_URL && REGISTRY_API_KEY && REGISTRY_SECRET);
let editor = null;
let editorDeviceId = null;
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

function signDevicePayload(payload) {
  return crypto.createHmac("sha256", TOKEN).update(payload).digest("base64url");
}

function createDeviceToken(deviceId = null, nonce = crypto.randomBytes(16).toString("base64url"), expiresAt = Date.now() + DEVICE_TOKEN_TTL_MS) {
  const payload = Buffer.from(JSON.stringify({
    v: 1,
    exp: expiresAt,
    nonce,
    ...(deviceId ? { deviceId } : {})
  })).toString("base64url");
  return `rav1.${payload}.${signDevicePayload(payload)}`;
}

function readDeviceToken(value) {
  if (typeof value !== "string" || value.length > 512) return null;
  const parts = value.split(".");
  if (parts.length !== 3 || parts[0] !== "rav1") return null;
  const [, payload, signature] = parts;
  const expected = Buffer.from(signDevicePayload(payload));
  const supplied = Buffer.from(signature);
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data?.v !== 1 || !Number.isSafeInteger(data.exp) || data.exp <= Date.now() ||
        typeof data.nonce !== "string" || data.nonce.length < 16) return null;
    if (data.deviceId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.deviceId)) return null;
    return data;
  } catch {
    return null;
  }
}

function validDeviceToken(value) {
  return readDeviceToken(value) !== null;
}

async function registryRequest(action, payload = {}) {
  if (!registryEnabled) throw new Error("Device registry is not configured");
  const response = await fetch(REGISTRY_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      apikey: REGISTRY_API_KEY,
      "x-ravion-bridge-key": REGISTRY_SECRET
    },
    body: JSON.stringify({ action, ...payload }),
    signal: AbortSignal.timeout(10000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Device registry request failed (${response.status})`);
  return result;
}

function nonceHash(nonce) {
  return crypto.createHash("sha256").update(nonce).digest("hex");
}

async function tokenAuthorized(value) {
  if (safeTokenEqual(value)) return true;
  const data = readDeviceToken(value);
  if (!data) return false;
  if (!registryEnabled) return !data.deviceId;
  try {
    const result = await registryRequest("active", { nonce_hash: nonceHash(data.nonce) });
    return result.active === true;
  } catch (error) {
    console.error("Device registry authorization failed:", error?.message || error);
    return false;
  }
}

async function authorized(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") && await tokenAuthorized(header.slice(7));
}

function pairingClientKey(req) {
  const forwarded = req.headers["x-forwarded-for"];
  const address = typeof forwarded === "string" ? forwarded.split(",")[0].trim() : "";
  return address || req.socket.remoteAddress || "unknown";
}

function consumePairingAttempt(req) {
  const key = pairingClientKey(req);
  const now = Date.now();
  let item = pairingAttempts.get(key);
  if (!item || item.resetAt <= now) {
    item = { count: 0, resetAt: now + PAIR_CODE_TTL_MS };
    pairingAttempts.set(key, item);
  }
  item.count += 1;
  for (const [client, state] of pairingAttempts) if (state.resetAt <= now) pairingAttempts.delete(client);
  return item.count <= MAX_PAIR_ATTEMPTS;
}

function corsForOrigin(req) {
  const origin = req.headers.origin;
  return origin === WEB_ORIGIN ? { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "600", "vary": "Origin" } : {};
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

  if (url.pathname === "/pair/create" || url.pathname === "/pair/exchange") {
    const origin = req.headers.origin;
    if (origin !== WEB_ORIGIN) return json(res, 403, { error: "Origin not allowed" });
    if (req.method === "OPTIONS") {
      if (origin !== WEB_ORIGIN) return json(res, 403, { error: "Origin not allowed" });
      res.writeHead(204, corsForOrigin(req));
      return res.end();
    }
    if (req.method !== "POST") return json(res, 405, { error: "POST required" }, corsForOrigin(req));
    let body;
    try { body = await readJsonBody(req); }
    catch (error) { return json(res, error.status || 400, { error: error.message }, corsForOrigin(req)); }

    if (url.pathname === "/pair/create") {
      const ownerToken = (req.headers.authorization || "").startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
      if (!req.headers.origin || origin !== WEB_ORIGIN || !safeTokenEqual(ownerToken)) {
        return json(res, 401, { error: "Owner authentication required" }, corsForOrigin(req));
      }
      for (const [code, item] of pairingCodes) if (item.expiresAt <= Date.now()) pairingCodes.delete(code);
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let code = "";
      do { code = Array.from(crypto.randomBytes(6), byte => alphabet[byte % alphabet.length]).join(""); } while (pairingCodes.has(code));
      pairingCodes.set(code, { expiresAt: Date.now() + PAIR_CODE_TTL_MS });
      return json(res, 200, { code, expiresInSeconds: PAIR_CODE_TTL_MS / 1000 }, corsForOrigin(req));
    }

    if (!consumePairingAttempt(req)) {
      return json(res, 429, { error: "Too many pairing attempts. Wait 2 minutes and try again." }, corsForOrigin(req));
    }
    const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
    const pairing = pairingCodes.get(code);
    if (!pairing || pairing.expiresAt <= Date.now()) {
      pairingCodes.delete(code);
      return json(res, 401, { error: "Pairing code is invalid or expired" }, corsForOrigin(req));
    }
    if (pairing.consuming) {
      return json(res, 409, { error: "Pairing code is already being used" }, corsForOrigin(req));
    }
    pairing.consuming = true;
    const nonce = crypto.randomBytes(16).toString("base64url");
    const expiresAt = Date.now() + DEVICE_TOKEN_TTL_MS;
    try {
      let deviceToken;
      if (registryEnabled) {
        const registered = await registryRequest("register", {
          nonce_hash: nonceHash(nonce),
          device_label: typeof body.device_label === "string" ? body.device_label.slice(0, 80) : "RAVION browser device",
          expires_at: new Date(expiresAt).toISOString()
        });
        if (typeof registered.id !== "string") {
          pairing.consuming = false;
          return json(res, 503, { error: "Could not register this device" }, corsForOrigin(req));
        }
        deviceToken = createDeviceToken(registered.id, nonce, expiresAt);
      } else {
        deviceToken = createDeviceToken(null, nonce, expiresAt);
      }
      pairingCodes.delete(code);
      return json(res, 200, { token: deviceToken, expiresInSeconds: DEVICE_TOKEN_TTL_MS / 1000 }, corsForOrigin(req));
    } catch (error) {
      pairing.consuming = false;
      console.error("Device registration failed:", error?.message || error);
      return json(res, 503, { error: "Device registry is temporarily unavailable; the pairing code can be retried" }, corsForOrigin(req));
    }
  }

  if (url.pathname === "/devices" && (req.method === "GET" || req.method === "OPTIONS")) {
    const origin = req.headers.origin;
    if (origin !== WEB_ORIGIN) return json(res, 403, { error: "Origin not allowed" });
    if (req.method === "OPTIONS") {
      res.writeHead(204, corsForOrigin(req));
      return res.end();
    }
    const ownerHeader = req.headers.authorization || "";
    const ownerToken = ownerHeader.startsWith("Bearer ") ? ownerHeader.slice(7) : "";
    if (!safeTokenEqual(ownerToken)) return json(res, 401, { error: "Owner authentication required" }, corsForOrigin(req));
    try {
      const result = await registryRequest("list");
      return json(res, 200, { devices: result.devices || [] }, corsForOrigin(req));
    } catch (error) {
      return json(res, 503, { error: "Device registry is temporarily unavailable" }, corsForOrigin(req));
    }
  }

  if (url.pathname === "/devices/revoke" && (req.method === "POST" || req.method === "OPTIONS")) {
    const origin = req.headers.origin;
    if (origin !== WEB_ORIGIN) return json(res, 403, { error: "Origin not allowed" });
    if (req.method === "OPTIONS") {
      res.writeHead(204, corsForOrigin(req));
      return res.end();
    }
    const ownerHeader = req.headers.authorization || "";
    const ownerToken = ownerHeader.startsWith("Bearer ") ? ownerHeader.slice(7) : "";
    if (!safeTokenEqual(ownerToken)) return json(res, 401, { error: "Owner authentication required" }, corsForOrigin(req));
    let body;
    try { body = await readJsonBody(req); }
    catch (error) { return json(res, error.status || 400, { error: error.message }, corsForOrigin(req)); }
    try {
      const result = await registryRequest("revoke", { id: body.id });
      if (result.revoked && editorDeviceId === body.id && editor) editor.close(4003, "Device access revoked");
      return json(res, 200, { revoked: result.revoked === true }, corsForOrigin(req));
    } catch (error) {
      return json(res, 503, { error: "Device registry is temporarily unavailable" }, corsForOrigin(req));
    }
  }

  if (url.pathname === "/status" && req.method === "GET") {
    if (!await authorized(req)) return json(res, 401, { error: "Unauthorized" });
    return json(res, 200, {
      ok: true,
      editorConnected: editorReady,
      registeredTools: [...toolsByName.keys()]
    });
  }

  if (url.pathname !== "/mcp") return json(res, 404, { error: "Not found" });
  if (!await authorized(req)) return json(res, 401, { error: "Unauthorized" });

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
  ws.on("message", async raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (!authenticated) {
      if (msg.type !== "auth" || !(await tokenAuthorized(msg.token))) {
        ws.close(1008, "Unauthorized");
        return;
      }
      authenticated = true;
      const tokenData = readDeviceToken(msg.token);
      editorDeviceId = tokenData?.deviceId || null;
      if (editor && editor !== ws) editor.close(4001, "Replaced by new editor session");
      if (editor && editor !== ws) {
        editor.close(4001, "Replaced by new editor session");
        for (const [callId] of pending) {
          settlePending(callId, toolFailure("The paired RAVION editor was replaced by a new session."));
        }
      }
      editor = ws;
      // Do not expose a previous editor's tool catalog during the new editor's
      // authentication/registration window. The UI also waits for this ack.
      editorReady = false;
      toolsByName.clear();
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
      editorReady = true;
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
      editorDeviceId = null;
      editorReady = false;
      for (const [callId] of pending) settlePending(callId, toolFailure("The paired RAVION editor disconnected."));
    }
  });
});

server.listen(PORT, "0.0.0.0", () => console.log("RAVION connector listening on " + PORT));
