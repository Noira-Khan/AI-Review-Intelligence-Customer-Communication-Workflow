# Groww Fund Facts — review intelligence workflow (Milestone 5)

Milestone 5 turns public customer reviews of Groww mutual-fund journeys into an internal weekly product pulse and a fee explanation. The fee is the one the reviews support. A human has to approve the package before a Google Doc is appended or a Gmail draft is created. The email is never sent.

The Milestone 4 assistant, **Groww Fund Facts**, is a separate app. This repository does not modify that codebase. It does include its own Streamlit page, `streamlit_app.py`, which previews the weekly pulse and can hand the CSV to n8n. That page does not append a Google Doc or send email.

## What the product is

Groww Fund Facts is a facts-only assistant for a curated set of HDFC Mutual Fund schemes on Groww. It answers questions such as exit load, expense ratio, minimum SIP, ELSS lock-in, riskometer, and benchmark from curated public pages. Each answer has one citation. It refuses investment advice, performance comparisons, and personal data.

The people using it are retail investors who want a cited scheme fact, and support or content teams who need a reusable answer. The business problem is that the same facts are scattered across Groww pages, HDFC AMC documents, SEBI, and AMFI, and an unconstrained chatbot can invent a number.

Milestone 4 is the assistant. Milestone 5 is the feedback loop around it: reviews come in, themes and one fee confusion come out, a person approves, and only then does the workflow append an internal note and create a draft.

## Fee discovered from the reviews

The default file is now public Google Play reviews of the Groww app (`com.nextbillion.groww`), English listing, India, from 5 September 2026 through 27 November 2026. There are 11,142 rows. The recurring fee in that window is **brokerage and other trade charges**: reviewers call brokerage, intraday charges, or other trade debits high or hidden. The pricing page separates brokerage from statutory charges and from DP charges. Direct mutual funds are listed there at zero charges, which is not the equity brokerage line.

That conclusion comes from the Play reviews. It was not chosen in advance. The earlier forum file, where the expense ratio was the fee, is kept at `data/fixtures/forum_reviews_2026-11-23.csv`.

Exit load appears once inside the window (a comment about switching regular units to direct) and once in a March 2026 post that the 12-week filter excludes. Those are not treated as a recurring fee. Stamp duty does not appear in this window.

The explainer states the SEBI and AMFI rules for BER and TER. It does not state a current HDFC scheme rate. The HDFC statutory TER page was opened on 23 November 2026 and the scheme table was not in the text retrieved.

## What was implemented, tested, and not run

| Piece | State |
|---|---|
| Review parsing, themes, quotes, fee rule, pulse, explainer, validation | Implemented in `scripts/analysis_core.js` and inlined into the n8n Code nodes |
| Sample CSV, pulse, explainer, notes entry, Gmail draft body | Generated locally on 23 November 2026 by `node scripts/run_local.js` |
| Scenario checks (duplicates, missing text, five-theme cap, no fee, missing sources, approval, retries) | Tested locally by `node scripts/run_tests.js`. This is a simulation of the rules, not an n8n execution |
| n8n workflow JSON | Imported on `nextleap1.app.n8n.cloud` as **HDFC MF weekly — simple**. A live run on 27 November 2026 analyzed 19 of 26 sample rows, passed validation, and waited for approval |
| Streamlit pulse page | `streamlit_app.py`. Local package matches the deterministic Node path. It does not write to Google Docs or Gmail |
| Google Doc append, Gmail draft, MCP tool call | On 27 November 2026, approving the simple workflow appended the note to a Google Doc and created a Gmail draft. The draft was not sent. The write nodes are native Google Docs and Gmail nodes behind the approval form. No MCP server was available, so the calls are not MCP tool calls |

## Architecture

