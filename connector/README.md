# RAVION STUDIO Plugin Connector

Remote MCP bridge for the RAVION browser editor. The browser remains the 3D engine; this service relays tool calls to the currently paired editor tab.

## Render
- Runtime: Node
- Build command: npm install
- Start command: npm start
- Health check: /healthz
- Set secret environment variable RAVION_CONNECTOR_TOKEN. Never commit its value.

## RAVION editor connection
The editor connects to the connector's WSS `/bridge` endpoint using the owner connector token or a paired-device token. Keep the editor tab open while using the connector. One active editor tab is supported.

For a second device, use the built-in short-code pairing flow:
1. On the trusted owner device, open Agent and choose **Create 2-minute device code**.
2. On the second device, enter the code and choose **Pair this device**.
3. The code is single-use, expires after 2 minutes, and exchange attempts are rate-limited.

Paired-device credentials are signed by the connector, expire after 30 days, and are registered in the dedicated Supabase Device Registry. Revoked or expired devices are denied. No end-user account or OAuth login is required for this device-pairing flow.

## MCP endpoint
- Endpoint: `/mcp`
- Transport: stateless Streamable HTTP with JSON POST responses. GET/DELETE are intentionally unsupported.
- Authentication: `Authorization: Bearer <connector-or-paired-device-token>`.
- Tool definitions are cached in memory after the editor pairs, so connect the editor before the first tool scan.

This bearer-token mode works with MCP clients that support supplying a bearer token. It is **not** the OAuth 2.1 authentication flow required by ChatGPT custom MCP apps. Do not configure this endpoint as a ChatGPT custom app and assume the static connector token will authenticate.

## ChatGPT availability
Custom MCP app availability is controlled by ChatGPT plan and client support. OpenAI currently limits custom MCP connections to supported Business and Enterprise/Edu workspaces on the web; this does not enable custom MCP on Free accounts or the ChatGPT mobile app. Changing RAVION authentication or making the endpoint public cannot bypass that platform restriction. Check current OpenAI documentation before relying on account availability.

## Security
Do not expose scene-modifying MCP tools anonymously. The connector token and paired-device tokens authorize operations on the currently open scene. Use HTTPS/WSS only. The browser stores its token in sessionStorage for the current tab session, not persistent localStorage.

## Pairing confirmation
The editor reports a separate `tools_registered` acknowledgement after the connector validates and stores the tool catalog. The UI shows "Connected" only after this acknowledgement, rather than immediately after WebSocket authentication.

## Browser health check
The public `/healthz` endpoint exposes only service health, editor connection state, and tool count. Browser CORS access is restricted to `RAVION_WEB_ORIGIN` (defaults to `https://ravion-studio.onrender.com`). Set that environment variable if the frontend is hosted on another origin. The editor's Agent panel checks this endpoint when opened and when Check server is pressed.

## Finding the connector token
In Render, open the `ravion-studio-connector` web service, choose **Environment**, and copy the value of `RAVION_CONNECTOR_TOKEN` into the Agent panel in RAVION. The value is never shown in the public health endpoint or committed to Git. Use **Clear saved token** to remove it from the current tab.

## Browser-origin protection
The WebSocket editor bridge checks the browser `Origin` header against `RAVION_WEB_ORIGIN` (default: `https://ravion-studio.onrender.com`). Browser pages served from other origins are rejected before WebSocket upgrade. Bearer-token authentication remains required after upgrade; origin checks are an additional browser security layer, not a replacement for the token.

## Device Manager and Supabase Registry
The owner-only `GET /devices` endpoint lists device labels, creation time, last-seen time, expiry and revocation state. The owner-only `POST /devices/revoke` endpoint revokes a device by registry ID. Revoking the currently connected device also closes its editor WebSocket session. Pairing codes remain in connector memory and are invalidated by a connector restart.

The device-record table is in a private Postgres schema, has RLS enabled, and has no public/anon/authenticated grants. The separate connector-secret-hash table is also in the private schema with public/anon/authenticated grants revoked and RLS enabled. The RPC functions are executable only by the Supabase server role. The Edge Function validates a separate high-entropy connector-to-registry secret; keep `RAVION_REGISTRY_SECRET`, `RAVION_REGISTRY_API_KEY`, and `RAVION_REGISTRY_URL` configured only on the Render connector. Never put the registry secret or any Supabase server secret in the browser or Git repository. Rotating `RAVION_CONNECTOR_TOKEN` invalidates all existing device signatures; the registry secret can be rotated independently by updating the stored hash and the Render environment together.


## Run the connector diagnostic

From the `connector` directory, set the connector token in your shell and run:

```bash
RAVION_CONNECTOR_TOKEN="your-connector-token" npm run doctor
```

Optionally set `RAVION_CONNECTOR_URL` when testing a non-production connector. The diagnostic checks the public health endpoint, authenticated MCP initialization, tool discovery, and the live editor pairing status. It never prints the supplied token.

Exit codes:
- `0`: connector and MCP checks passed, and the editor is paired.
- `1`: a network, authentication, protocol, or required-tool check failed.
- `2`: the connector is reachable, but the token was omitted or the editor is not paired yet.

The diagnostic does not create, delete, or modify scene objects.
