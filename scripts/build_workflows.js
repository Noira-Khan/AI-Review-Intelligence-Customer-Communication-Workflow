"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const coreSource = fs.readFileSync(path.join(root, "scripts", "analysis_core.js"), "utf8");

function code(name, id, x, y, js) {
  return {
    parameters: { mode: "runOnceForAllItems", language: "javaScript", jsCode: js },
    id,
    name,
    type: "n8n-nodes-base.code",
    typeVersion: 2,
    position: [x, y],
  };
}

function webhook(name, id, pathName, x, y) {
  return {
    parameters: {
      httpMethod: "POST",
      path: pathName,
      responseMode: "responseNode",
      options: {},
    },
    id,
    name,
    type: "n8n-nodes-base.webhook",
    typeVersion: 2,
    position: [x, y],
    webhookId: id,
  };
}

function respond(name, id, x, y) {
  return {
    parameters: {
      respondWith: "json",
      responseBody: "={{ Object.assign({}, $json.response, { form_url: $execution.resumeFormUrl }) }}",
      options: { responseCode: 200 },
    },
    id,
    name,
    type: "n8n-nodes-base.respondToWebhook",
    typeVersion: 1.1,
    position: [x, y],
  };
}

function httpNode(name, id, x, y, parameters, credential) {
  const node = {
    parameters,
    id,
    name,
    type: "n8n-nodes-base.httpRequest",
    typeVersion: 4.2,
    position: [x, y],
    onError: "continueRegularOutput",
  };
  if (credential) node.credentials = credential;
  return node;
}

function ifNode(name, id, x, y, left) {
  return {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: "", typeValidation: "loose", version: 2 },
        conditions: [
          {
            id: `${id}-cond`,
            leftValue: left,
            rightValue: true,
            operator: { type: "boolean", operation: "true" },
          },
        ],
        combinator: "and",
      },
    },
    id,
    name,
    type: "n8n-nodes-base.if",
    typeVersion: 2.2,
    position: [x, y],
  };
}

function sticky(name, id, x, y, content, width = 420, height = 220) {
  return {
    parameters: { content, height, width, color: 4 },
    id,
    name,
    type: "n8n-nodes-base.stickyNote",
    typeVersion: 1,
    position: [x, y],
  };
}

function link(map, from, to, outputIndex = 0) {
  if (!map[from]) map[from] = { main: [] };
  while (map[from].main.length <= outputIndex) map[from].main.push([]);
  map[from].main[outputIndex].push({ node: to, type: "main", index: 0 });
}

function linkError(map, from, to) {
  if (!map[from]) map[from] = { main: [] };
  map[from].error = [[{ node: to, type: "main", index: 0 }]];
}

function workflow(name, nodes, connections) {
  return {
    name,
    nodes,
    connections,
    pinData: {},
    active: false,
    settings: { executionOrder: "v1" },
    versionId: "00000000-0000-4000-8000-000000000001",
    meta: {
      templateCredsSetupCompleted: false,
      instanceId: "import-and-map-credentials",
    },
    tags: [],
  };
}

const intelligenceJs = `${coreSource}

const item = $input.first().json;
const body = item.body && (item.body.csv || item.body.reviews) ? item.body : item;
const csv = body.csv || "";
const reviews = Array.isArray(body.reviews) ? body.reviews : null;
if (!csv && !reviews) {
  return [{ json: { error: "missing_csv", response: { error: "POST JSON with a csv string or a reviews array." } } }];
}
const analysis = api.analyzeReviews(reviews || csv, {
  window_weeks: Number(body.window_weeks || 12),
  window_months: Number(body.window_months || 0),
  window_end: body.window_end || "2026-11-23",
  min_fee_reviews: Number(body.min_fee_reviews || 3),
  min_theme_reviews: 2,
});
const carried = {
  analysis,
  llm_base_url: body.llm_base_url || "https://api.groq.com/openai/v1",
  llm_model: body.llm_model || "SET_LLM_MODEL_ID",
  google_doc_id: body.google_doc_id || "REPLACE_GOOGLE_DOC_ID",
  checked_on: body.checked_on || new Date().toISOString().slice(0, 10),
};
const store = $getWorkflowStaticData("global");
store.carried = store.carried || {};
store.carried[$execution.id] = carried;
return [{ json: { ...carried, response: { analysis } } }];
`;