```text
Existing Streamlit Groww Fund Facts
        |  POST CSV or JSON
        v
n8n webhook  hdfc-mf-feedback
        |
        v
Review intelligence (normalize, dedupe, themes, quotes, fee)
        |
        v
Optional LLM rewrite (kept only if quotes and rates still match)
        |
        v
Fetch SEBI PDF + AMFI TER page
        |
        v
Fee explainer + validation
        |
        v
Webhook response with the package, token, and execution id
        |
        v
Wait node: human approval form (72 hours)
        |
        +-- REJECT, missing, mismatch, expiry, failed validation
        |         Stop. No Google Doc. No Gmail.
        |
        +-- APPROVE
                  |
                  +-- Google Docs append (native node, not MCP)
                  +-- Gmail draft create (native node, never send)
                  |
                  Execution log in workflow static data
```

A diagram with the same gate is in [docs/architecture.md](docs/architecture.md).

## Repository layout

```text
streamlit_app.py    weekly pulse UI for Streamlit Community Cloud
app/                Python port of the review-intelligence rules
workflows/          importable n8n JSON
data/               public review CSV, fixtures, source excerpts
outputs/            local pulse, explainer, draft, notes entry, test note
docs/               architecture, approval, MCP, sources
schemas/            request and analysis shapes
scripts/            analysis core, local run, tests, validators
```

## Import the workflows

In n8n: **Workflows → Import from file**. Import in this order if you want the pieces separately. For one end-to-end run, import only `workflows/complete_workflow.json`.

| File | Webhook path | What it does |
|---|---|---|
| `workflows/complete_workflow.json` | `POST /webhook/hdfc-mf-feedback` | Full path, including the approval gate |
| `workflows/review_intelligence.json` | `POST /webhook/hdfc-mf-review-intelligence` | CSV to analysis JSON |
| `workflows/product_pulse_generation.json` | `POST /webhook/hdfc-mf-product-pulse` | Analysis JSON to pulse, explainer, validation |
| `workflows/approval_and_mcp_actions.json` | `POST /webhook/hdfc-mf-approval` | Stores a package, waits, then native Docs and Gmail |

The filename says MCP because that was the preferred integration. The nodes that write are **Google Docs** and **Gmail**, not MCP clients. See [docs/mcp_setup.md](docs/mcp_setup.md).

After import, open every node with a credential warning and map:

1. **LLM API Key** — Header Auth. Name: `Authorization`. Value: `Bearer <your key>`. Leave the key empty if you want the deterministic fallback. The sample outputs were produced by that fallback.
2. **Google Docs account** — OAuth2, scope to edit the target document.
3. **Gmail account** — OAuth2 with permission to create drafts. Do not grant or use a send operation.

Set the Google Doc id in the webhook payload (`google_doc_id`). Do not put secrets in the workflow JSON.

On the HTTP nodes **Optional LLM narrative**, **Fetch SEBI regulation PDF**, and **Fetch AMFI TER page**, confirm **Options → Put Output in Field** is `llm_raw`, `sebi_body`, and `amfi_body`. If an import drops that option, the next Code node loses the analysis. Set it again before testing.

On **Append to Google Doc**, confirm the action is **Insert text** at the **end** of the document and the text expression is `{{ $json.doc_append_text }}`.

On **Create Gmail draft**, confirm resource **Draft**, operation **Create**. Leave **To** empty. Do not switch the operation to Send.

### LLM

