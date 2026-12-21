import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = {
  MCP_PATH_TOKEN: "m".repeat(48),
  RAVION_UPSTREAM_TOKEN: "r".repeat(48),
  RAVION_UPSTREAM_URL: "https://ravion-studio-connector.onrender.com"
};

test("health endpoint returns a non-sensitive status", async () => {
  const response = await worker.fetch(
    new Request("https://gateway.example/healthz"),
    env
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    service: "RAVION MCP Gateway"
  });
});

test("rejects a request without the MCP path token", async () => {
  const response = await worker.fetch(
    new Request("https://gateway.example/mcp/"),
    env
  );
  assert.equal(response.status, 404);
});

test("rejects an incorrect path token", async () => {
  const response = await worker.fetch(
    new Request(`https://gateway.example/mcp/${"x".repeat(48)}`, {
      method: "POST",
      body: "{}"
    }),
    env
  );
  assert.equal(response.status, 401);
});

test("rejects non-POST MCP methods", async () => {
  const response = await worker.fetch(
    new Request(`https://gateway.example/mcp/${env.MCP_PATH_TOKEN}`, {
      method: "GET"
    }),
    env
  );
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "POST");
});

test("reports missing secret configuration without forwarding", async () => {
  const response = await worker.fetch(
    new Request(`https://gateway.example/mcp/${env.MCP_PATH_TOKEN}`, {
      method: "POST",
      body: "{}"
    }),
    { ...env, RAVION_UPSTREAM_TOKEN: undefined }
  );
  assert.equal(response.status, 503);
});

test("rejects a non-HTTPS upstream URL", async () => {
  const response = await worker.fetch(
    new Request(`https://gateway.example/mcp/${env.MCP_PATH_TOKEN}`, {
      method: "POST",
      body: "{}"
    }),
    { ...env, RAVION_UPSTREAM_URL: "http://ravion-studio-connector.onrender.com" }
  );
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Invalid upstream configuration" });
});

test("forwards authenticated MCP POST requests and preserves the response", async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl;
  let capturedInit;

  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response('{"jsonrpc":"2.0","id":7,"result":{"tools":[]}}', {
      status: 200,
      headers: {
        "content-type": "application/json",
        "mcp-session-id": "session-test"
      }
    });
  };

  try {
    const body = '{"jsonrpc":"2.0","id":7,"method":"tools/list"}';
    const response = await worker.fetch(
      new Request(`https://gateway.example/mcp/${env.MCP_PATH_TOKEN}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-03-26"
        },
        body
      }),
      env
    );

    assert.equal(response.status, 200);
    assert.equal(capturedUrl, "https://ravion-studio-connector.onrender.com/mcp");
    assert.equal(capturedInit.method, "POST");
    assert.equal(capturedInit.headers.get("authorization"), `Bearer ${env.RAVION_UPSTREAM_TOKEN}`);
    assert.equal(capturedInit.headers.get("mcp-protocol-version"), "2025-03-26");
    assert.equal(await response.text(), '{"jsonrpc":"2.0","id":7,"result":{"tools":[]}}');
    assert.equal(response.headers.get("mcp-session-id"), "session-test");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
