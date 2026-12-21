import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import http from "node:http";
import WebSocket from "ws";

const token = "ravion-test-token-only";
let child;
let baseUrl;
let registryServer;
let registryUrl;
const registrySecret = "ravion-test-registry-secret";
const registryApiKey = "ravion-test-publishable-key";
const mockDevices = new Map();
let nextDeviceId = 1;

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

before(async () => {
  registryServer = http.createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (req.method !== "POST" || req.headers["x-ravion-bridge-key"] !== registrySecret ||
        req.headers.apikey !== registryApiKey) return send(401, { error: "Unauthorized" });
    let body;
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch { return send(400, { error: "Invalid JSON" }); }
    if (body.action === "register") {
      const id = `00000000-0000-4000-8000-${String(nextDeviceId++).padStart(12, "0")}`;
      const device = { id, device_label: body.device_label, created_at: new Date().toISOString(),
        last_seen_at: new Date().toISOString(), expires_at: body.expires_at, revoked_at: null,
        nonce_hash: body.nonce_hash };
      mockDevices.set(id, device);
      return send(200, { id });
    }
    if (body.action === "active") {
      const device = [...mockDevices.values()].find(item => item.nonce_hash === body.nonce_hash);
      if (device && !device.revoked_at && Date.parse(device.expires_at) > Date.now()) {
        device.last_seen_at = new Date().toISOString();
        return send(200, { active: true });
      }
      return send(200, { active: false });
    }
    if (body.action === "list") return send(200, { devices: [...mockDevices.values()] });
    if (body.action === "revoke") {
      const device = mockDevices.get(body.id);
      if (!device || device.revoked_at) return send(200, { revoked: false });
      device.revoked_at = new Date().toISOString();
      return send(200, { revoked: true });
    }
    return send(400, { error: "Unknown action" });
  });
  await new Promise(resolve => registryServer.listen(0, "127.0.0.1", resolve));
  registryUrl = `http://127.0.0.1:${registryServer.address().port}`;

  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["server.js"], {
    cwd: new URL(".", import.meta.url),
    env: { ...process.env, PORT: String(port), RAVION_CONNECTOR_TOKEN: token,
      RAVION_REGISTRY_URL: registryUrl, RAVION_REGISTRY_API_KEY: registryApiKey,
      RAVION_REGISTRY_SECRET: registrySecret },
    stdio: "ignore"
  });

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error(`Connector exited early with code ${child.exitCode}`);
    try {
      const response = await fetch(`${baseUrl}/healthz`);
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(ready, true, "connector should start and expose /healthz");
});

after(async () => {
  if (child && child.exitCode === null) child.kill("SIGTERM");
  if (registryServer) await new Promise(resolve => registryServer.close(resolve));
});

test("health endpoint is public and reports an unpaired editor", async () => {
  const response = await fetch(`${baseUrl}/healthz`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.editorConnected, false);
  assert.equal(body.registeredTools, 0);
});

test("MCP endpoint rejects missing bearer authentication", async () => {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })
  });
  assert.equal(response.status, 401);
});

test("status endpoint requires the connector bearer token", async () => {
  const denied = await fetch(`${baseUrl}/status`);
  assert.equal(denied.status, 401);
  const allowed = await fetch(`${baseUrl}/status`, {
    headers: { authorization: `Bearer ${token}` }
  });
  assert.equal(allowed.status, 200);
  const body = await allowed.json();
  assert.equal(body.ok, true);
  assert.equal(body.editorConnected, false);
});

test("WebSocket bridge rejects an invalid editor token", async () => {
  const bridgeUrl = baseUrl.replace(/^http/, "ws") + "/bridge";
  const socket = new WebSocket(bridgeUrl, { headers: { origin: "https://ravion-studio.onrender.com" } });
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const closed = new Promise(resolve => socket.once("close", (code) => resolve(code)));
  socket.send(JSON.stringify({ type: "auth", token: "wrong-token" }));
  assert.equal(await closed, 1008);
});

