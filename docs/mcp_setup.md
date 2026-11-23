# MCP setup

n8n can expose a workflow as an MCP server, and recent versions can call MCP tools from an AI Agent node. This environment did not have an authenticated n8n instance, an MCP client credential, a Google Docs MCP server, or a Gmail MCP server.

Because of that, the approved writes are **not** implemented as MCP tool calls.

They are native n8n nodes:

- **Append to Google Doc** — node type `n8n-nodes-base.googleDocs`
- **Create Gmail draft** — node type `n8n-nodes-base.gmail`, resource `draft`, operation `create`

Those names are ordinary node calls. They should not be described as MCP.

## If you later have MCP servers for Docs and Gmail

Add them beside the native nodes, still on the true branch of **Approved and valid?** only.

1. In n8n, add the MCP Client credential pointing at your server.
2. Add an AI Agent or MCP Client tool node after **Plan external writes**.
3. Give it two tools whose descriptions say "append a document" and "create a draft, do not send".
4. Keep the native nodes until one live run shows the MCP tool result.
5. Do not delete the approval IF. An MCP call on the false branch would break the gate.

The workflow static-data hash should still guard retries, whether the write goes through MCP or the native node. A second success for the same hash must not append again and must not create a second draft.

No MCP call was made while building this repository.
