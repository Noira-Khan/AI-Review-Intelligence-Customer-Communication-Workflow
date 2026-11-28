"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const core = require("./analysis_core");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

const failures = [];
function check(name, fn) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

const forumCsv = read("data/fixtures/forum_reviews_2026-11-23.csv");
const sampleCsv = forumCsv;
const extracts = {
  sebi: read("data/source_extracts/sebi_mf_regulations_2026_excerpt.txt"),
  amfi: read("data/source_extracts/amfi_ter_page_excerpt.txt"),
};
const options = { window_weeks: 12, window_end: "2026-11-23", min_fee_reviews: 3, min_theme_reviews: 2 };

check("valid CSV is analyzed and the fee is the expense ratio", () => {
  const analysis = core.analyzeReviews(sampleCsv, options);
  assert.strictEqual(analysis.total_reviews_analyzed, 19);
  assert.ok(analysis.themes.length <= 5);
  assert.strictEqual(analysis.fee_issue.identified, true);
  assert.ok(/expense ratio/i.test(analysis.fee_issue.fee_name));
  assert.ok(analysis.fee_issue.review_count >= 3);
  assert.strictEqual(analysis.customer_quotes.length, 3);
  analysis.customer_quotes.forEach((quote) => {
    assert.ok(sampleCsv.includes(quote.quote), quote.review_id);
  });
  assert.ok(!analysis.fee_issue.supporting_review_ids.includes("RV-RQQ-01"));
  assert.ok(analysis.excluded_reviews.some((row) => row.review_id === "RV-RQQ-01" && row.reason === "outside_analysis_window"));
  assert.ok(analysis.single_review_signals.some((signal) => /exit load/i.test(signal.signal)));
});

check("duplicate review ids are excluded", () => {
  const analysis = core.analyzeReviews(sampleCsv, options);
  const duplicates = analysis.excluded_reviews.filter((row) => row.reason === "duplicate_review");
  assert.ok(duplicates.some((row) => row.review_id === "RV-WF3-01"));
  const ids = analysis.themes.flatMap((theme) => theme.supporting_review_ids);
  assert.strictEqual(ids.filter((id) => id === "RV-WF3-01").length, 1);
});

check("missing text, bad dates, bad ratings, and short text are excluded", () => {
  const normalized = core.normalizeReviews(read("data/fixtures/invalid_rows.csv"), options);
  const reasons = normalized.excluded.map((row) => row.reason);
  ["invalid_date", "missing_review_text", "rating_out_of_range", "review_text_too_short", "duplicate_review"].forEach((reason) => {
    assert.ok(reasons.includes(reason), reason);
  });
  assert.ok(normalized.reviews.some((row) => row.review_id === "RV-DUP-01"));
  const phoneReview = normalized.reviews.find((row) => row.review_id === "RV-BAD-03");
  assert.ok(phoneReview);
  assert.ok(phoneReview.review_text.includes("[redacted-phone]"));
  assert.ok(!phoneReview.review_text.includes("9876543210"));
});

check("six theme groups stay capped at five", () => {
  const analysis = core.analyzeReviews(read("data/fixtures/six_theme_synthetic.csv"), options);
  assert.strictEqual(analysis.themes.length, 5);
  assert.ok(analysis.themes.some((theme) => theme.theme_id === "other"));
});

check("a single exit-load mention does not become the fee", () => {
  const analysis = core.analyzeReviews(read("data/fixtures/no_fee_reviews.csv"), options);
  assert.strictEqual(analysis.fee_issue.identified, false);
  assert.strictEqual(analysis.fee_issue.confidence, "insufficient");
  const explainer = core.buildExplainer(analysis, extracts, "2026-11-23");
  assert.strictEqual(explainer.verified, false);
  assert.strictEqual(explainer.bullets.length, 0);
  assert.strictEqual(explainer.publication_status, "withheld_insufficient_review_evidence");
});

check("missing official source text blocks verified fee guidance", () => {
  const analysis = core.analyzeReviews(sampleCsv, options);
  const explainer = core.buildExplainer(analysis, { sebi: "page unavailable", amfi: "" }, "2026-11-23");
  assert.strictEqual(explainer.verified, false);
  assert.strictEqual(explainer.bullets.length, 0);
  assert.strictEqual(explainer.publication_status, "withheld_sources_not_confirmed");
});

