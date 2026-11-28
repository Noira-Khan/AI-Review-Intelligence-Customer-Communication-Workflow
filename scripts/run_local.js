"use strict";

const fs = require("fs");
const path = require("path");
const core = require("./analysis_core");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

function runSample() {
  const csv = read("data/sample_reviews.csv");
  const extracts = {
    sebi: read("data/source_extracts/sebi_mf_regulations_2026_excerpt.txt"),
    amfi: read("data/source_extracts/amfi_ter_page_excerpt.txt"),
    pricing: read("data/source_extracts/groww_pricing_2026-11-28.txt"),
    help: read("data/source_extracts/groww_stock_charges_help_2026-11-28.txt"),
  };
  const checkedOn = "2026-11-28";
  const analysis = core.analyzeReviews(csv, { window_weeks: 12, window_end: "2026-11-28", min_fee_reviews: 3, min_theme_reviews: 2 });
  const pulse = core.buildPulse(analysis);
  const explainer = core.buildExplainer(analysis, extracts, checkedOn);
  const validation = core.validatePackage(analysis, pulse, explainer);
  const executedAt = "2026-11-28T12:00:00.000Z";
  const notes = core.buildNotesEntry(analysis, pulse, explainer, executedAt);
  const draft = core.buildGmailDraft(analysis, pulse, explainer, "2026-11-28");
  const analysisPublic = { ...analysis };
  return { analysis: analysisPublic, pulse, explainer, validation, notes, draft };
}

function writeOutputs() {
  const result = runSample();
  const outDir = path.join(root, "outputs");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "sample_analysis.json"), JSON.stringify(result.analysis, null, 2));
  fs.writeFileSync(path.join(outDir, "weekly_product_pulse.md"), result.pulse.markdown + "\n");
  fs.writeFileSync(path.join(outDir, "fee_explainer.md"), result.explainer.markdown + "\n");
  fs.writeFileSync(path.join(outDir, "notes_entry.json"), JSON.stringify(result.notes, null, 2));
  fs.writeFileSync(path.join(outDir, "gmail_draft.md"), `Subject: ${result.draft.subject}\nTo: (left blank — draft only, do not send)\n\n${result.draft.body}\n`);
  fs.writeFileSync(
    path.join(outDir, "validation.json"),
    JSON.stringify({ validation: result.validation, pulse_word_count: result.pulse.word_count, simulated: true }, null, 2)
  );
  return result;
}

if (require.main === module) {
  const result = writeOutputs();
  console.log(
    JSON.stringify(
      {
        analyzed: result.analysis.total_reviews_analyzed,
        themes: result.analysis.themes.map((theme) => ({ name: theme.theme_name, count: theme.review_count })),
        fee: result.analysis.fee_issue.fee_name,
        fee_count: result.analysis.fee_issue.review_count,
        words: result.pulse.word_count,
        validation: result.validation,
      },
      null,
      2
    )
  );
}

module.exports = { runSample, writeOutputs };