test("MCP endpoint accepts initialize with bearer authentication", async () => {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" }
    })
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.result.protocolVersion, "2025-03-26");
  assert.equal(body.result.serverInfo.name, "RAVION STUDIO Plugin");
});

test("tools/list exposes the status tool before an editor is paired", async () => {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" })
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.result.tools.map(tool => tool.name), ["ravion_editor_status"]);
});

test("GET is rejected for the stateless Streamable HTTP endpoint", async () => {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: "GET",
    headers: { authorization: `Bearer ${token}` }
  });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "POST");
});

test("invalid JSON receives a client error", async () => {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: "{not-json"
  });
  assert.equal(response.status, 400);
});


function nextSocketMessage(socket, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error("Timed out waiting for connector WebSocket message"));
    }, timeoutMs);
    function onMessage(raw) {
      clearTimeout(timer);
      socket.off("message", onMessage);
      try { resolve(JSON.parse(raw.toString())); }
      catch (error) { reject(error); }
    }
    socket.on("message", onMessage);
  });
}

async function pairEditor() {
  const bridgeUrl = baseUrl.replace(/^http/, "ws") + "/bridge";
  const socket = new WebSocket(bridgeUrl, { headers: { origin: "https://ravion-studio.onrender.com" } });
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const connected = nextSocketMessage(socket);
  socket.send(JSON.stringify({ type: "auth", token }));
  assert.equal((await connected).type, "connected");

  // Authentication alone must not make a new editor ready or leak the
  // previous editor's tool catalog while this session registers its tools.
  const healthDuringRegistration = await fetch(`${baseUrl}/healthz`);
  const healthBody = await healthDuringRegistration.json();
  assert.equal(healthBody.editorConnected, false);
  const toolsDuringRegistration = await mcpRequest(9, "tools/list");
  const toolsDuringRegistrationBody = await toolsDuringRegistration.json();
  assert.deepEqual(toolsDuringRegistrationBody.result.tools.map(tool => tool.name), ["ravion_editor_status"]);

  const registered = nextSocketMessage(socket);
  socket.send(JSON.stringify({
    type: "register_tools",
    tools: [{
      name: "test_scene_info",
      description: "Return a test scene summary.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true }
    }]
  }));
  const acknowledgement = await registered;
  assert.equal(acknowledgement.type, "tools_registered");
  assert.equal(acknowledgement.count, 1);
  const readyHealth = await fetch(`${baseUrl}/healthz`);
  assert.equal((await readyHealth.json()).editorConnected, true);
  return socket;
}

async function mcpRequest(id, method, params = {}, signal) {
  return fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    signal
  });
}

test("paired editor registers tools and receives live tool calls", async () => {
  const editorSocket = await pairEditor();
  try {
    const listResponse = await mcpRequest(10, "tools/list");
    const listBody = await listResponse.json();
    assert.ok(listBody.result.tools.some(tool => tool.name === "test_scene_info"));

    const incomingCall = nextSocketMessage(editorSocket);
    const callResponsePromise = mcpRequest(11, "tools/call", {
      name: "test_scene_info",
      arguments: {}
    });
    const call = await incomingCall;
    assert.equal(call.type, "tool_call");
    assert.equal(call.name, "test_scene_info");
    editorSocket.send(JSON.stringify({
      type: "tool_result",
      id: call.id,
      result: { objects: 2, selected: "TestCube" }
    }));

    const callResponse = await callResponsePromise;
    assert.equal(callResponse.status, 200);
    const callBody = await callResponse.json();
    assert.deepEqual(callBody.result.structuredContent, { objects: 2, selected: "TestCube" });
  } finally {
    editorSocket.close();
  }
});

