# Architecture

Milestone 4 already hosts Groww Fund Facts on Streamlit. Milestone 5 does not replace that screen. Streamlit posts a review CSV to n8n. n8n does the analysis, waits for a person, and only then writes.

```mermaid
flowchart TD
  streamlit[Streamlit Groww Fund Facts]
  webhook[Receive review CSV]
  intel[Review intelligence]
  llm[Optional LLM narrative]
  pulse[Weekly pulse]
  sebi[Fetch SEBI regulation PDF]
  amfi[Fetch AMFI TER page]
  explain[Fee explainer and validation]
  respond[Return package to caller]
  wait[Human approval form]
  gate{Approved and valid?}
  stop[Stop without external write]
  docs[Append to Google Doc]
  gmail[Create Gmail draft]
  log[Execution log]

  streamlit -->|POST csv JSON| webhook
  webhook --> intel --> llm --> pulse --> sebi --> amfi --> explain --> respond --> wait --> gate
  gate -->|no| stop
  gate -->|yes| docs --> gmail --> log
```

The Google nodes are native n8n integrations. They are not described as MCP. An MCP client was not available in this environment; the setup note is in `docs/mcp_setup.md`.

Analysis, generation, validation, approval, and external writes are separate nodes. The false branch of **Approved and valid?** has no path to the Doc or Gmail nodes.
