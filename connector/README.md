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
