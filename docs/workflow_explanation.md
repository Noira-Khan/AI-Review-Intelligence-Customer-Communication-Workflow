# Workflow nodes

Import `workflows/complete_workflow.json`. The node names below are the ones in that file.

## Sequence

1. **Receive review CSV** — Webhook, POST, path `hdfc-mf-feedback`, response mode "Using Respond to Webhook node".
2. **Review intelligence** — Code. Parses CSV or a `reviews` array, drops duplicates and unusable rows, assigns themes, copies quotes, chooses a fee only when one family has at least three reviews.
3. **Optional LLM narrative** — HTTP Request, POST `{llm_base_url}/chat/completions`, Header Auth credential `LLM API Key`. Output field `llm_raw`. Continues on error.
4. **Weekly pulse** — Code. Accepts an LLM rewrite only when the original quotes survive, the word count is within 250, there are three actions, and no new percentage appears. Otherwise uses the deterministic pulse.
5. **Fetch SEBI regulation PDF** — GET the SEBI regulations PDF. Output field `sebi_body`.
6. **Fetch AMFI TER page** — GET the AMFI TER page. Output field `amfi_body`.
7. **Fee explainer and validation** — Code. Builds the explainer, validates both outputs, stores the approval token in workflow static data under `packages[executionId]`.
8. **Return package to caller** — Respond to Webhook. Returns the pulse, explainer, sources, validation, token, and execution id. Execution continues.
9. **Human approval form** — Wait node, resume "On Form Submitted", 72 hour limit. Fields: Decision, Approval token, Execution reference. The timeout output also goes to evaluation.
10. **Evaluate approval** — Code. Loads the stored package for this execution id.
11. **Approved and valid?** — IF, true only when `allow_writes` is true.
12. **Stop without external write** — false branch. Log only.
13. **Plan external writes** — true branch. Decides whether Doc and Gmail already succeeded for this content hash.
14. **Document not yet written?** — IF on `do_docs`.
15. **Append to Google Doc** — native Google Docs, update, insert text at end. Credential `Google Docs account`.
16. **Record document result** — success or error output. A failure is not stored as success.
17. **Skip document write** — hash already appended.
18. **Draft not yet created?** — IF on `do_gmail`.
19. **Create Gmail draft** — native Gmail, resource Draft, operation Create. No recipient. Credential `Gmail account`.
20. **Record draft result** — stores `sent: false` on success. A node result with `sent: true` is stored as blocked.
21. **Skip draft** — draft already created for this hash.

## Separate imports

- `review_intelligence.json` ends at **Return analysis**.
- `product_pulse_generation.json` starts at **Receive analysis JSON** and ends at **Return pulse package**. It does not write externally.
- `approval_and_mcp_actions.json` starts at **Receive approved package**. Despite the filename, the write nodes are native Google Docs and Gmail nodes.

## Credentials to map

| Credential name in the JSON | n8n type | Used by |
|---|---|---|
| LLM API Key | Header Auth | Optional LLM narrative |
| Google Docs account | Google Docs OAuth2 | Append to Google Doc |
| Gmail account | Gmail OAuth2 | Create Gmail draft |

No credential value is stored in the repository.
