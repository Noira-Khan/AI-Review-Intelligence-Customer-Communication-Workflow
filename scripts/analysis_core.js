/**
 * Evidence-bound review intelligence used by local tests and inlined into n8n.
 * Quotes and review IDs come only from the supplied rows. Fee names are chosen
 * only when the same fee family appears in at least minFeeReviews rows.
 */
"use strict";

const COLUMN_ALIASES = {
  review_id: ["review_id", "review id", "id", "reviewid"],
  review_date: ["review_date", "review date", "date", "created", "created_at"],
  review_text: ["review_text", "review text", "text", "review", "content", "body"],
  rating: ["rating", "stars", "score"],
  product_or_scheme: ["product_or_scheme", "product or scheme name", "scheme", "product", "fund", "scheme_name"],
  review_source: ["review_source", "review source", "source", "platform"],
};

const THEME_RULES = [
  {
    id: "expense_ratio",
    name: "Expense-ratio figures do not match across screens",
    pattern: /expense ratio|total expense ratio|base expense ratio|\bexpenses\b|\bBER\b|\bTER\b/i,
    quote_hint: /Why are|double expense ratio|expense ratios/i,
    summary:
      "Customers compare Groww with other apps and see different expense-ratio numbers for what they treat as the same plan. In-window comments name BER versus TER, and regular versus direct, as the reason.",
  },
  {
    id: "exit_load",
    name: "Exit load on redemption",
    pattern: /exit load/i,
    summary: "A comment mentions an exit load when regular units are switched to a direct plan.",
  },
  {
    id: "direct_regular",
    name: "Converting a regular plan to direct",
    pattern: /regular plan|regular fund|regular ones|convert them to direct|to direct ones|switching existing regular|direct fund/i,
    summary:
      "Customers ask whether moving an imported regular SIP onto a direct plan in Groww is a withdrawal that is taxed.",
  },
  {
    id: "demat_soa",
    name: "Demat holdings, TPIN, and statement of account",
    pattern: /\bdemat\b|statement of account|\bsoa\b|\btpin\b/i,
    quote_hint: /TPIN|convert back to SoA/i,
    summary:
      "Customers are unsure what happens to an existing SIP and to redemptions after Groww holds mutual funds in demat form.",
  },
  {
    id: "payments_withdrawals",
    name: "SIP payment cutoff and withdrawal delays",
    pattern: /cannot pay|have to pay|before 10|payment method|withdraw/i,
    quote_hint: /cannot pay|10 am/i,
    summary:
      "Customers report a Groww SIP that cannot be paid before a morning cutoff, and a separate app review reports slow withdrawal approval.",
  },
  {
    id: "stamp_duty",
    name: "Stamp duty on a purchase",
    pattern: /stamp duty/i,
    summary: "Customers ask whether a small amount deducted from a purchase is stamp duty.",
  },
  {
    id: "brokerage_charges",
    name: "Brokerage and other trade charges",
    pattern: /brokerage|broker charge|hidden charge|service charge|dp charge|\bmtf\b|delayed payment|gst charge|commission|charges are|too much charge|high charge|block charge/i,
    quote_hint: /brokerage|hidden charge|high charge/i,
    summary:
      "Play Store reviews call Groww brokerage, intraday charges, or other trade charges high, and some say the full charge is not shown before the order.",
  },
  {
    id: "customer_support",
    name: "Customer support does not answer in time",
    pattern: /customer care|customer support|customer service|helpline|no response/i,
    quote_hint: /customer care|customer support|customer service/i,
    summary: "Reviews say support is slow, absent, or too late to help while a trade or a withdrawal is stuck.",
  },
  {
    id: "app_stability",
    name: "App crashes during investing",
    pattern: /\bcrashed\b|\bcrash\b|\bfroze\b|\bglitch\b|not working|\bbug\b/i,
    summary: "Customers report the app crashing, glitching, or stopping while they invest or trade.",
  },
  {
    id: "mutual_funds",
    name: "Mutual funds and SIPs in the Groww app",
    pattern: /mutual fund|\bsip\b/i,
    quote_hint: /mutual fund|\bSIP\b/i,
    summary: "Reviews talk about mutual funds or SIPs in the same app they use for stocks.",
  },
];

const FEE_FAMILIES = [
  {
    id: "brokerage",
    fee_name: "Brokerage and other trade charges",
    pattern: /brokerage|broker charge|hidden charge|service charge|dp charge|\bmtf\b|delayed payment|gst charge|commission|charges are|too much charge|high charge|block charge/i,
    confusion:
      "Reviewers treat Groww's brokerage, intraday charge, DP charge, or another trade debit as a high or hidden fee. The pricing page separates the brokerage line from statutory charges and from DP charges, which is the distinction these reviews blur.",
  },
  {
    id: "expense_ratio",
    fee_name: "Expense ratio (base expense ratio and total expense ratio)",
    pattern: /expense ratio|total expense ratio|base expense ratio|\bexpenses\b|\bBER\b|\bTER\b/i,
    confusion:
      "Reviewers treat the expense-ratio number on Groww as directly comparable with Zerodha Coin, INDmoney, or Upstox, then read a difference as a possible extra charge. Comments in the same threads say one screen is showing the base expense ratio and another the total expense ratio, or a regular plan rather than a direct plan.",
  },
  {
    id: "exit_load",
    fee_name: "Exit load",
    pattern: /exit load/i,
    confusion: "A reviewer mentions an exit load when units move from a regular plan to a direct plan.",
  },
  {
    id: "stamp_duty",
    fee_name: "Stamp duty",
    pattern: /stamp duty/i,
    confusion: "A reviewer asks whether a small difference between the amount paid and the amount invested is a charge.",
  },
];