The default base URL is Groq's OpenAI-compatible endpoint, matching Milestone 4's provider choice: `https://api.groq.com/openai/v1`. Send `llm_model` in the payload (the same value as Milestone 4's `LLM_MODEL_ID`). The key stays in the n8n credential.

The model may return a rewritten pulse. **Weekly pulse** keeps that rewrite only when the three quotes are still character-for-character, there are three actions, the word count is at most 250, and it adds no new percentage. Otherwise the deterministic pulse is used. A missing key takes the deterministic path. `llm_status` in the webhook response says which path ran.

### Where themes and the fee are decided

**Review intelligence** assigns each review to at most one theme by wording:

- expense ratio, BER, TER, or "expenses"
- exit load
- regular-to-direct conversion
- demat, TPIN, or statement of account
- SIP payment cutoff or withdrawal
- stamp duty
- app crash

A theme needs at least two reviews. At most five themes are returned; extra groups are merged into "Other product experience". Rank uses review count, the share posted after the midpoint of the window, and negative wording.

The fee is the charge family with the most matching reviews, and only if that count is at least three. One exit-load comment cannot win.

Quotes are copied from the review text. Review ids on every theme are the ids from the file.

### Fee explainer and official sources

**Fetch SEBI regulation PDF** and **Fetch AMFI TER page** run before the explainer. The explainer is marked verified only when the fetched text contains the BER and TER phrases the bullets rely on. If a fetch fails, or the PDF body is not readable text, `verified` is false, the bullets are withheld, and approval cannot publish them as guidance.

The files in `outputs/` were checked against excerpts saved in `data/source_extracts/` on 23 November 2026, when those two pages were actually retrieved. A live n8n run repeats the fetch and can withhold the explainer if the PDF text is not visible to the HTTP node. That is intentional.

### Human approval

**Return package to caller** sends the pulse, explainer, source links, validation, execution id, and approval token, then the execution waits on **Human approval form**.

Submit:

- Decision: `APPROVE` or `REJECT`
- Approval token: the token in the response
- Execution reference: the execution id in the response

REJECT, a blank decision, a wrong token, a wrong execution id, an expiry after 72 hours, or a failed validation goes to **Stop without external write**. No Doc node and no Gmail node runs on that branch. Details: [docs/approval_flow.md](docs/approval_flow.md).

### Document append and Gmail draft

After a valid APPROVE, **Plan external writes** checks workflow static data for this content hash.

- The Doc append runs only if this hash has not already succeeded.
- The Gmail draft runs only if this hash has not already succeeded.
- A failed Doc is not marked success, so a later approval of a new execution can retry it.
- A failed draft is not marked success. A successful draft is not created again for the same hash.
- The Gmail result is stored with `sent: false`. The node does not send.

The note shape is `outputs/notes_entry.json`. The draft body is `outputs/gmail_draft.md`. Those files are the local preview, not proof that Google or Gmail accepted a write.

### Rejected approval

The false output of **Approved and valid?** connects only to **Stop without external write**. The execution log records the reason and `external_write: false`.

## Webhook payload

`POST` the production URL n8n shows on **Receive review CSV**, with `Content-Type: application/json`.

```json
{
  "csv": "review_id,review_date,review_text,rating,product_or_scheme,review_source\n...",
  "window_weeks": 12,
  "window_end": "2026-11-23",
  "llm_base_url": "https://api.groq.com/openai/v1",
  "llm_model": "SET_LLM_MODEL_ID",
  "google_doc_id": "REPLACE_GOOGLE_DOC_ID"
}
```

Column names can vary. `review id`, `date`, `text`, `stars`, `scheme`, and `source` are accepted. Missing text, bad dates, ratings outside 1–5, duplicates, and rows outside the window are excluded with a reason. Emails, phone numbers, and PAN-like strings in the text are redacted before a quote is stored.

A `reviews` array of objects is accepted instead of `csv`.

### How Streamlit calls it

`streamlit_app.py` builds the same deterministic package locally, using `app/analysis.py` (the Python port of `scripts/analysis_core.js`). A sidebar action can `POST` the JSON above to the webhook. The response contains the pulse, the explainer, validation, and the approval token. The Streamlit process does not append the Doc or create the draft. The person approving opens the waiting n8n execution and submits the form. The form URL is the Wait node's resume URL in that execution (`$execution.resumeUrl` while the Wait node is running). If the webhook response does not include a form URL, open **Executions**, select the returned execution id, and use the form link on **Human approval form**.

## Run the Streamlit app

```powershell
pip install -r requirements.txt
streamlit run streamlit_app.py
```

On [Streamlit Community Cloud](https://share.streamlit.io), create an app from this repository. Set the main file to `streamlit_app.py`. The sample CSV and the saved SEBI and AMFI excerpts are in the repo, so the pulse runs without Node and without an API key.

To hand a run to n8n, add this in the app's Secrets:

```toml
N8N_WEBHOOK_URL = "https://your-instance.app.n8n.cloud/webhook/hdfc-mf-feedback"
```

The same URL can be pasted into the sidebar for one session. Do not put the LLM key or Google credentials in the Streamlit app.

Expected response fields: `analysis`, `weekly_product_pulse_markdown`, `fee_explainer_markdown`, `official_sources`, `validation`, `approval.execution_id`, `approval.approval_token`, `approval.expires_at`, `llm_status`.

## Run the local checks

```powershell
node scripts/run_local.js
node scripts/run_tests.js
python scripts/validate_reviews.py data/sample_reviews.csv
python scripts/validate_outputs.py .
```

`run_local.js` rewrites `outputs/`. `run_tests.js` prints PASS/FAIL for the scenario table and writes `outputs/test_evidence.md`. That evidence file is labeled simulated.

To exercise the guards, the fixtures are:

- `data/fixtures/invalid_rows.csv` — bad date, empty text, phone number, bad rating, short text, duplicate
- `data/fixtures/no_fee_reviews.csv` — no fee family reaches three reviews
- `data/fixtures/six_theme_synthetic.csv` — synthetic rows used only to prove the five-theme cap

## Test the imported workflow

1. Activate `workflows/complete_workflow.json` after credentials are mapped. Or use **Test workflow** and the webhook test URL.
2. Post `data/sample_reviews.csv` as the `csv` string with `window_end` of `2026-11-23` and `window_weeks` of `12`.
3. Confirm the response fee is the expense ratio, quote ids are from the file, and validation `ok` is true when both source fetches return text that contains the required phrases. If the PDF fetch does not yield readable text, validation must withhold the fee bullets. Do not paste the saved excerpt in and call the live fetch verified.
4. Submit the form with `REJECT`. Confirm the execution log says `external_write: false` and the Doc and Gmail nodes did not run.
5. Run again and close the form without submitting, or wait out a shortened timeout if you change the Wait node. Missing approval must not write.
6. Run again and submit `APPROVE` with the matching token and execution id. The Doc node and the Gmail draft node should run. Confirm the Gmail item is a draft.
7. Approve the same content hash again. The skip nodes should record that the write already happened.
8. Disconnect the Gmail credential and approve once. The draft result should be `failed`, `sent` should not be true, and a later retry should be allowed. Reconnect the credential before retrying so you do not create two drafts by clearing static data accidentally. Static data lives on the workflow; do not delete `writes` unless you intend a new append.

## Limitations

- Reddit's public pages required a login when fetched directly on 23 November 2026. The review text in `data/sample_reviews.csv` is the wording returned by the indexed public pages that day, with the source URL and handle kept for attribution. Handles are not copied into the pulse quotes. A clause that the index truncated with an ellipsis was left out of the file.
- The files in `outputs/` are the deterministic local package. The live n8n run of **HDFC MF weekly — simple** on 27 November 2026 used that same path: 19 reviews analyzed, expense ratio identified, validation `ok`, then a human APPROVE. The simple workflow does not call an LLM.
- That approval appended the note to Google Doc `1OY0nPHh3dYpw1pzXQWbxMRH32Hfvr_1zSNXXOb6mGJ8` and created a Gmail draft with subject `Weekly Product Pulse + Customer Clarification`. The draft was not sent. An earlier execution that received no review rows was rejected. The write nodes are native n8n Google Docs and Gmail nodes, not MCP tool calls.
- Scheme-level HDFC expense ratios were not verified from the statutory table on 23 November 2026, so none are published.
- The AMFI page printed the GST rate as `XX%`. No GST rate is stated.
- Brokerage caps of 0.06 per cent and 0.02 per cent in the explainer are limits from regulation 66(9), not a scheme's published expense ratio.
