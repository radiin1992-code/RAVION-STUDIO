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
Authentication: Bearer token (same RAVION_CONNECTOR_TOKEN)
Transport: stateless JSON-RPC over HTTP POST
The ChatGPT workspace must support custom MCP apps. Current OpenAI requirements are plan/workspace dependent and custom MCP connections are web-only.

## Pair RAVION
Open the RAVION editor, open Agent, enter the connector's WSS bridge URL and the shared token, then connect. Keep the editor tab open while using the connector. One active editor tab is supported.

## Security
All MCP requests and editor pairing require the secret token. Use HTTPS/WSS only. Tool calls can modify the open scene; review the requested operation before approving it in ChatGPT.