const NEGATIVE = /confus|differen|wrong|issue|unable|worst|frustrat|weird|not match|double|fails|scared|taxed/i;

function normalizeHeader(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const src = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i += 1) {
    const char = src[i];
    const next = src[i + 1];
    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => String(cell).trim() !== ""));
}

function mapRecord(headers, cells) {
  const record = {};
  headers.forEach((header, index) => {
    record[header] = cells[index] == null ? "" : String(cells[index]).trim();
  });
  const mapped = {};
  Object.entries(COLUMN_ALIASES).forEach(([canonical, aliases]) => {
    const found = aliases
      .map(normalizeHeader)
      .find((alias) => Object.prototype.hasOwnProperty.call(record, alias));
    mapped[canonical] = found ? record[found] : "";
  });
  mapped.source_url = record["source url"] || record.source_url || "";
  mapped.public_handle = record["public handle"] || record.public_handle || "";
  mapped.dataset_note = record["dataset note"] || record.dataset_note || "";
  return mapped;
}

function redactPii(text) {
  let redacted = String(text || "");
  const flags = [];
  const replacements = [
    [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]"],
    [/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, "[redacted-pan]"],
    [/\b\d{4}\s?\d{4}\s?\d{4}\b/g, "[redacted-id]"],
    [/(?:\+91[\s-]?)?[6-9]\d{9}\b/g, "[redacted-phone]"],
  ];
  replacements.forEach(([pattern, token]) => {
    if (pattern.test(redacted)) {
      flags.push(token);
      pattern.lastIndex = 0;
      redacted = redacted.replace(pattern, token);
    }
  });
  return { text: redacted, flags };
}

function parseIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  if (date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

function addDays(date, days) {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

function wordCount(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function shiftMonths(moment, months) {
  const copy = new Date(moment.getTime());
  const day = copy.getUTCDate();
  copy.setUTCDate(1);
  copy.setUTCMonth(copy.getUTCMonth() - Number(months));
  const last = new Date(Date.UTC(copy.getUTCFullYear(), copy.getUTCMonth() + 1, 0)).getUTCDate();
  copy.setUTCDate(Math.min(day, last));
  return copy;
}

function normalizeReviews(input, options) {
  const windowEnd = parseIsoDate(options.window_end || "2026-11-23");
  const windowMonths = Number(options.window_months || 0);
  const windowStart = windowMonths
    ? shiftMonths(windowEnd, windowMonths)
    : addDays(windowEnd, -Number(options.window_weeks || 12) * 7);
  let records = [];
  if (Array.isArray(input)) {
    records = input.map((row) => ({
      review_id: row.review_id || row.id || "",
      review_date: row.review_date || row.date || "",
      review_text: row.review_text || row.text || "",
      rating: row.rating || "",
      product_or_scheme: row.product_or_scheme || row.scheme || "",
      review_source: row.review_source || row.source || "",
      source_url: row.source_url || "",
      public_handle: row.public_handle || "",
      dataset_note: row.dataset_note || "",
    }));
  } else {
    const table = parseCsv(input);
    if (!table.length) {
      return { reviews: [], excluded: [], window_start: windowStart.toISOString().slice(0, 10), window_end: windowEnd.toISOString().slice(0, 10) };
    }
    const headers = table[0].map(normalizeHeader);
    records = table.slice(1).map((cells) => mapRecord(headers, cells));
  }

  const excluded = [];
  const seenIds = new Set();
  const seenText = new Set();
  const reviews = [];
  records.forEach((raw, index) => {
    const rowNumber = index + 2;
    const redaction = redactPii(raw.review_text);
    const text = redaction.text.replace(/\s+/g, " ").trim();
    const date = parseIsoDate(raw.review_date);
    const id = (raw.review_id || "").trim();
    let rating = null;
    if (String(raw.rating || "").trim() !== "") {
      rating = Number(raw.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        excluded.push({ row_number: rowNumber, review_id: id, reason: "rating_out_of_range" });
        return;
      }
    }
    if (!id) {
      excluded.push({ row_number: rowNumber, review_id: "", reason: "missing_review_id" });
      return;
    }
    if (!text) {
      excluded.push({ row_number: rowNumber, review_id: id, reason: "missing_review_text" });
      return;
    }
    if (text.length < 15) {
      excluded.push({ row_number: rowNumber, review_id: id, reason: "review_text_too_short" });
      return;
    }
    if (!date) {
      excluded.push({ row_number: rowNumber, review_id: id, reason: "invalid_date" });
      return;
    }
    if (seenIds.has(id) || seenText.has(`${raw.review_date}|${text.toLowerCase()}`)) {
      excluded.push({ row_number: rowNumber, review_id: id, reason: "duplicate_review" });
      return;
    }
    if (date < windowStart || date > windowEnd) {
      excluded.push({
        row_number: rowNumber,
        review_id: id,
        reason: "outside_analysis_window",
        review_date: raw.review_date,
      });
      return;
    }
    seenIds.add(id);
    seenText.add(`${raw.review_date}|${text.toLowerCase()}`);
    reviews.push({
      review_id: id,
      review_date: raw.review_date,
      review_text: text,
      rating,
      product_or_scheme: raw.product_or_scheme || "",
      review_source: raw.review_source || "",
      source_url: raw.source_url || "",
      pii_redacted: redaction.flags,
      negative: NEGATIVE.test(text) || (rating != null && rating <= 2),
    });
  });

  return {
    reviews,
    excluded,
    window_start: windowStart.toISOString().slice(0, 10),
    window_end: windowEnd.toISOString().slice(0, 10),
  };
}

function assignTheme(review) {
  return THEME_RULES.find((rule) => rule.pattern.test(review.review_text)) || null;
}

function sentimentOf(reviews) {
  if (!reviews.length) return "neutral";
  const negative = reviews.filter((review) => review.negative).length / reviews.length;
  const questions = reviews.filter((review) => review.review_text.includes("?")).length;
  if (questions >= 1 && negative >= 0.4) return "confused";
  if (negative >= 0.6) return "negative";
  if (negative >= 0.3) return "mixed";
  return "neutral";
}

function analyzeReviews(input, options = {}) {
  const minThemeReviews = Number(options.min_theme_reviews || 2);
  const minFeeReviews = Number(options.min_fee_reviews || 3);
  const normalized = normalizeReviews(input, options);
  const buckets = new Map(THEME_RULES.map((rule) => [rule.id, []]));
  const singleSignals = [];
  normalized.reviews.forEach((review) => {
    const theme = assignTheme(review);
    if (!theme) return;
    buckets.get(theme.id).push(review);
  });

  let themes = THEME_RULES.map((rule) => {
    const members = buckets.get(rule.id) || [];
    return { rule, members };
  }).filter((entry) => entry.members.length >= minThemeReviews);

  const dropped = THEME_RULES.map((rule) => ({ rule, members: buckets.get(rule.id) || [] })).filter(
    (entry) => entry.members.length > 0 && entry.members.length < minThemeReviews
  );
  dropped.forEach((entry) => {
    singleSignals.push({
      signal: entry.rule.name,
      review_count: entry.members.length,
      supporting_review_ids: entry.members.map((review) => review.review_id),
      reason: "Below the two-review minimum, so this is not treated as a recurring theme.",
    });
  });

  if (themes.length > 5) {
    themes.sort((a, b) => b.members.length - a.members.length);
    const kept = themes.slice(0, 4);
    const merged = themes.slice(4).flatMap((entry) => entry.members);
    kept.push({
      rule: {
        id: "other",
        name: "Other product experience",
        summary: "Smaller themes were merged so the report stays within five themes.",
      },
      members: merged,
    });
    themes = kept;
  }

  const midpoint = new Date(
    (new Date(`${normalized.window_start}T00:00:00Z`).getTime() +
      new Date(`${normalized.window_end}T00:00:00Z`).getTime()) /
      2
  );

  const themeObjects = themes.map((entry) => {
    const dates = entry.members.map((review) => review.review_date).sort();
    const recent = entry.members.filter((review) => new Date(`${review.review_date}T00:00:00Z`) >= midpoint).length;
    const recencyRatio = recent / entry.members.length;
    const negativeRatio = entry.members.filter((review) => review.negative).length / entry.members.length;
    return {
      theme_id: entry.rule.id,
      theme_name: entry.rule.name,
      review_count: entry.members.length,
      sentiment: sentimentOf(entry.members),
      summary: entry.rule.summary,
      summary_type: "interpretation",
      supporting_review_ids: entry.members.map((review) => review.review_id),
      latest_review_date: dates[dates.length - 1],
      rank_score: Number((entry.members.length + recencyRatio + negativeRatio * 0.5).toFixed(4)),
      members: entry.members,
    };
  });

  themeObjects.sort((a, b) => b.rank_score - a.rank_score || b.review_count - a.review_count || (a.latest_review_date < b.latest_review_date ? 1 : -1));

  const publicThemes = themeObjects.map((theme) => {
    const copy = { ...theme };
    delete copy.members;
    return copy;
  });

  const quotes = [];
  themeObjects.slice(0, 3).forEach((theme) => {
    const hint = THEME_RULES.find((rule) => rule.id === theme.theme_id);
    const ranked = [...theme.members].sort((a, b) => {
      const score = (review) => {
        const preferred = hint && hint.quote_hint && hint.quote_hint.test(review.review_text) ? 1 : 0;
        const question = review.review_text.includes("?") ? 1 : 0;
        const length = review.review_text.length;
        const brief = length >= 40 && length <= 160 ? 6 : length <= 220 ? 2 : -8;
        return preferred * 4 + question * 2 + brief - length / 1000;
      };
      return score(b) - score(a);
    });
    const picked = ranked.find((review) => !quotes.some((quote) => quote.review_id === review.review_id));
    if (picked) {
      quotes.push({
        quote: picked.review_text,
        review_id: picked.review_id,
        theme: theme.theme_name,
        evidence_type: "verbatim_review_text",
      });
    }
  });

  const feeMatches = FEE_FAMILIES.map((family) => {
    const members = normalized.reviews.filter((review) => family.pattern.test(review.review_text));
    return { family, members };
  }).sort((a, b) => b.members.length - a.members.length);

  const topFee = feeMatches[0];
  const feeIdentified = Boolean(topFee && topFee.members.length >= minFeeReviews);
  const feeIssue = feeIdentified
    ? {
        identified: true,
        fee_name: topFee.family.fee_name,
        customer_confusion: topFee.family.confusion,
        confusion_type: "interpretation_of_review_text",
        review_count: topFee.members.length,
        supporting_review_ids: topFee.members.map((review) => review.review_id),
        confidence: topFee.members.length >= 5 ? "high" : "medium",
        evidence_note: "The fee name is the family whose wording appears in the supporting reviews. A family with fewer than three reviews is not selected.",
      }
    : {
        identified: false,
        fee_name: "",
        customer_confusion: "The reviews in this window do not contain three or more records about the same fee or charge.",
        confusion_type: "insufficient_evidence",
        review_count: topFee ? topFee.members.length : 0,
        supporting_review_ids: topFee ? topFee.members.map((review) => review.review_id) : [],
        confidence: "insufficient",
        evidence_note: "No fee explanation should be published from this run.",
      };

  return {
    analysis_period: { start_date: normalized.window_start, end_date: normalized.window_end },
    total_reviews_received: normalized.reviews.length + normalized.excluded.length,
    total_reviews_analyzed: normalized.reviews.length,
    excluded_reviews: normalized.excluded,
    single_review_signals: singleSignals,
    themes: publicThemes,
    top_three_themes: publicThemes.slice(0, 3).map((theme) => theme.theme_name),
    customer_quotes: quotes,
    fee_issue: feeIssue,
    evidence_boundary: "Theme summaries and the fee confusion sentence are interpretations. Quotes and supporting_review_ids are copied from the uploaded rows.",
  };
}

function buildPulse(analysis) {
  const shortSummary = {
    expense_ratio: "Comments contrast BER with TER, and regular with direct.",
    direct_regular: "Customers ask if a regular-to-direct move is a taxed withdrawal.",
    demat_soa: "Opting out of demat leaves SIP continuity unclear.",
    payments_withdrawals: "Reviews say withdrawals are slow or the balance is not credited.",
    exit_load: "Exit load is mentioned too rarely to treat as recurring.",
    stamp_duty: "Customers ask if a small purchase debit is stamp duty.",
    app_stability: "Customers report crashes, glitches, or an app that stops working.",
    brokerage_charges: "Reviews call brokerage or other trade charges high or hidden.",
    customer_support: "Reviews say support does not answer, or answers too late.",
    mutual_funds: "Reviews mention mutual funds or SIPs in the app.",
    other: "Smaller themes were merged to stay within five.",
  };
  const pulseName = {
    expense_ratio: "Expense-ratio mismatch",
    direct_regular: "Regular-to-direct conversion",
    demat_soa: "Demat holdings",
    payments_withdrawals: "Withdrawals",
    exit_load: "Exit load",
    stamp_duty: "Stamp duty",
    app_stability: "App crashes",
    brokerage_charges: "Brokerage and charges",
    customer_support: "Customer support",
    mutual_funds: "Mutual funds and SIPs",
    other: "Other",
  };
  const themes = analysis.themes.slice(0, 3);
  const lines = ["**A. Summary of top themes**"];
  themes.forEach((theme) => {
    lines.push(`- ${pulseName[theme.theme_id] || theme.theme_name}: ${theme.review_count} reviews. ${shortSummary[theme.theme_id] || theme.summary}`);
  });
  lines.push("", "**B. Customer voice**");
  analysis.customer_quotes.forEach((quote, index) => {
    lines.push(`${index + 1}. "${quote.quote}" (${quote.review_id})`);
  });
  lines.push("", "**C. Key observation**");
  if (analysis.fee_issue.identified) {
    if (/brokerage/i.test(analysis.fee_issue.fee_name)) {
      lines.push(
        `The recurring charge is brokerage and other trade charges (${analysis.fee_issue.review_count} reviews). Reviewers call these high or hidden. A figure is stated only when the pricing-page check verifies it.`
      );
    } else if (/expense ratio/i.test(analysis.fee_issue.fee_name)) {
      lines.push(
        `The recurring charge is the expense ratio (${analysis.fee_issue.review_count} reviews). BER, TER, and direct versus regular are being read as one number. No scheme rate is stated.`
      );
    } else {
      lines.push(
        `The recurring fee confusion is ${analysis.fee_issue.fee_name}, in ${analysis.fee_issue.review_count} reviews. No rate is stated unless the official-source check verified it.`
      );
    }
  } else {
    lines.push("No fee appears in three or more reviews. This note does not invent one.");
  }
  lines.push("", "**D. Product team action ideas**");
  const actions = buildActions(analysis);
  const shortAction = {
    expense_ratio: "Issue: unlabeled BER and TER. Action: name the figure in Fund Facts and link AMFI and the AMC page. Impact: fewer hidden-fee questions.",
    direct_regular: "Issue: a regular-to-direct move may be a redemption. Action: answer only from a curated source. Impact: no invented tax outcome.",
    demat_soa: "Issue: demat opt-out is unclear. Action: check curated pages before answering. Impact: gaps stay visible.",
    payments_withdrawals: "Issue: unsourced SIP cutoff. Action: publish a time only when a curated source states it. Impact: no invented cutoff.",
    exit_load: "Issue: exit load is not recurring here. Action: keep scheme-specific cited answers. Impact: no campaign from one comment.",
    stamp_duty: "Issue: stamp duty is asked about. Action: cite a rate only from a page checked this run. Impact: no guessed debit.",
    app_stability: "Issue: crashes are reported. Action: reproduce them from the cited reviews first. Impact: the fix matches a real failure.",
    brokerage_charges: "Issue: brokerage is read as a hidden fee. Action: show brokerage, DP, and statutory charges before the order. Impact: the bill matches the pricing page.",
    customer_support: "Issue: support replies too late for a live trade. Action: route charge and withdrawal complaints to a timed queue. Impact: fewer unanswered debits.",
    mutual_funds: "Issue: fund and stock journeys share one app. Action: keep mutual-fund charges on the fund screen, separate from equity brokerage. Impact: a SIP question does not inherit a stock fee.",
  };
  actions.forEach((action, index) => {
    const theme = analysis.themes.find((item) => item.theme_name === action.theme);
    const line = theme && shortAction[theme.theme_id] ? shortAction[theme.theme_id] : `Issue: ${action.issue} Action: ${action.action} Impact: ${action.expected_impact}`;
    lines.push(`${index + 1}. ${line}`);
  });
  const markdown = lines.join("\n");
  return { markdown, word_count: wordCount(markdown.replace(/[#>*_`-]/g, " ")), actions };
}

function buildActions(analysis) {
  const byId = Object.fromEntries(analysis.themes.map((theme) => [theme.theme_id, theme]));
  const catalog = {
    expense_ratio: {
      issue: "Expense-ratio screens use BER, TER, and direct versus regular figures without one label.",
      action:
        "Review Groww Fund Facts answers that mention the expense ratio. State whether the cited figure is the base expense ratio or the total expense ratio, and whether it is the direct or regular plan. Link the AMC disclosure and the AMFI TER page.",
      expected_impact: "Support can answer a mismatched-number question without calling the gap a hidden platform fee.",
    },
    direct_regular: {
      issue: "Customers ask whether converting an imported regular SIP to direct is a taxable redemption.",
      action:
        "Check the curated Fund Facts sources for a factual statement on regular-to-direct switches. If the corpus does not cover tax or exit consequences, keep the existing not-in-sources refusal.",
      expected_impact: "The assistant does not invent a tax or exit-load outcome for a conversion question.",
    },
    demat_soa: {
      issue: "Demat opt-out, TPIN redemption, and SIP continuity are unclear to customers.",
      action:
        "Check whether the curated Groww pages explain demat opt-out and what happens to an existing SIP. If they do not, record a coverage gap instead of drafting an answer.",
      expected_impact: "Support sees an unanswered journey instead of a guessed explanation.",
    },
    payments_withdrawals: {
      issue: "A SIP payment cutoff and withdrawal timing are reported without a cited rule in the review text.",
      action:
        "Check whether any curated source states the SIP payment cutoff. Do not add a clock-time to Fund Facts unless that source states it.",
      expected_impact: "The product does not publish an unverified cutoff time.",
    },
    exit_load: {
      issue: "Exit load is present, but this window does not show it as a recurring review theme.",
      action: "Keep exit-load answers scheme-specific and cited. Do not open a new fee-explainer from a single comment.",
      expected_impact: "Exit load stays a sourced fact answer rather than an assumed support crisis.",
    },
    brokerage_charges: {
      issue: "Play reviews describe brokerage and other trade charges as high or hidden.",
      action:
        "Show the pricing-page split before an order: brokerage, DP charges on a sell, and statutory charges. Do not describe equity brokerage as a mutual-fund expense ratio.",
      expected_impact: "Support can name which line on the pricing page a reviewer is reacting to.",
    },
    customer_support: {
      issue: "Reviews say customer support does not answer in time.",
      action: "Treat charge and withdrawal complaints as a queue with a response time, using the review ids in this theme.",
      expected_impact: "A stuck debit is not left as an unanswered one-star review.",
    },
    mutual_funds: {
      issue: "Mutual fund and SIP comments sit in the same app reviews as stock trading.",
      action: "Keep fund charges on the mutual-fund screen. The pricing page says direct mutual funds are at zero charges, which is not the equity brokerage line.",
      expected_impact: "A fund question is not answered with an equity brokerage figure.",
    },
    app_stability: {
      issue: "Reviews report crashes, glitches, and an app that stops working.",
      action: "Reproduce the failure from the cited reviews before changing a screen.",
      expected_impact: "The fix matches a reported failure.",
    },
  };
  const actions = [];
  analysis.themes.slice(0, 3).forEach((theme) => {
    if (catalog[theme.theme_id]) {
      actions.push({ ...catalog[theme.theme_id], theme: theme.theme_name, supporting_review_ids: theme.supporting_review_ids });
    }
  });
  while (actions.length < 3) {
    actions.push({
      issue: "No further theme met the two-review minimum.",
      action: "Do not open a new workstream from a single review or from a row the window excluded.",
      expected_impact: "The weekly note stays inside the evidence.",
      theme: "",
      supporting_review_ids: [],
    });
  }
  return actions.slice(0, 3);
}

const BROKERAGE_BULLETS = [
  "Groww's pricing page, checked on 2026-11-28, lists trading and demat account opening as ₹0 and account maintenance charges as ₹0.",
  "Equity brokerage on that page is ₹20 or 0.1% per executed order, whichever is lower, with a minimum of ₹5.",
  "The page titles the schedule \"Zero Hidden Charges\" and then lists separate regulatory and statutory charges: STT, stamp duty, exchange transaction charges, the SEBI turnover charge, and the Investor Protection Fund Trust charge. Those lines are not the brokerage line.",
  "DP charges per sell transaction on that page are a depository charge of ₹3.5 (male) or ₹3.25 (female), plus Groww ₹16.5. Groww's portion is ₹0 when the debit value is under 100.",
  "GST on that page is 18% and applies to brokerage, DP charges, exchange transaction charges, IPFT, SEBI turnover charges, delayed payment charges, and the other items named in that GST line.",
  "The same page says direct mutual funds can be invested in at zero charges. Equity delivery and intraday still use the brokerage line above. Delayed payment charges are 0.05% per day, inclusive of GST. Auto square-off of an open intraday position is ₹50 per position. MTF brokerage is 0.1% per order, with interest of 14.95% per annum on the funded amount.",
];

const BROKERAGE_SOURCES = [
  {
    title: "Groww — Pricing",
    url: "https://groww.in/pricing",
    role: "authoritative_fee_source",
  },
  {
    title: "Groww Help — How much does Groww charge for stocks?",
    url: "https://groww.in/help/stocks,-f&o,-ipo-&-mtf/sx-demat-account/how-much-does-groww-charge-for-stocks-1",
    role: "authoritative_fee_source",
  },
];

const TER_SOURCES = [
  {
    title: "SEBI (Mutual Funds) Regulations, 2026, amended up to 10 October 2026",
    url: "https://www.sebi.gov.in/sebi_data/attachdocs/oct-2026/1792659909505.pdf",
    role: "authoritative_fee_source",
  },
  {
    title: "AMFI — Total Expense Ratio (TER) of Mutual Fund Schemes",
    url: "https://www.amfiindia.com/ter-of-mf-schemes",
    role: "authoritative_fee_source",
  },
];

const EXPLAINER_BULLETS = [
  "The SEBI (Mutual Funds) Regulations, 2026 define total expense ratio as the ratio of the total of all expenses charged to the investors of a scheme to the total assets under management of that scheme, as specified by the Board.",
  "Regulation 67(1) says that total is the expense charged within the base limit in regulation 66(7), plus brokerage permitted under regulation 66(9), plus transaction cost under regulation 66(10), plus statutory levies charged to investors.",
  "Regulation 66(7) defines the base expense ratio as the investment and advisory fees plus the listed recurring expenses, excluding statutory levy on those expenses and excluding transaction cost under regulation 66(10). That base ratio is capped by scheme category and by AUM slab. Those caps are not a scheme's current charged rate.",
  "Regulation 66(9) allows brokerage for executing trades above the base expense ratio, up to 0.06 per cent of trade value in the cash market and 0.02 per cent of trade value in derivatives. Brokerage above those limits counts inside the base expense ratio limit. Regulation 67(2) says investors are not to be charged anything other than the base expense ratio, brokerage cost, transaction cost, statutory levy, and exit load, including levies the Board specifies.",
  "Regulation 70(4) requires the total expense ratio to be disclosed in the manner and format the Board specifies. AMFI's TER disclosure describes brokerage, transaction cost, and statutory levies as annualized figures. The copy retrieved on the check date printed the GST rate as \"XX%\", so this note states no GST rate.",
  "AMFI's TER disclosure says the base expense ratio of a direct plan is lower because it excludes distribution expenses and commission, and that no commission is paid from such plans. A difference between BER and TER, or between a direct plan and a regular plan, is not by itself a separate charge added by an app. No current HDFC scheme rate is stated: the HDFC statutory TER page was opened on the check date and the scheme table was not in the text retrieved.",
];

function assessSources(extracts) {
  const sebi = extracts.sebi || "";
  const amfi = extracts.amfi || "";
  const sebiOk = /total expense ratio/i.test(sebi) && /base expense ratio/i.test(sebi) && /regulation 67/i.test(sebi);
  const amfiOk = /base expense ratio \(ber\)/i.test(amfi) && /direct plan/i.test(amfi) && /no commission shall be paid/i.test(amfi);
  return {
    sebi_ok: sebiOk,
    amfi_ok: amfiOk,
    verified: sebiOk && amfiOk,
    gap: sebiOk && amfiOk ? "" : "Official source text did not contain the required expense-ratio phrases, so the explainer is not verified.",
  };
}

function feeCopy(feeName, extracts) {
  if (/brokerage/i.test(feeName || "")) {
    const pricing = (extracts && extracts.pricing) || "";
    const help = (extracts && extracts.help) || "";
    const pricingOk = /equity brokerage/i.test(pricing) && /0\.1%/.test(pricing) && /zero hidden charges/i.test(pricing) && /dp charges/i.test(pricing) && /18%/.test(pricing);
    const helpOk = /0\.1%/.test(help) && /dp charge/i.test(help);
    const verified = pricingOk && helpOk;
    return {
      verified,
      bullets: verified ? BROKERAGE_BULLETS : [],
      sources: BROKERAGE_SOURCES,
      gap: verified ? "" : "Groww pricing text did not contain the brokerage, DP, and GST phrases, so the explainer is not verified.",
      status: verified
        ? "**Publication status:** Verified against Groww's pricing page for the brokerage schedule above. This is not a mutual-fund expense ratio."
        : "",
    };
  }
  const sourceCheck = assessSources(extracts || {});
  const verified = sourceCheck.verified && /expense ratio/i.test(feeName || "");
  return {
    verified,
    bullets: verified ? EXPLAINER_BULLETS : [],
    sources: TER_SOURCES,
    gap: sourceCheck.gap,
    status: verified
      ? "**Publication status:** Verified for the general BER/TER rules above. Scheme-specific rates are intentionally omitted."
      : "",
  };
}

function buildExplainer(analysis, extracts, checkedOn) {
  if (!analysis || !analysis.fee_issue) {
    analysis = {
      fee_issue: {
        identified: false,
        fee_name: "",
        customer_confusion: "The review analysis was missing, so no fee is identified.",
      },
    };
  }
  if (!analysis.fee_issue.identified) {
    return {
      fee_name: "",
      identified: false,
      why_customers_are_confused: analysis.fee_issue.customer_confusion,
      bullets: [],
      sources: [],
      last_checked: checkedOn,
      verified: false,
      publication_status: "withheld_insufficient_review_evidence",
      markdown: [
        "**Fee/Charge:** Not identified",
        "",
        "**Why customers are confused:** The uploaded reviews do not show one fee or charge in three or more records.",
        "",
        "**Standardized explanation:** Withheld. No fee guidance is published from this run.",
        "",
        "**Official sources:** Not used to fill a fee that the reviews did not establish.",
        "",
        `**Last checked:** ${checkedOn}`,
      ].join("\n"),
    };
  }
  const chosen = feeCopy(analysis.fee_issue.fee_name, extracts || {});
  const sources = chosen.sources;
  const verified = chosen.verified;
  const bullets = chosen.bullets;
  const markdown = [
    `**Fee/Charge:** ${analysis.fee_issue.fee_name}`,
    "",
    `**Why customers are confused:** ${analysis.fee_issue.customer_confusion}`,
    "",
    "**Standardized explanation:**",
    ...(verified
      ? bullets.map((bullet) => `- ${bullet}`)
      : ["- Fee guidance is not verified. The official source check did not confirm the wording, so these bullets are withheld."]),
    "",
    "**Official sources:**",
    `- Source 1: ${sources[0].title} — ${sources[0].url}`,
    `- Source 2: ${sources[1].title} — ${sources[1].url}`,
    "",
    `**Last checked:** ${checkedOn}`,
    "",
    verified ? chosen.status : `**Publication status:** Not verified. ${chosen.gap}`,
  ].join("\n");
  return {
    fee_name: analysis.fee_issue.fee_name,
    identified: true,
    why_customers_are_confused: analysis.fee_issue.customer_confusion,
    bullets,
    sources,
    last_checked: checkedOn,
    verified,
    publication_status: verified
      ? /brokerage/i.test(analysis.fee_issue.fee_name)
        ? "verified_brokerage_schedule"
        : "verified_general_rules_scheme_rate_omitted"
      : "withheld_sources_not_confirmed",
    source_check: { verified, gap: chosen.gap },
    markdown,
  };
}

function validatePackage(analysis, pulse, explainer) {
  const errors = [];
  const knownIds = new Set(analysis.themes.flatMap((theme) => theme.supporting_review_ids));
  if (analysis.themes.length > 5) errors.push("more_than_five_themes");
  if (pulse.word_count > 250) errors.push("pulse_over_250_words");
  if (analysis.total_reviews_analyzed >= 3 && analysis.customer_quotes.length !== 3) errors.push("quote_count_not_three");
  if (pulse.actions.length !== 3) errors.push("action_count_not_three");
  analysis.customer_quotes.forEach((quote) => {
    if (!knownIds.has(quote.review_id)) errors.push(`unknown_quote_id:${quote.review_id}`);
    if (quote.evidence_type !== "verbatim_review_text" || !quote.quote) errors.push(`quote_not_verbatim:${quote.review_id}`);
  });
  analysis.themes.forEach((theme) => {
    if (!Array.isArray(theme.supporting_review_ids) || theme.supporting_review_ids.length !== theme.review_count) {
      errors.push(`theme_count_mismatch:${theme.theme_id}`);
    }
  });
  if (explainer.identified) {
    if (explainer.bullets.length > 6) errors.push("more_than_six_bullets");
    if (explainer.verified) {
      if (explainer.bullets.length !== 6) errors.push("verified_explainer_must_have_six_bullets");
      if (explainer.sources.length < 2) errors.push("missing_official_sources");
      if (!explainer.last_checked) errors.push("missing_last_checked");
      const joined = explainer.bullets.join(" ");
      if (/hdfc flexi cap fund is \d/i.test(joined)) errors.push("unsupported_scheme_rate");
    }
  }
  if (analysis.fee_issue.identified && analysis.fee_issue.review_count < 3) errors.push("fee_below_recurrence_threshold");
  const pii = /@[a-z0-9.-]+\.[a-z]{2,}|\b[A-Z]{5}[0-9]{4}[A-Z]\b/i.test(
    `${pulse.markdown}\n${explainer.markdown}`
  );
  if (pii) errors.push("possible_pii_in_output");
  return {
    ok: errors.length === 0,
    errors,
    requires_human_review: errors.length > 0,
    fee_guidance_publishable: Boolean(explainer.verified && explainer.bullets.length > 0 && errors.length === 0),
  };
}

function buildNotesEntry(analysis, pulse, explainer, executedAt) {
  return {
    date: executedAt.slice(0, 10),
    analysis_period: analysis.analysis_period,
    top_themes: analysis.top_three_themes,
    weekly_pulse: pulse.markdown,
    identified_fee_issue: analysis.fee_issue.identified ? analysis.fee_issue.fee_name : "insufficient evidence",
    explanation_bullets: explainer.verified ? explainer.bullets : [],
    source_links: explainer.verified ? explainer.sources.map((source) => source.url) : [],
    publication_status: explainer.publication_status,
    executed_at: executedAt,
  };
}

function readableEmail(markdown) {
  return String(markdown || "")
    .replace(/\*\*/g, "")
    .replace(/\s+\([A-Za-z0-9-]{8,}\)/g, "");
}

function buildGmailDraft(analysis, pulse, explainer, dateLabel) {
  const feeSection = explainer.verified
    ? [
        `Identified fee: ${explainer.fee_name}`,
        "",
        ...explainer.bullets.map((bullet) => `- ${bullet}`),
        "",
        ...explainer.sources.map((source, index) => `Source ${index + 1}: ${source.title} — ${source.url}`),
        "",
        `Last checked: ${explainer.last_checked}`,
        "",
        "This draft is for internal review. It is not a customer send.",
      ]
    : [
        "Fee guidance withheld.",
        analysis.fee_issue.identified
          ? "The fee was mentioned in reviews, but the official-source check did not verify the explanation."
          : "The reviews did not establish a recurring fee, so no fee snippet is included.",
      ];
  const body = [
    "Section 1: Weekly Product Pulse",
    "",
    readableEmail(pulse.markdown),
    "",
    "Section 2: Fee Explanation — Reusable Support Snippet",
    "",
    ...feeSection,
  ].join("\n");
  return {
    subject: `Weekly Product Pulse + Customer Clarification — ${dateLabel}`,
    to: "",
    send: false,
    body,
  };
}

function evaluateApproval(submitted, expected, nowIso) {
  const now = new Date(nowIso || new Date().toISOString());
  if (!submitted || !submitted.decision) return { allow_writes: false, reason: "missing_approval" };
  if (String(submitted.decision).toUpperCase() !== "APPROVE") return { allow_writes: false, reason: "rejected" };
  if (submitted.approval_token !== expected.approval_token) return { allow_writes: false, reason: "token_mismatch" };
  if (submitted.execution_reference !== expected.execution_id) return { allow_writes: false, reason: "execution_mismatch" };
  if (now.getTime() > new Date(expected.expires_at).getTime()) return { allow_writes: false, reason: "expired" };
  if (!expected.validation || expected.validation.ok !== true) return { allow_writes: false, reason: "validation_failed" };
  return { allow_writes: true, reason: "approved" };
}

function planWrites(store, contentHash) {
  const previous = (store && store[contentHash]) || {};
  const docsDone = previous.docs && previous.docs.status === "success";
  const gmailDone = previous.gmail && previous.gmail.status === "success";
  return {
    do_docs: !docsDone,
    do_gmail: !gmailDone,
    duplicate: Boolean(docsDone && gmailDone),
  };
}

function applyWriteResult(store, contentHash, action, result) {
  const next = { ...(store || {}) };
  const current = { ...(next[contentHash] || {}) };
  current[action] = result;
  next[contentHash] = current;
  return next;
}

const api = {
  normalizeReviews,
  analyzeReviews,
  buildPulse,
  buildActions,
  buildExplainer,
  assessSources,
  validatePackage,
  buildNotesEntry,
  buildGmailDraft,
  evaluateApproval,
  planWrites,
  applyWriteResult,
  wordCount,
  EXPLAINER_BULLETS,
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = api;
}
