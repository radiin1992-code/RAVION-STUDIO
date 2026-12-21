# RAVION MCP Gateway (Cloudflare Worker)

This Worker is a small, server-side authentication adapter for the existing RAVION connector.

It exposes a path-token MCP URL:

`https://<worker-host>/mcp/<MCP_PATH_TOKEN>`

The Worker validates the path token, then forwards MCP Streamable HTTP POST requests to the existing RAVION connector at `/mcp`, adding the connector's Bearer token on the server side. The browser editor continues to connect to the existing connector's WebSocket `/bridge`; this gateway does not replace that live editor bridge.

## Required Worker variables and secrets

Configure these in the Cloudflare Worker settings. Never commit their values to GitHub.

- Secret `MCP_PATH_TOKEN`: a long random token (at least 32 characters). This is the secret portion of the public MCP URL.
- Secret `RAVION_UPSTREAM_TOKEN`: the same secret value configured as `RAVION_CONNECTOR_TOKEN` on the existing Render connector.
- Variable `RAVION_UPSTREAM_URL`: the base URL of the Render connector, for example `https://ravion-studio-connector.onrender.com`. Do not include `/mcp`; the Worker appends it.

The Worker does not read or expose Render environment variables. You must enter the matching upstream token as a Cloudflare Worker secret.

## Deploy using the Cloudflare dashboard

1. Create a Worker named `ravion-mcp-gateway`.
2. Replace its starter code with the contents of `src/index.js` and deploy.
3. In Worker Settings, add the two secrets and the one plain-text variable listed above.
4. Confirm `GET /healthz` returns `{"ok":true,"service":"RAVION MCP Gateway"}`.
5. Add the MCP URL `https://<worker-host>/mcp/<MCP_PATH_TOKEN>` to the MCP client. The token is part of the URL; keep the complete URL private.

## Runtime flow

1. ChatGPT sends an MCP JSON-RPC request to the Worker URL.
2. The Worker validates the path token without logging it.
3. The Worker forwards the request to the RAVION connector using its server-side Bearer token.
4. The connector returns the MCP response. For `tools/call`, it forwards the tool call over the existing WebSocket to the paired RAVION browser editor.
5. The editor performs the operation in the currently open scene and returns the result.

## Important operational notes

- Open RAVION Studio in the browser and pair its Agent panel with the existing Render connector. MCP tool calls cannot edit a scene until the editor is connected and has registered its tools.
- `tools/list` includes the status tool even when the editor is offline; scene tools appear after the editor registers them.
- This gateway forwards MCP POST requests only. It intentionally does not expose the Render connector's pairing, device-management, health, or WebSocket routes.
- The path token can appear in browser history, client configuration, and infrastructure request logs. Rotate it if it is shared. A server-side OAuth flow is preferable where the MCP client supports it.
- Do not put either Worker secret in frontend JavaScript, the RAVION repository, or a public issue.
- This adapter does not add AI-model access and does not require an OpenAI API key. It only transports authenticated MCP requests to the existing RAVION tools.