check("sample pulse, explainer, and validation pass", () => {
  const analysis = core.analyzeReviews(sampleCsv, options);
  const pulse = core.buildPulse(analysis);
  const explainer = core.buildExplainer(analysis, extracts, "2026-11-23");
  const validation = core.validatePackage(analysis, pulse, explainer);
  assert.ok(pulse.word_count <= 250, String(pulse.word_count));
  assert.strictEqual(pulse.actions.length, 3);
  assert.strictEqual(explainer.bullets.length, 6);
  assert.strictEqual(explainer.sources.length, 2);
  assert.strictEqual(explainer.last_checked, "2026-11-23");
  assert.strictEqual(validation.ok, true);
  assert.ok(!/hdfc flexi cap fund is \d/i.test(explainer.bullets.join(" ")));
});

function packageFor(now) {
  const analysis = core.analyzeReviews(sampleCsv, options);
  const pulse = core.buildPulse(analysis);
  const explainer = core.buildExplainer(analysis, extracts, "2026-11-23");
  const validation = core.validatePackage(analysis, pulse, explainer);
  return {
    approval_token: "token-1",
    execution_id: "exec-1",
    expires_at: "2026-11-26T00:00:00.000Z",
    validation,
    content_hash: "hash-1",
    now,
  };
}

check("approval is required before a write plan is allowed", () => {
  const expected = packageFor("2026-11-23T12:00:00.000Z");
  assert.strictEqual(core.evaluateApproval(null, expected, expected.now).reason, "missing_approval");
  assert.strictEqual(core.evaluateApproval({ decision: "REJECT", approval_token: "token-1", execution_reference: "exec-1" }, expected, expected.now).reason, "rejected");
  assert.strictEqual(core.evaluateApproval({ decision: "APPROVE", approval_token: "wrong", execution_reference: "exec-1" }, expected, expected.now).reason, "token_mismatch");
  assert.strictEqual(core.evaluateApproval({ decision: "APPROVE", approval_token: "token-1", execution_reference: "other" }, expected, expected.now).reason, "execution_mismatch");
  assert.strictEqual(core.evaluateApproval({ decision: "APPROVE", approval_token: "token-1", execution_reference: "exec-1" }, expected, "2026-11-27T00:00:00.000Z").reason, "expired");
  const broken = { ...expected, validation: { ok: false } };
  assert.strictEqual(core.evaluateApproval({ decision: "APPROVE", approval_token: "token-1", execution_reference: "exec-1" }, broken, expected.now).reason, "validation_failed");
  assert.strictEqual(core.evaluateApproval({ decision: "APPROVE", approval_token: "token-1", execution_reference: "exec-1" }, expected, expected.now).allow_writes, true);
});

check("retries do not repeat a successful write, and a failed draft can be retried", () => {
  let store = {};
  let plan = core.planWrites(store, "hash-1");
  assert.strictEqual(plan.do_docs, true);
  assert.strictEqual(plan.do_gmail, true);
  store = core.applyWriteResult(store, "hash-1", "docs", { status: "success", at: "2026-11-23T12:00:00.000Z" });
  store = core.applyWriteResult(store, "hash-1", "gmail", { status: "failed", sent: false, error: "gmail unavailable" });
  plan = core.planWrites(store, "hash-1");
  assert.strictEqual(plan.do_docs, false);
  assert.strictEqual(plan.do_gmail, true);
  assert.strictEqual(store["hash-1"].gmail.sent, false);
  store = core.applyWriteResult(store, "hash-1", "gmail", { status: "success", sent: false, draft_id: "draft-1" });
  plan = core.planWrites(store, "hash-1");
  assert.strictEqual(plan.duplicate, true);
  assert.strictEqual(plan.do_docs, false);
  assert.strictEqual(plan.do_gmail, false);
});

check("document failure stays retryable and does not mark success", () => {
  let store = {};
  store = core.applyWriteResult(store, "hash-2", "docs", { status: "failed", error: "docs unavailable" });
  const plan = core.planWrites(store, "hash-2");
  assert.strictEqual(plan.do_docs, true);
  assert.strictEqual(plan.duplicate, false);
});