test("editor disconnect safely fails an in-flight tool call", async () => {
  const editorSocket = await pairEditor();
  const incomingCall = nextSocketMessage(editorSocket);
  const callResponsePromise = mcpRequest(12, "tools/call", {
    name: "test_scene_info",
    arguments: {}
  });
  const call = await incomingCall;
  assert.equal(call.type, "tool_call");
  editorSocket.close();

  const response = await callResponsePromise;
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.match(body.result.content[0].text, /disconnected/i);
});


test("health endpoint allows only the configured RAVION web origin", async () => {
  const allowed = await fetch(`${baseUrl}/healthz`, {
    headers: { origin: "https://ravion-studio.onrender.com" }
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://ravion-studio.onrender.com");

  const denied = await fetch(`${baseUrl}/healthz`, {
    headers: { origin: "https://untrusted.example" }
  });
  assert.equal(denied.status, 200);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
});

test("health endpoint handles a preflight only for the configured web origin", async () => {
  const allowed = await fetch(`${baseUrl}/healthz`, {
    method: "OPTIONS",
    headers: { origin: "https://ravion-studio.onrender.com" }
  });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("access-control-allow-methods"), "GET, OPTIONS");

  const denied = await fetch(`${baseUrl}/healthz`, {
    method: "OPTIONS",
    headers: { origin: "https://untrusted.example" }
  });
  assert.equal(denied.status, 403);
});


test("WebSocket bridge rejects browser connections from untrusted origins", async () => {
  const bridgeUrl = baseUrl.replace(/^http/, "ws") + "/bridge";
  const socket = new WebSocket(bridgeUrl, { headers: { origin: "https://untrusted.example" } });
  const outcome = await new Promise(resolve => {
    socket.once("open", () => resolve("open"));
    socket.once("unexpected-response", (_request, response) => resolve(response.statusCode));
    socket.once("error", () => resolve("error"));
  });
  assert.notEqual(outcome, "open");
  assert.ok(outcome === 403 || outcome === "error");
  socket.terminate();
});


test("client disconnect cancels its pending editor request", async () => {
  const editorSocket = await pairEditor();
  try {
    const incomingCall = nextSocketMessage(editorSocket);
    const controller = new AbortController();
    const responsePromise = mcpRequest(13, "tools/call", { name: "test_scene_info", arguments: {} }, controller.signal);
    const call = await incomingCall;
    assert.equal(call.type, "tool_call");
    controller.abort();
    await assert.rejects(responsePromise, error => error.name === "AbortError");
    const statusResponse = await mcpRequest(14, "tools/call", { name: "ravion_editor_status", arguments: {} });
    const statusBody = await statusResponse.json();
    assert.equal(statusBody.result.structuredContent.connected, true);
  } finally { editorSocket.close(); }
});


test("owner can create a short-lived pairing code and exchange it once", async () => {
  const origin = "https://ravion-studio.onrender.com";
  const created = await fetch(`${baseUrl}/pair/create`, {
    method: "POST",
    headers: {
      origin,
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: "{}"
  });
  assert.equal(created.status, 200);
  assert.equal(created.headers.get("access-control-allow-origin"), origin);
  const createdBody = await created.json();
  assert.match(createdBody.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(createdBody.expiresInSeconds, 120);

  const exchanged = await fetch(`${baseUrl}/pair/exchange`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ code: createdBody.code.toLowerCase() })
  });
  assert.equal(exchanged.status, 200);
  const exchangedBody = await exchanged.json();
  assert.equal(typeof exchangedBody.token, "string");
  assert.match(exchangedBody.token, /^rav1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

  const status = await fetch(`${baseUrl}/status`, {
    headers: { authorization: `Bearer ${exchangedBody.token}` }
  });
  assert.equal(status.status, 200);

  const tamperedToken = exchangedBody.token.slice(0, -1) + (exchangedBody.token.endsWith("A") ? "B" : "A");
  const tampered = await fetch(`${baseUrl}/status`, {
    headers: { authorization: `Bearer ${tamperedToken}` }
  });
  assert.equal(tampered.status, 401);

  const reused = await fetch(`${baseUrl}/pair/exchange`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ code: createdBody.code })
  });
  assert.equal(reused.status, 401);
});