const pulseJs = `${coreSource}

function nodeJson(name) {
  try {
    return $(name).first().json || {};
  } catch (error) {
    return {};
  }
}
const incoming = $input.first().json || {};
const prior = nodeJson("Review intelligence");
const store = $getWorkflowStaticData("global");
const saved = (store.carried && store.carried[$execution.id]) || {};
const analysis = (incoming.analysis && incoming.analysis.fee_issue)
  ? incoming.analysis
  : ((prior.analysis && prior.analysis.fee_issue) ? prior.analysis : saved.analysis);
const item = {
  ...saved,
  ...prior,
  ...incoming,
  analysis,
  checked_on: incoming.checked_on || prior.checked_on || saved.checked_on,
  google_doc_id: incoming.google_doc_id || prior.google_doc_id || saved.google_doc_id,
};
if (!analysis || !analysis.fee_issue) {
  return [{ json: { error: "missing_analysis", response: { error: "Review intelligence did not produce an analysis object." } } }];
}
const deterministic = api.buildPulse(analysis);
let pulse = deterministic;
let llmStatus = "not_used";
const content = item.llm_raw && item.llm_raw.choices && item.llm_raw.choices[0] && item.llm_raw.choices[0].message
  ? item.llm_raw.choices[0].message.content
  : "";
if (content) {
  try {
    const parsed = JSON.parse(content);
    const candidate = String(parsed.pulse_markdown || "");
    const quotesOk = (analysis.customer_quotes || []).every((quote) => candidate.includes(quote.quote));
    const words = api.wordCount(candidate.replace(/[#>*_\`-]/g, " "));
    const allowedRates = new Set((deterministic.markdown.match(/\\d+(?:\\.\\d+)?%/g) || []));
    (analysis.customer_quotes || []).forEach((quote) => {
      (quote.quote.match(/\\d+(?:\\.\\d+)?%/g) || []).forEach((rate) => allowedRates.add(rate));
    });
    const candidateRates = candidate.match(/\\d+(?:\\.\\d+)?%/g) || [];
    const rateOk = candidateRates.every((rate) => allowedRates.has(rate));
    if (quotesOk && words <= 250 && words > 40 && rateOk && (parsed.actions || []).length === 3) {
      pulse = { markdown: candidate, word_count: words, actions: parsed.actions };
      llmStatus = "accepted";
    } else {
      llmStatus = "discarded_failed_evidence_guard";
    }
  } catch (error) {
    llmStatus = "discarded_invalid_json";
  }
} else {
  llmStatus = "deterministic_fallback";
}
store.carried = store.carried || {};
store.carried[$execution.id] = {
  analysis,
  pulse,
  checked_on: item.checked_on || new Date().toISOString().slice(0, 10),
  google_doc_id: item.google_doc_id,
  llm_status: llmStatus,
};
return [{ json: { ...item, analysis, pulse, llm_status: llmStatus } }];
`;

const explainerJs = `${coreSource}

function nodeJson(name) {
  try {
    return $(name).first().json || {};
  } catch (error) {
    return {};
  }
}
function asText(value) {
  if (!value || value.error) return "";
  if (typeof value === "string") return value;
  if (value.data && typeof value.data === "string") return value.data;
  try { return JSON.stringify(value); } catch (error) { return ""; }
}
const incoming = $input.first().json || {};
const carried = nodeJson("Weekly pulse");
const prior = nodeJson("Review intelligence");
const sebiItem = nodeJson("Fetch SEBI regulation PDF");
const store = $getWorkflowStaticData("global");
const saved = (store.carried && store.carried[$execution.id]) || {};
let analysis = (incoming.analysis && incoming.analysis.fee_issue)
  ? incoming.analysis
  : ((carried.analysis && carried.analysis.fee_issue)
    ? carried.analysis
    : ((prior.analysis && prior.analysis.fee_issue) ? prior.analysis : saved.analysis));
let pulse = incoming.pulse || carried.pulse || saved.pulse;
if (analysis && analysis.fee_issue && !pulse) pulse = api.buildPulse(analysis);
const checkedOn = incoming.checked_on || carried.checked_on || saved.checked_on || prior.checked_on || new Date().toISOString().slice(0, 10);
const item = {
  analysis,
  pulse,
  checked_on: checkedOn,
  google_doc_id: incoming.google_doc_id || carried.google_doc_id || saved.google_doc_id || prior.google_doc_id,
  llm_status: incoming.llm_status || carried.llm_status || saved.llm_status,
};
if (!item.analysis || !item.analysis.fee_issue || !item.pulse) {
  return [{ json: { error: "missing_analysis", response: { error: "Review intelligence did not produce an analysis object." } } }];
}
const fetchErrors = [];
if (sebiItem.error) fetchErrors.push("SEBI fetch failed: " + (sebiItem.error.message || "request failed"));
if (incoming.error) fetchErrors.push("AMFI fetch failed: " + (incoming.error.message || "request failed"));
const extracts = {
  sebi: asText(sebiItem.sebi_body || (!sebiItem.error ? sebiItem.data : "")),
  amfi: asText(incoming.amfi_body || (!incoming.error ? incoming.data : "")),
};
const explainer = api.buildExplainer(item.analysis, extracts, checkedOn);
if (fetchErrors.length) {
  explainer.verified = false;
  explainer.bullets = [];
  explainer.publication_status = "withheld_source_fetch_failed";
  explainer.source_check = explainer.source_check || {};
  explainer.source_check.verified = false;
  explainer.source_check.fetch_errors = fetchErrors;
  explainer.source_check.gap = fetchErrors.join(" ");
  explainer.markdown = [
    "**Fee/Charge:** " + (item.analysis.fee_issue.fee_name || "Not identified"),
    "",
    "**Why customers are confused:** " + (item.analysis.fee_issue.customer_confusion || ""),
    "",
    "**Standardized explanation:**",
    "- Fee guidance is not verified. An official page was not retrieved on this run, so the bullets are withheld.",
    "",
    "**Official sources:**",
    "- Source 1: SEBI (Mutual Funds) Regulations, 2026 — https://www.sebi.gov.in/sebi_data/attachdocs/oct-2026/1792659909505.pdf",
    "- Source 2: AMFI — Total Expense Ratio (TER) of Mutual Fund Schemes — https://www.amfiindia.com/ter-of-mf-schemes",
    "",
    "**Last checked:** " + checkedOn,
    "",
    "**Publication status:** Not verified. " + fetchErrors.join(" "),
  ].join("\\n");
}
const validation = api.validatePackage(item.analysis, item.pulse, explainer);
const notes = api.buildNotesEntry(item.analysis, item.pulse, explainer, new Date().toISOString());
const draft = api.buildGmailDraft(item.analysis, item.pulse, explainer, notes.date);
const executionId = $execution.id;
const token = executionId + "-" + Date.now().toString(36);
const expires = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
const contentHash = executionId + ":" + item.pulse.word_count + ":" + (explainer.bullets || []).length + ":" + item.analysis.fee_issue.review_count;
const pending = $getWorkflowStaticData("global");
pending.packages = pending.packages || {};
pending.packages[executionId] = {
  approval_token: token,
  execution_id: executionId,
  expires_at: expires,
  validation,
  content_hash: contentHash,
  notes,
  draft,
  google_doc_id: item.google_doc_id,
  explainer_verified: explainer.verified,
};
const response = {
  analysis: item.analysis,
  weekly_product_pulse_markdown: item.pulse.markdown,
  fee_explainer_markdown: explainer.markdown,
  official_sources: explainer.sources,
  validation,
  approval: {
    execution_id: executionId,
    approval_token: token,
    expires_at: expires,
    how_to_decide: "Open the waiting execution and submit the form. Decision must be APPROVE or REJECT. The token and execution reference must match this payload. REJECT, a missing form, a wrong token, or an expiry writes nothing.",
  },
  llm_status: item.llm_status,
  integration_note: "Google Docs and Gmail nodes below are native n8n nodes. They are not MCP calls. An optional MCP branch is included only when integration_mode is mcp.",
};
return [{ json: { ...item, explainer, validation, notes, draft, response, content_hash: contentHash, execution_id: executionId } }];
`;

