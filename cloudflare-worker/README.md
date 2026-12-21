# RAVION MCP Gateway (Cloudflare Worker)

This Worker is an authentication gateway for the existing RAVION MCP connector. It does not replace the RAVION editor, the Render connector, or the editor's WebSocket bridge.

## Architecture

```text
ChatGPT MCP client
  -> Cloudflare Worker: /mcp/<path-token>
  -> Render RAVION connector: /mcp (server-side Bearer token)
  -> WebSocket /bridge
  -> paired RAVION browser editor
  -> live 3D scene
```

The editor must be open and paired through **Agent > Remote RAVION Connector** before scene tools can execute. The Worker only transports authenticated MCP requests; it does not provide an AI model and does not require an OpenAI API key.

## Cloudflare configuration

The repository's `wrangler.toml` already sets the non-secret upstream URL:

`RAVION_UPSTREAM_URL=https://ravion-studio-connector.onrender.com`

Add these two values as **Worker Secrets**, never as plain variables and never in GitHub:

- `MCP_PATH_TOKEN`: a newly generated random token of at least 32 characters. This becomes the secret segment in the MCP URL.
- `RAVION_UPSTREAM_TOKEN`: the exact value of `RAVION_CONNECTOR_TOKEN` configured on the Render connector.

Do not reuse the example token or the token from another Worker. Keep the final MCP URL private because its path segment grants access to the connector.

## Deploy from the Cloudflare dashboard (mobile-friendly)

1. Open Cloudflare Dashboard and choose **Workers & Pages**.
2. Create a Worker named `ravion-mcp-gateway`.
3. Open the repository file `cloudflare-worker/src/index.js` and copy its complete contents into the Worker editor.
4. Deploy the Worker.
5. In **Settings > Variables and Secrets**, add the two secrets above. Add the plain-text variable `RAVION_UPSTREAM_URL` only if the deployed Worker was not created from this repository's `wrangler.toml`; its value must be `https://ravion-studio-connector.onrender.com`.
6. Redeploy after changing variables or secrets if the dashboard requests it.
7. Open `https://<worker-host>/healthz`. It should return `{"ok":true,"service":"RAVION MCP Gateway"}`.
8. The MCP endpoint is `https://<worker-host>/mcp/<MCP_PATH_TOKEN>`. Keep the complete URL private.

## Verify the full connection

1. Open RAVION Studio in the browser.
2. In its Agent panel, pair it with the existing Render connector.
3. Check the connector health endpoint. It should report `editorConnected: true` and a non-zero `registeredTools` count after the editor finishes registering.
4. Configure the MCP client with the Worker URL above.
5. Call `tools/list`; it should return `ravion_editor_status` plus the tools registered by the live editor.
6. Call `ravion_editor_status`; it should report `connected: true`.
7. Only then try a harmless scene inspection before creating or modifying objects.

## Security and protocol notes

- The Worker checks the path token using a SHA-256 digest comparison and never logs it.
- It adds the Render connector's Bearer token server-side. The browser/editor never receives that upstream secret.
- It forwards Streamable HTTP POST requests and the MCP session/protocol headers. The current RAVION connector is stateless and POST-only; it does not provide an SSE GET stream.
- The Worker does not expose Render's pairing, device-management, health, or WebSocket routes.
- A path token can appear in client configuration, browser history, and infrastructure logs. Rotate it if it is shared. Use a proper OAuth flow instead where the MCP client supports it.
- Never put either Worker secret in frontend JavaScript, the RAVION repository, screenshots, or public messages.
- This gateway cannot make a custom MCP server available in every ChatGPT plan or client. Availability depends on the ChatGPT MCP client and account features; a Worker deployment alone does not add a new tool to this conversation.
