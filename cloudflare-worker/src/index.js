const MCP_PREFIX = "/mcp/";

const FORWARDED_HEADERS = [
  "mcp-protocol-version",
  "mcp-session-id",
  "last-event-id"
];

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "host"
]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

async function digest(value) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  );
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= a[i] ^ b[i];
  return difference === 0;
}

async function tokenMatches(candidate, expected) {
  if (typeof candidate !== "string" || typeof expected !== "string") return false;
  if (candidate.length < 32 || expected.length < 32) return false;
  return constantTimeEqual(await digest(candidate), await digest(expected));
}

function extractPathToken(pathname) {
  if (!pathname.startsWith(MCP_PREFIX)) return null;
  const remainder = pathname.slice(MCP_PREFIX.length);
  if (!remainder || remainder.includes("/")) return null;
  try {
    return decodeURIComponent(remainder);
  } catch {
    return null;
  }
}

function buildUpstreamUrl(value) {
  const upstream = new URL(value);
  if (upstream.protocol !== "https:") {
    throw new Error("RAVION_UPSTREAM_URL must use HTTPS");
  }
  upstream.pathname = "/mcp";
  upstream.search = "";
  upstream.hash = "";
  return upstream;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/healthz" && request.method === "GET") {
      return json({ ok: true, service: "RAVION MCP Gateway" });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: {
          allow: "POST",
          "cache-control": "no-store"
        }
      });
    }

    const pathToken = extractPathToken(url.pathname);
    if (!pathToken) return json({ error: "Not found" }, 404);

    if (!env.MCP_PATH_TOKEN || !env.RAVION_UPSTREAM_TOKEN || !env.RAVION_UPSTREAM_URL) {
      return json({ error: "RAVION MCP Gateway is not configured" }, 503);
    }

    if (!(await tokenMatches(pathToken, env.MCP_PATH_TOKEN))) {
      return json({ error: "Unauthorized" }, 401);
    }

    let upstreamUrl;
    try {
      upstreamUrl = buildUpstreamUrl(env.RAVION_UPSTREAM_URL);
    } catch {
      return json({ error: "Invalid upstream configuration" }, 500);
    }

    const headers = new Headers({
      authorization: `Bearer ${env.RAVION_UPSTREAM_TOKEN}`,
      "content-type": request.headers.get("content-type") || "application/json",
      accept: request.headers.get("accept") || "application/json"
    });

    for (const name of FORWARDED_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }

    let upstreamResponse;
    try {
      upstreamResponse = await fetch(upstreamUrl, {
        method: "POST",
        headers,
        body: request.body,
        redirect: "manual",
        cache: "no-store"
      });
    } catch {
      return json({ error: "RAVION connector is unavailable" }, 502);
    }

    const responseHeaders = new Headers();
    for (const [name, value] of upstreamResponse.headers) {
      if (!HOP_BY_HOP_HEADERS.has(name.toLowerCase())) {
        responseHeaders.set(name, value);
      }
    }
    responseHeaders.set("cache-control", "no-store");
    responseHeaders.set("x-content-type-options", "nosniff");

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders
    });
  }
};