const evaluateJs = `
const form = $input.first().json;
const executionId = $execution.id;
const store = $getWorkflowStaticData("global");
const expected = (store.packages && store.packages[executionId]) || null;
const submitted = {
  decision: form.Decision || form.decision || "",
  approval_token: form["Approval token"] || form.approval_token || "",
  execution_reference: form["Execution reference"] || form.execution_reference || "",
};
let decision;
if (!expected) {
  decision = { allow_writes: false, reason: "missing_approval" };
} else if (!submitted.decision) {
  decision = { allow_writes: false, reason: "missing_approval" };
} else if (String(submitted.decision).toUpperCase() !== "APPROVE") {
  decision = { allow_writes: false, reason: "rejected" };
} else if (submitted.approval_token !== expected.approval_token) {
  decision = { allow_writes: false, reason: "token_mismatch" };
} else if (submitted.execution_reference !== expected.execution_id) {
  decision = { allow_writes: false, reason: "execution_mismatch" };
} else if (Date.now() > new Date(expected.expires_at).getTime()) {
  decision = { allow_writes: false, reason: "expired" };
} else if (!expected.validation || expected.validation.ok !== true) {
  decision = { allow_writes: false, reason: "validation_failed" };
} else {
  decision = { allow_writes: true, reason: "approved" };
}
return [{ json: { ...decision, expected, submitted, execution_id: executionId } }];
`;

const planJs = `
const item = $input.first().json;
const store = $getWorkflowStaticData("global");
store.writes = store.writes || {};
const hash = item.expected.content_hash;
const previous = store.writes[hash] || {};
const doDocs = !(previous.docs && previous.docs.status === "success");
const doGmail = !(previous.gmail && previous.gmail.status === "success");
return [{
  json: {
    ...item,
    do_docs: doDocs,
    do_gmail: doGmail,
    duplicate: !doDocs && !doGmail,
    google_doc_id: item.expected.google_doc_id,
    doc_append_text: "\\n\\n---\\n" + JSON.stringify(item.expected.notes, null, 2) + "\\n",
    gmail_subject: item.expected.draft.subject,
    gmail_body: item.expected.draft.body,
  },
}];
`;

const markDocsJs = `
const item = $input.first().json;
const store = $getWorkflowStaticData("global");
const hash = item.content_hash || (item.expected && item.expected.content_hash);
store.writes = store.writes || {};
store.writes[hash] = store.writes[hash] || {};
const failed = item.error || item.errorMessage;
store.writes[hash].docs = failed
  ? { status: "failed", at: new Date().toISOString(), error: String(failed), sent: false }
  : { status: "success", at: new Date().toISOString(), sent: false };
return [{ json: { ...item, docs_status: store.writes[hash].docs, do_gmail: item.do_gmail } }];
`;