test("owner can list devices and revoke a paired device permanently", async () => {
  const origin = "https://ravion-studio.onrender.com";
  const created = await fetch(`${baseUrl}/pair/create`, {
    method: "POST",
    headers: { origin, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(created.status, 200);
  const { code } = await created.json();

  const exchanged = await fetch(`${baseUrl}/pair/exchange`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ code, device_label: "Test Android" })
  });
  assert.equal(exchanged.status, 200);
  const { token: deviceToken } = await exchanged.json();

  const listed = await fetch(`${baseUrl}/devices`, {
    headers: { origin, authorization: `Bearer ${token}` }
  });
  assert.equal(listed.status, 200);
  const listBody = await listed.json();
  const device = listBody.devices.find(item => item.device_label === "Test Android");
  assert.ok(device);

  const revoked = await fetch(`${baseUrl}/devices/revoke`, {
    method: "POST",
    headers: { origin, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ id: device.id })
  });
  assert.equal(revoked.status, 200);
  assert.deepEqual(await revoked.json(), { revoked: true });

  const denied = await fetch(`${baseUrl}/status`, {
    headers: { authorization: `Bearer ${deviceToken}` }
  });
  assert.equal(denied.status, 401);
});

test("pairing code creation requires the owner token and trusted origin", async () => {
  const noToken = await fetch(`${baseUrl}/pair/create`, {
    method: "POST",
    headers: { origin: "https://ravion-studio.onrender.com", "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(noToken.status, 401);

  const badOrigin = await fetch(`${baseUrl}/pair/create`, {
    method: "POST",
    headers: { origin: "https://untrusted.example", authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(badOrigin.status, 403);
});


test("device pairing exchange is rate-limited after repeated invalid codes", async () => {
  const origin = "https://ravion-studio.onrender.com";
  for (let attempt = 0; attempt < 12; attempt++) {
    const response = await fetch(`${baseUrl}/pair/exchange`, {
      method: "POST",
      headers: { origin, "x-forwarded-for": "198.51.100.77", "content-type": "application/json" },
      body: JSON.stringify({ code: "AAAAAA" })
    });
    assert.equal(response.status, 401);
  }
  const limited = await fetch(`${baseUrl}/pair/exchange`, {
    method: "POST",
    headers: { origin, "x-forwarded-for": "198.51.100.77", "content-type": "application/json" },
    body: JSON.stringify({ code: "AAAAAA" })
  });
  assert.equal(limited.status, 429);
});


test("replacing the paired editor fails old calls and exposes only the new tool catalog", async () => {
  const firstEditor = await pairEditor();
  const firstCallMessage = nextSocketMessage(firstEditor);
  const oldCallPromise = mcpRequest(30, "tools/call", {
    name: "test_scene_info",
    arguments: {}
  });
  const firstCall = await firstCallMessage;
  assert.equal(firstCall.type, "tool_call");

  const secondEditor = await pairEditor();
  try {
    const oldCallResponse = await oldCallPromise;
    const oldCallBody = await oldCallResponse.json();
    assert.match(oldCallBody.result.content[0].text, /replaced/i);

    const listResponse = await mcpRequest(31, "tools/list");
    const listBody = await listResponse.json();
    assert.deepEqual(listBody.result.tools.map(tool => tool.name), ["ravion_editor_status", "test_scene_info"]);

    const statusResponse = await mcpRequest(32, "tools/call", {
      name: "ravion_editor_status",
      arguments: {}
    });
    const statusBody = await statusResponse.json();
    assert.equal(statusBody.result.structuredContent.connected, true);
  } finally {
    firstEditor.terminate();
    secondEditor.close();
  }
});
