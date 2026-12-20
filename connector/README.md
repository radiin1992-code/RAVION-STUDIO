# RAVION STUDIO Plugin Connector

Remote MCP bridge for the RAVION browser editor. The browser remains the 3D engine; this service relays tool calls to the currently paired editor tab.

## Render
- Runtime: Node
- Build command: npm install
- Start command: npm start
- Health check: /healthz
- Set secret environment variable RAVION_CONNECTOR_TOKEN. Never commit its value.

## ChatGPT custom app
MCP endpoint: /mcp
Authentication: Bearer token (same RAVION_CONNECTOR_TOKEN). The browser keeps the token in sessionStorage for the current tab session, not persistent localStorage.
Transport: stateless Streamable HTTP with JSON POST responses. GET/DELETE are intentionally unsupported in stateless mode; the endpoint returns 405 for those methods. Tool definitions are cached in memory after the editor pairs, so connect the editor before the first plugin tool scan.
The ChatGPT workspace must support custom MCP apps. Current OpenAI requirements are plan/workspace dependent and custom MCP connections are web-only.

## Pair RAVION
Open the RAVION editor, open Agent, enter the connector's WSS bridge URL and the shared token, then connect. Keep the editor tab open while using the connector. One active editor tab is supported.

## ChatGPT availability
- Custom MCP plugin connections are currently available on ChatGPT Business and Enterprise/Edu workspaces on the web, not the Free plan or ChatGPT mobile app. The connector can be prepared and tested independently, but this does not unlock the feature on unsupported accounts.

## Security
All MCP requests and editor pairing require the secret token. Use HTTPS/WSS only. Tool calls can modify the open scene; review the requested operation before approving it in ChatGPT.


## Pairing confirmation
The editor reports a separate tools_registered acknowledgement after the connector validates and stores the tool catalog. The UI shows "Connected" only after this acknowledgement, rather than immediately after WebSocket authentication.


## Browser health check
The public `/healthz` endpoint exposes only service health, editor connection state, and tool count. Browser CORS access is restricted to `RAVION_WEB_ORIGIN` (defaults to `https://ravion-studio.onrender.com`). Set that environment variable if the frontend is hosted on another origin. The editor's Agent panel checks this endpoint when opened and when Check server is pressed.


## Finding the connector token
In Render, open the `ravion-studio-connector` web service, choose **Environment**, and copy the value of `RAVION_CONNECTOR_TOKEN` into the Agent panel in RAVION. The value is never shown in the public health endpoint or committed to Git. The browser stores it in `sessionStorage` only after successful authentication; use **Clear saved token** to remove it from the current tab.


## Browser-origin protection
The WebSocket editor bridge checks the browser `Origin` header against `RAVION_WEB_ORIGIN` (default: `https://ravion-studio.onrender.com`). Browser pages served from other origins are rejected before WebSocket upgrade. Bearer-token authentication remains required after upgrade; origin checks are an additional browser security layer, not a replacement for the token.


## Secondary-device pairing and Device Manager
On a trusted owner device, connect the Agent panel with the owner connector token and choose **Create 2-minute device code**. On the second device, enter that short code and choose **Pair this device**. Pairing codes are single-use, expire after 2 minutes, and exchange attempts are rate-limited (12 attempts per client address per 2-minute window).

Device credentials are HMAC-SHA256 signed using the connector owner secret and expire after 30 days. Each newly paired device is registered in the dedicated Supabase Device Registry. The connector checks the registry when a device authenticates; a revoked or expired device is denied even after connector restarts and deploys. The owner-only `GET /devices` endpoint lists device labels, creation time, last-seen time, expiry and revocation state. The owner-only `POST /devices/revoke` endpoint revokes a device by registry ID. Revoking the currently connected device also closes its editor WebSocket session. Pairing codes remain in connector memory and are invalidated by a connector restart.

The device-record table is in a private Postgres schema, has RLS enabled, and has no public/anon/authenticated grants. The separate connector-secret-hash table is also in the private schema with public/anon/authenticated grants revoked, but Supabase's security advisor currently reports RLS disabled on that one table; enable RLS on it in the Supabase SQL editor before treating the security review as fully clean. The RPC functions are executable only by Supabase's server role. The Edge Function validates a separate high-entropy connector-to-registry secret; keep `RAVION_REGISTRY_SECRET`, `RAVION_REGISTRY_API_KEY`, and `RAVION_REGISTRY_URL` configured only on the Render connector. Never put the registry secret or any Supabase server secret in the browser or Git repository. Rotating `RAVION_CONNECTOR_TOKEN` invalidates all existing device signatures; the registry secret can be rotated independently by updating the stored hash and the Render environment together.