const markGmailJs = `
const item = $input.first().json;
const store = $getWorkflowStaticData("global");
const hash = item.content_hash || (item.expected && item.expected.content_hash);
store.writes = store.writes || {};
store.writes[hash] = store.writes[hash] || {};
const failed = item.error || item.errorMessage;
const sent = item.sent === true || (item.json && item.json.sent === true);
if (sent) {
  store.writes[hash].gmail = { status: "blocked", at: new Date().toISOString(), sent: true, error: "A send result was refused." };
} else if (failed) {
  store.writes[hash].gmail = { status: "failed", at: new Date().toISOString(), sent: false, error: String(failed) };
} else {
  store.writes[hash].gmail = { status: "success", at: new Date().toISOString(), sent: false, draft_id: item.id || item.messageId || "" };
}
store.log = store.log || [];
store.log.push({ at: new Date().toISOString(), hash, docs: store.writes[hash].docs || null, gmail: store.writes[hash].gmail, duplicate: false });
return [{ json: { execution_log: store.log[store.log.length - 1], external_write: store.writes[hash].gmail.status === "success" || (store.writes[hash].docs && store.writes[hash].docs.status === "success") } }];
`;

const stopJs = `
const item = $input.first().json;
const store = $getWorkflowStaticData("global");
store.log = store.log || [];
const entry = {
  at: new Date().toISOString(),
  execution_id: item.execution_id || $execution.id,
  reason: item.reason || "missing_approval",
  external_write: false,
  docs: null,
  gmail: null,
};
store.log.push(entry);
return [{ json: { execution_log: entry, stopped: true } }];
`;

const llmParameters = {
  method: "POST",
  url: "={{ $json.llm_base_url }}/chat/completions",
  authentication: "genericCredentialType",
  genericAuthType: "httpHeaderAuth",
  sendBody: true,
  specifyBody: "json",
  jsonBody:
    "={{ JSON.stringify({ model: $json.llm_model, temperature: 0, messages: [{ role: 'system', content: 'You may rewrite the weekly pulse. Return JSON {\"pulse_markdown\":\"\",\"actions\":[{},{},{}]}. Keep every customer quote character for character. Do not add review ids, fee rates, or percentages that were not in the quotes.' }, { role: 'user', content: JSON.stringify({ themes: $json.analysis.top_three_themes, quotes: $json.analysis.customer_quotes }) }] }) }}",
  options: { response: { response: { neverError: true, outputPropertyName: "llm_raw" } } },
};

function sourceGet(name, id, x, y, url, field) {
  const node = httpNode(name, id, x, y, {
    method: "GET",
    url,
    options: {
      timeout: 20000,
      response: { response: { neverError: true, responseFormat: "text", outputPropertyName: field } },
    },
  });
  node.retryOnFail = true;
  node.maxTries = 2;
  node.waitBetweenTries = 3000;
  return node;
}