check("Play Store reviews identify brokerage, not the expense ratio", () => {
  const playCsv = read("data/sample_reviews.csv");
  const playOptions = { window_weeks: 12, window_end: "2026-11-28", min_fee_reviews: 3, min_theme_reviews: 2 };
  const analysis = core.analyzeReviews(playCsv, playOptions);
  assert.ok(analysis.total_reviews_analyzed > 1000);
  assert.ok(analysis.themes.length <= 5);
  assert.strictEqual(analysis.customer_quotes.length, 3);
  assert.ok(/brokerage/i.test(analysis.fee_issue.fee_name));
  assert.ok(analysis.fee_issue.review_count >= 3);
  analysis.customer_quotes.forEach((quote) => {
    assert.ok(playCsv.includes(quote.quote), quote.review_id);
  });
  const extracts = {
    pricing: read("data/source_extracts/groww_pricing_2026-11-28.txt"),
    help: read("data/source_extracts/groww_stock_charges_help_2026-11-28.txt"),
  };
  const pulse = core.buildPulse(analysis);
  const explainer = core.buildExplainer(analysis, extracts, "2026-11-28");
  const validation = core.validatePackage(analysis, pulse, explainer);
  assert.ok(pulse.word_count <= 250, String(pulse.word_count));
  assert.strictEqual(explainer.bullets.length, 6);
  assert.strictEqual(explainer.verified, true);
  assert.strictEqual(validation.ok, true);
});

check("importable workflow keeps writes behind the approval branch", () => {
  const workflow = JSON.parse(read("workflows/complete_workflow.json"));
  const names = workflow.nodes.map((node) => node.name);
  ["Receive review CSV", "Review intelligence", "Weekly pulse", "Fee explainer and validation", "Human approval form", "Evaluate approval", "Approved and valid?", "Append to Google Doc", "Create Gmail draft", "Stop without external write"].forEach((name) => {
    assert.ok(names.includes(name), name);
  });
  const gmail = workflow.nodes.find((node) => node.name === "Create Gmail draft");
  assert.strictEqual(gmail.parameters.resource, "draft");
  assert.strictEqual(gmail.parameters.operation, "create");
  assert.ok(!JSON.stringify(gmail.parameters).match(/"operation"\s*:\s*"send"/));
  function reaches(start, outputIndex) {
    const found = new Set();
    const first = (((workflow.connections[start] || {}).main || [])[outputIndex] || []).map((link) => link.node);
    const stack = [...first];
    while (stack.length) {
      const name = stack.pop();
      if (found.has(name)) continue;
      found.add(name);
      const main = ((workflow.connections[name] || {}).main || []).flat().map((link) => link.node);
      const errors = ((workflow.connections[name] || {}).error || []).flat().map((link) => link.node);
      stack.push(...main, ...errors);
    }
    return found;
  }
  const approved = reaches("Approved and valid?", 0);
  const rejected = reaches("Approved and valid?", 1);
  assert.ok(approved.has("Append to Google Doc"));
  assert.ok(approved.has("Create Gmail draft"));
  assert.ok(!rejected.has("Append to Google Doc"));
  assert.ok(!rejected.has("Create Gmail draft"));
});

const evidence = [];
function record(title, body) {
  evidence.push(`## ${title}\n\n${body}\n`);
}

if (failures.length) {
  console.error(`\n${failures.length} failed`);
  process.exit(1);
}

const analysis = core.analyzeReviews(sampleCsv, options);
record("How to read this file", "These checks were run locally with `node scripts/run_tests.js` on 2026-11-23. They simulate the workflow rules. They are not an execution of the imported n8n workflow, and they did not call Google Docs, Gmail, or an MCP server.");
record("Valid CSV", `${analysis.total_reviews_analyzed} reviews stayed inside 2026-08-31 to 2026-11-23. Fee: ${analysis.fee_issue.fee_name}. Supporting reviews: ${analysis.fee_issue.review_count}.`);
record("Duplicate, invalid, cap, no-fee, sources, approval, retry", "The assertions above passed for duplicate exclusion, missing text, the five-theme cap, insufficient fee evidence, withheld guidance when source text is missing, rejected and missing approval, expired and mismatched tokens, duplicate-write prevention, Gmail failure without sending, and document failure that remains retryable.");
fs.mkdirSync(path.join(root, "outputs"), { recursive: true });
fs.writeFileSync(path.join(root, "outputs", "test_evidence.md"), `# Testing evidence\n\nSimulated local test run. Not an n8n execution.\n\n${evidence.join("\n")}`);
console.log("\nAll local scenario checks passed.");