function buildComplete() {
  const nodes = [
    sticky("Note — read this first", "note-1", -80, -20, "## Import note\n\nThis workflow has not been executed in n8n from this repository.\n\nMap credentials after import:\n- HTTP Header Auth named LLM API Key, header Authorization, value Bearer <key>\n- Gmail OAuth2, draft create only\n- Google Docs OAuth2\n\nSet google_doc_id in the webhook JSON.\n\nThe Google nodes are native n8n nodes, not MCP.\n\nIf an HTTP node drops incoming fields, open it and set Options → Put Output in Field to llm_raw, sebi_body, or amfi_body."),
    webhook("Receive review CSV", "wh-complete", "hdfc-mf-feedback", 240, 220),
    code("Review intelligence", "code-intel", 520, 220, intelligenceJs),
    httpNode("Optional LLM narrative", "http-llm", 800, 220, llmParameters, {
      httpHeaderAuth: { id: "REPLACE_LLM_HEADER_AUTH", name: "LLM API Key" },
    }),
    code("Weekly pulse", "code-pulse", 1080, 220, pulseJs),
    sourceGet("Fetch SEBI regulation PDF", "http-sebi", 1360, 120, "https://www.sebi.gov.in/sebi_data/attachdocs/oct-2026/1792659909505.pdf", "sebi_body"),
    sourceGet("Fetch AMFI TER page", "http-amfi", 1360, 340, "https://www.amfiindia.com/ter-of-mf-schemes", "amfi_body"),
    code("Fee explainer and validation", "code-explain", 1640, 220, explainerJs),
    respond("Return package to caller", "respond-1", 1900, 220),
    {
      parameters: {
        resume: "form",
        limitWaitTime: true,
        resumeAmount: 72,
        resumeUnit: "hours",
        formTitle: "Approve the weekly pulse",
        formDescription: "APPROVE appends the internal note and creates a Gmail draft. REJECT stops with no external write. Submit the approval token and execution reference from the webhook response.",
        formFields: {
          values: [
            {
              fieldLabel: "Decision",
              fieldType: "dropdown",
              fieldOptions: { values: [{ option: "APPROVE" }, { option: "REJECT" }] },
              requiredField: true,
            },
            { fieldLabel: "Approval token", fieldType: "text", requiredField: true },
            { fieldLabel: "Execution reference", fieldType: "text", requiredField: true },
          ],
        },
      },
      id: "wait-approval",
      name: "Human approval form",
      type: "n8n-nodes-base.wait",
      typeVersion: 1.1,
      position: [2160, 220],
    },
    code("Evaluate approval", "code-eval", 2420, 220, evaluateJs),
    ifNode("Approved and valid?", "if-approved", 2660, 220, "={{ $json.allow_writes }}"),
    code("Stop without external write", "code-stop", 2920, 420, stopJs),
    code("Plan external writes", "code-plan", 2920, 80, planJs),
    ifNode("Document not yet written?", "if-docs", 3160, 80, "={{ $json.do_docs }}"),
    {
      parameters: {
        operation: "update",
        documentURL: "={{ $json.google_doc_id }}",
        actionsUi: {
          actionFields: [
            {
              action: "insert",
              text: "={{ $json.doc_append_text }}",
              insertSegment: "end",
            },
          ],
        },
      },
      id: "docs-append",
      name: "Append to Google Doc",
      type: "n8n-nodes-base.googleDocs",
      typeVersion: 2,
      position: [3420, 0],
      credentials: { googleDocsOAuth2Api: { id: "REPLACE_GOOGLE_DOCS_CREDENTIAL", name: "Google Docs account" } },
      onError: "continueErrorOutput",
    },
    code("Record document result", "code-docs", 3660, 0, markDocsJs),
    code("Skip document write", "code-skip-docs", 3420, 180, "const item = $input.first().json;\nreturn [{ json: { ...item, docs_status: { status: 'skipped', reason: 'already_appended_or_not_required' } } }];"),
    ifNode("Draft not yet created?", "if-gmail", 3900, 80, "={{ $json.do_gmail }}"),
    {
      parameters: {
        resource: "draft",
        operation: "create",
        subject: "={{ $json.gmail_subject }}",
        emailType: "text",
        message: "={{ $json.gmail_body }}",
        options: {},
      },
      id: "gmail-draft",
      name: "Create Gmail draft",
      type: "n8n-nodes-base.gmail",
      typeVersion: 2.1,
      position: [4160, 0],
      credentials: { gmailOAuth2: { id: "REPLACE_GMAIL_CREDENTIAL", name: "Gmail account" } },
      onError: "continueErrorOutput",
    },
    code("Record draft result", "code-gmail", 4400, 0, markGmailJs),
    code("Skip draft", "code-skip-gmail", 4160, 180, "const item = $input.first().json;\nconst store = $getWorkflowStaticData('global');\nstore.log = store.log || [];\nconst entry = { at: new Date().toISOString(), hash: item.expected && item.expected.content_hash, docs: item.docs_status || null, gmail: { status: 'skipped', sent: false }, duplicate: item.duplicate === true, external_write: false };\nstore.log.push(entry);\nreturn [{ json: { execution_log: entry } }];"),
    sticky("Note — approval gate", "note-2", 2100, -20, "## Approval gate\n\nThe form is a Wait node. Nothing reaches Google Docs or Gmail unless Evaluate approval sets allow_writes and the IF true branch runs.\n\nTimeout after 72 hours uses the second Wait output and is treated as missing approval.\n\nDo not add a recipient. Do not change the Gmail operation from create draft."),
  ];
  const connections = {};
  link(connections, "Receive review CSV", "Review intelligence");
  link(connections, "Review intelligence", "Optional LLM narrative");
  link(connections, "Optional LLM narrative", "Weekly pulse");
  link(connections, "Weekly pulse", "Fetch SEBI regulation PDF");
  link(connections, "Fetch SEBI regulation PDF", "Fetch AMFI TER page");
  link(connections, "Fetch AMFI TER page", "Fee explainer and validation");
  link(connections, "Fee explainer and validation", "Return package to caller");
  link(connections, "Return package to caller", "Human approval form");
  link(connections, "Human approval form", "Evaluate approval", 0);
  link(connections, "Human approval form", "Evaluate approval", 1);
  link(connections, "Evaluate approval", "Approved and valid?");
  link(connections, "Approved and valid?", "Plan external writes", 0);
  link(connections, "Approved and valid?", "Stop without external write", 1);
  link(connections, "Plan external writes", "Document not yet written?");
  link(connections, "Document not yet written?", "Append to Google Doc", 0);
  link(connections, "Document not yet written?", "Skip document write", 1);
  link(connections, "Append to Google Doc", "Record document result");
  linkError(connections, "Append to Google Doc", "Record document result");
  link(connections, "Record document result", "Draft not yet created?");
  link(connections, "Skip document write", "Draft not yet created?");
  link(connections, "Draft not yet created?", "Create Gmail draft", 0);
  link(connections, "Draft not yet created?", "Skip draft", 1);
  link(connections, "Create Gmail draft", "Record draft result");
  linkError(connections, "Create Gmail draft", "Record draft result");
  return workflow("HDFC MF feedback — complete", nodes, connections);
}

function buildIntelligence() {
  const nodes = [
    webhook("Receive review CSV", "wh-intel", "hdfc-mf-review-intelligence", 240, 200),
    code("Review intelligence", "code-intel-only", 560, 200, intelligenceJs),
    respond("Return analysis", "respond-intel", 880, 200),
  ];
  const connections = {};
  link(connections, "Receive review CSV", "Review intelligence");
  link(connections, "Review intelligence", "Return analysis");
  return workflow("HDFC MF feedback — review intelligence", nodes, connections);
}

function buildPulseWorkflow() {
  const nodes = [
    webhook("Receive analysis JSON", "wh-pulse", "hdfc-mf-product-pulse", 200, 200),
    code("Weekly pulse", "code-pulse-only", 480, 200, `${pulseJs}`),
    sourceGet("Fetch SEBI regulation PDF", "http-sebi-2", 760, 80, "https://www.sebi.gov.in/sebi_data/attachdocs/oct-2026/1792659909505.pdf", "sebi_body"),
    sourceGet("Fetch AMFI TER page", "http-amfi-2", 760, 320, "https://www.amfiindia.com/ter-of-mf-schemes", "amfi_body"),
    code("Fee explainer and validation", "code-explain-2", 1040, 200, `${explainerJs}`),
    respond("Return pulse package", "respond-pulse", 1320, 200),
  ];
  const connections = {};
  link(connections, "Receive analysis JSON", "Weekly pulse");
  link(connections, "Weekly pulse", "Fetch SEBI regulation PDF");
  link(connections, "Fetch SEBI regulation PDF", "Fetch AMFI TER page");
  link(connections, "Fetch AMFI TER page", "Fee explainer and validation");
  link(connections, "Fee explainer and validation", "Return pulse package");
  return workflow("HDFC MF feedback — pulse and explainer", nodes, connections);
}

function buildApproval() {
  const nodes = [
    webhook("Receive approved package", "wh-approval", "hdfc-mf-approval", 200, 220),
    code(
      "Store package for this execution",
      "code-store",
      480,
      220,
      `const body = $input.first().json.body || $input.first().json;
const executionId = $execution.id;
if (!body.validation || !body.draft || !body.notes) {
  return [{ json: { response: { error: "POST the package from the pulse workflow: validation, draft, notes, google_doc_id." } } }];
}
const token = executionId + "-" + Date.now().toString(36);
const expires = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
const store = $getWorkflowStaticData("global");
store.packages = store.packages || {};
store.packages[executionId] = {
  approval_token: token,
  execution_id: executionId,
  expires_at: expires,
  validation: body.validation,
  content_hash: body.content_hash || executionId,
  notes: body.notes,
  draft: body.draft,
  google_doc_id: body.google_doc_id || "REPLACE_GOOGLE_DOC_ID",
};
return [{ json: { response: { execution_id: executionId, approval_token: token, expires_at: expires, message: "Submit the form on the waiting execution." }, execution_id: executionId } }];`
    ),
    respond("Return approval challenge", "respond-approval", 740, 220),
    {
      parameters: {
        resume: "form",
        limitWaitTime: true,
        resumeAmount: 72,
        resumeUnit: "hours",
        formTitle: "Approve the weekly pulse",
        formDescription: "APPROVE creates the document append and the Gmail draft. REJECT writes nothing.",
        formFields: {
          values: [
            { fieldLabel: "Decision", fieldType: "dropdown", fieldOptions: { values: [{ option: "APPROVE" }, { option: "REJECT" }] }, requiredField: true },
            { fieldLabel: "Approval token", fieldType: "text", requiredField: true },
            { fieldLabel: "Execution reference", fieldType: "text", requiredField: true },
          ],
        },
      },
      id: "wait-approval-2",
      name: "Human approval form",
      type: "n8n-nodes-base.wait",
      typeVersion: 1.1,
      position: [980, 220],
    },
    code("Evaluate approval", "code-eval-2", 1220, 220, evaluateJs),
    ifNode("Approved and valid?", "if-approved-2", 1460, 220, "={{ $json.allow_writes }}"),
    code("Stop without external write", "code-stop-2", 1700, 400, stopJs),
    code("Plan external writes", "code-plan-2", 1700, 80, planJs),
    ifNode("Document not yet written?", "if-docs-2", 1940, 80, "={{ $json.do_docs }}"),
    {
      parameters: {
        operation: "update",
        documentURL: "={{ $json.google_doc_id }}",
        actionsUi: { actionFields: [{ action: "insert", text: "={{ $json.doc_append_text }}", insertSegment: "end" }] },
      },
      id: "docs-append-2",
      name: "Append to Google Doc",
      type: "n8n-nodes-base.googleDocs",
      typeVersion: 2,
      position: [2180, 0],
      credentials: { googleDocsOAuth2Api: { id: "REPLACE_GOOGLE_DOCS_CREDENTIAL", name: "Google Docs account" } },
      onError: "continueErrorOutput",
    },
    code("Record document result", "code-docs-2", 2420, 0, markDocsJs),
    code("Skip document write", "code-skip-docs-2", 2180, 180, "const item = $input.first().json;\nreturn [{ json: item }];"),
    ifNode("Draft not yet created?", "if-gmail-2", 2660, 80, "={{ $json.do_gmail }}"),
    {
      parameters: { resource: "draft", operation: "create", subject: "={{ $json.gmail_subject }}", emailType: "text", message: "={{ $json.gmail_body }}", options: {} },
      id: "gmail-draft-2",
      name: "Create Gmail draft",
      type: "n8n-nodes-base.gmail",
      typeVersion: 2.1,
      position: [2900, 0],
      credentials: { gmailOAuth2: { id: "REPLACE_GMAIL_CREDENTIAL", name: "Gmail account" } },
      onError: "continueErrorOutput",
    },
    code("Record draft result", "code-gmail-2", 3140, 0, markGmailJs),
    code("Skip draft", "code-skip-gmail-2", 2900, 180, "return [{ json: { execution_log: { external_write: false, gmail: { status: 'skipped', sent: false } } } }];"),
  ];
  const connections = {};
  link(connections, "Receive approved package", "Store package for this execution");
  link(connections, "Store package for this execution", "Return approval challenge");
  link(connections, "Return approval challenge", "Human approval form");
  link(connections, "Human approval form", "Evaluate approval", 0);
  link(connections, "Human approval form", "Evaluate approval", 1);
  link(connections, "Evaluate approval", "Approved and valid?");
  link(connections, "Approved and valid?", "Plan external writes", 0);
  link(connections, "Approved and valid?", "Stop without external write", 1);
  link(connections, "Plan external writes", "Document not yet written?");
  link(connections, "Document not yet written?", "Append to Google Doc", 0);
  link(connections, "Document not yet written?", "Skip document write", 1);
  link(connections, "Append to Google Doc", "Record document result");
  linkError(connections, "Append to Google Doc", "Record document result");
  link(connections, "Record document result", "Draft not yet created?");
  link(connections, "Skip document write", "Draft not yet created?");
  link(connections, "Draft not yet created?", "Create Gmail draft", 0);
  link(connections, "Draft not yet created?", "Skip draft", 1);
  link(connections, "Create Gmail draft", "Record draft result");
  linkError(connections, "Create Gmail draft", "Record draft result");
  return workflow("HDFC MF feedback — approval and native actions", nodes, connections);
}

function buildSimple() {
  const sebiExcerpt = fs.readFileSync(path.join(root, "data", "source_extracts", "sebi_mf_regulations_2026_excerpt.txt"), "utf8");
  const amfiExcerpt = fs.readFileSync(path.join(root, "data", "source_extracts", "amfi_ter_page_excerpt.txt"), "utf8");
  const pricingExcerpt = fs.readFileSync(path.join(root, "data", "source_extracts", "groww_pricing_2026-11-28.txt"), "utf8");
  const helpExcerpt = fs.readFileSync(path.join(root, "data", "source_extracts", "groww_stock_charges_help_2026-11-28.txt"), "utf8");
  const simpleJs = `${coreSource}

const SEBI_EXCERPT = ${JSON.stringify(sebiExcerpt)};
const AMFI_EXCERPT = ${JSON.stringify(amfiExcerpt)};
const PRICING_EXCERPT = ${JSON.stringify(pricingExcerpt)};
const HELP_EXCERPT = ${JSON.stringify(helpExcerpt)};
const CHECKED_ON = "2026-11-28";

const item = $input.first().json || {};
const body = item.body && (item.body.csv || item.body.reviews) ? item.body : item;
const csv = body.csv || "";
const reviews = Array.isArray(body.reviews) ? body.reviews : null;
if (!csv && !reviews) {
  return [{ json: { response: { error: "POST JSON with a csv string or a reviews array." } } }];
}
const analysis = api.analyzeReviews(reviews || csv, {
  window_weeks: Number(body.window_weeks || 12),
  window_months: Number(body.window_months || 0),
  window_end: body.window_end || "2026-11-28",
  min_fee_reviews: Number(body.min_fee_reviews || 3),
  min_theme_reviews: 2,
});
const pulse = api.buildPulse(analysis);
const explainer = api.buildExplainer(analysis, { sebi: SEBI_EXCERPT, amfi: AMFI_EXCERPT, pricing: PRICING_EXCERPT, help: HELP_EXCERPT }, CHECKED_ON);
const validation = api.validatePackage(analysis, pulse, explainer);
const notes = api.buildNotesEntry(analysis, pulse, explainer, new Date().toISOString());
const draft = api.buildGmailDraft(analysis, pulse, explainer, notes.date);
const googleDocId = body.google_doc_id || "";
const pack = {
  google_doc_id: googleDocId,
  doc_append_text: "\\n\\n---\\n" + JSON.stringify(notes, null, 2) + "\\n",
  gmail_subject: draft.subject,
  gmail_body: draft.body,
  validation,
};
const store = $getWorkflowStaticData("global");
store.simple = store.simple || {};
store.simple[$execution.id] = pack;
const response = {
  analysis,
  weekly_product_pulse_markdown: pulse.markdown,
  fee_explainer_markdown: explainer.markdown,
  official_sources: explainer.sources,
  validation,
  notes,
  how_to_approve: "Open form_url. Choose APPROVE to append the Google Doc and create a Gmail draft. Choose REJECT to write nothing. The draft is not sent.",
};
return [{ json: { ...pack, response } }];
`;
  const applyJs = `
const form = $input.first().json || {};
const saved = (($getWorkflowStaticData("global").simple || {})[$execution.id]) || null;
const decision = String(form.Decision || form.decision || "").toUpperCase();
if (!saved) {
  return [{ json: { allow_writes: false, reason: "missing_package" } }];
}
if (decision !== "APPROVE") {
  return [{ json: { allow_writes: false, reason: decision ? "rejected" : "missing_approval" } }];
}
if (!saved.validation || saved.validation.ok !== true) {
  return [{ json: { allow_writes: false, reason: "validation_failed", validation: saved.validation } }];
}
if (!saved.google_doc_id) {
  return [{ json: { allow_writes: false, reason: "missing_google_doc_id" } }];
}
return [{ json: { allow_writes: true, ...saved } }];
`;
  const reloadJs = `
const saved = (($getWorkflowStaticData("global").simple || {})[$execution.id]) || {};
return [{ json: { gmail_subject: saved.gmail_subject, gmail_body: saved.gmail_body, google_doc_id: saved.google_doc_id } }];
`;
  const nodes = [
    sticky("Note — simple weekly workflow", "note-simple", -80, -40, "## Import as a new workflow\n\nWebhook path: hdfc-mf-weekly\n\nMap Google Docs and Gmail after import. Both are native n8n nodes, not MCP.\n\nThe fee note uses the SEBI and AMFI text retrieved on 2026-11-23. This workflow does not fetch those pages again.\n\nOpen form_url from the webhook response. APPROVE writes. REJECT writes nothing."),
    webhook("Receive review CSV", "wh-simple", "hdfc-mf-weekly", 240, 220),
    code("Build the weekly package", "code-simple", 560, 220, simpleJs),
    respond("Return package to caller", "respond-simple", 880, 220),
    {
      parameters: {
        resume: "form",
        limitWaitTime: true,
        resumeAmount: 24,
        resumeUnit: "hours",
        formTitle: "Approve the weekly pulse",
        formDescription: "APPROVE appends the internal note and creates a Gmail draft. REJECT writes nothing. The draft is not sent.",
        formFields: {
          values: [
            {
              fieldLabel: "Decision",
              fieldType: "dropdown",
              fieldOptions: { values: [{ option: "APPROVE" }, { option: "REJECT" }] },
              requiredField: true,
            },
          ],
        },
      },
      id: "wait-simple",
      name: "Approve or reject",
      type: "n8n-nodes-base.wait",
      typeVersion: 1.1,
      position: [1160, 220],
    },
    code("Apply decision", "code-simple-decision", 1440, 220, applyJs),
    ifNode("Approved?", "if-simple", 1680, 220, "={{ $json.allow_writes }}"),
    code("Stop without external write", "code-simple-stop", 1960, 420, "const item = $input.first().json;\nreturn [{ json: { stopped: true, reason: item.reason || 'missing_approval', external_write: false } }];"),
    {
      parameters: {
        operation: "update",
        documentURL: "={{ $json.google_doc_id }}",
        actionsUi: { actionFields: [{ action: "insert", text: "={{ $json.doc_append_text }}", insertSegment: "end" }] },
      },
      id: "docs-simple",
      name: "Append to Google Doc",
      type: "n8n-nodes-base.googleDocs",
      typeVersion: 2,
      position: [1960, 80],
      credentials: { googleDocsOAuth2Api: { id: "REPLACE_GOOGLE_DOCS_CREDENTIAL", name: "Google Docs account" } },
      onError: "continueRegularOutput",
    },
    code("Keep the draft fields", "code-simple-reload", 2240, 80, reloadJs),
    {
      parameters: {
        resource: "draft",
        operation: "create",
        subject: "={{ $json.gmail_subject }}",
        emailType: "text",
        message: "={{ $json.gmail_body }}",
        options: {},
      },
      id: "gmail-simple",
      name: "Create Gmail draft",
      type: "n8n-nodes-base.gmail",
      typeVersion: 2.1,
      position: [2520, 80],
      credentials: { gmailOAuth2: { id: "REPLACE_GMAIL_CREDENTIAL", name: "Gmail account" } },
      onError: "continueRegularOutput",
    },
  ];
  const connections = {};
  link(connections, "Receive review CSV", "Build the weekly package");
  link(connections, "Build the weekly package", "Return package to caller");
  link(connections, "Return package to caller", "Approve or reject");
  link(connections, "Approve or reject", "Apply decision", 0);
  link(connections, "Approve or reject", "Apply decision", 1);
  link(connections, "Apply decision", "Approved?");
  link(connections, "Approved?", "Append to Google Doc", 0);
  link(connections, "Approved?", "Stop without external write", 1);
  link(connections, "Append to Google Doc", "Keep the draft fields");
  link(connections, "Keep the draft fields", "Create Gmail draft");
  return workflow("HDFC MF weekly — simple", nodes, connections);
}

const outDir = path.join(root, "workflows");
fs.mkdirSync(outDir, { recursive: true });
const files = {
  "complete_workflow.json": buildComplete(),
  "review_intelligence.json": buildIntelligence(),
  "product_pulse_generation.json": buildPulseWorkflow(),
  "approval_and_mcp_actions.json": buildApproval(),
  "simple_workflow.json": buildSimple(),
};
Object.entries(files).forEach(([name, value]) => {
  fs.writeFileSync(path.join(outDir, name), JSON.stringify(value, null, 2));
  console.log(name, value.nodes.length);
});
