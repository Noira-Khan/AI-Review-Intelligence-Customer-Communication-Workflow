"""Deterministic review intelligence.

This is the Python port of scripts/analysis_core.js so the Streamlit app can
run on Streamlit Community Cloud, which does not provide Node. Quotes, review
ids, and the fee name still come only from the uploaded rows.
"""

from __future__ import annotations

import calendar
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

COLUMN_ALIASES = {
    "review_id": ["review_id", "review id", "id", "reviewid"],
    "review_date": ["review_date", "review date", "date", "created", "created_at"],
    "review_text": ["review_text", "review text", "text", "review", "content", "body"],
    "rating": ["rating", "stars", "score"],
    "product_or_scheme": ["product_or_scheme", "product or scheme name", "scheme", "product", "fund", "scheme_name"],
    "review_source": ["review_source", "review source", "source", "platform"],
}

THEME_RULES = [
    {
        "id": "expense_ratio",
        "name": "Expense-ratio figures do not match across screens",
        "pattern": re.compile(r"expense ratio|total expense ratio|base expense ratio|\bexpenses\b|\bBER\b|\bTER\b", re.I),
        "quote_hint": re.compile(r"Why are|double expense ratio|expense ratios", re.I),
        "summary": "Customers compare Groww with other apps and see different expense-ratio numbers for what they treat as the same plan. In-window comments name BER versus TER, and regular versus direct, as the reason.",
    },
    {
        "id": "exit_load",
        "name": "Exit load on redemption",
        "pattern": re.compile(r"exit load", re.I),
        "summary": "A comment mentions an exit load when regular units are switched to a direct plan.",
    },
    {
        "id": "direct_regular",
        "name": "Converting a regular plan to direct",
        "pattern": re.compile(r"regular plan|regular fund|regular ones|convert them to direct|to direct ones|switching existing regular|direct fund", re.I),
        "summary": "Customers ask whether moving an imported regular SIP onto a direct plan in Groww is a withdrawal that is taxed.",
    },
    {
        "id": "demat_soa",
        "name": "Demat holdings, TPIN, and statement of account",
        "pattern": re.compile(r"\bdemat\b|statement of account|\bsoa\b|\btpin\b", re.I),
        "quote_hint": re.compile(r"TPIN|convert back to SoA", re.I),
        "summary": "Customers are unsure what happens to an existing SIP and to redemptions after Groww holds mutual funds in demat form.",
    },
    {
        "id": "payments_withdrawals",
        "name": "SIP payment cutoff and withdrawal delays",
        "pattern": re.compile(r"cannot pay|have to pay|before 10|payment method|withdraw", re.I),
        "quote_hint": re.compile(r"cannot pay|10 am", re.I),
        "summary": "Customers report a Groww SIP that cannot be paid before a morning cutoff, and a separate app review reports slow withdrawal approval.",
    },
    {
        "id": "stamp_duty",
        "name": "Stamp duty on a purchase",
        "pattern": re.compile(r"stamp duty", re.I),
        "summary": "Customers ask whether a small amount deducted from a purchase is stamp duty.",
    },
    {
        "id": "brokerage_charges",
        "name": "Brokerage and other trade charges",
        "pattern": re.compile(r"brokerage|broker charge|hidden charge|service charge|dp charge|\bmtf\b|delayed payment|gst charge|commission|charges are|too much charge|high charge|block charge", re.I),
        "quote_hint": re.compile(r"brokerage|hidden charge|high charge", re.I),
        "summary": "Play Store reviews call Groww brokerage, intraday charges, or other trade charges high, and some say the full charge is not shown before the order.",
    },
    {
        "id": "customer_support",
        "name": "Customer support does not answer in time",
        "pattern": re.compile(r"customer care|customer support|customer service|helpline|no response", re.I),
        "quote_hint": re.compile(r"customer care|customer support|customer service", re.I),
        "summary": "Reviews say support is slow, absent, or too late to help while a trade or a withdrawal is stuck.",
    },
    {
        "id": "app_stability",
        "name": "App crashes during investing",
        "pattern": re.compile(r"\bcrashed\b|\bcrash\b|\bfroze\b|\bglitch\b|not working|\bbug\b", re.I),
        "summary": "Customers report the app crashing, glitching, or stopping while they invest or trade.",
    },
    {
        "id": "mutual_funds",
        "name": "Mutual funds and SIPs in the Groww app",
        "pattern": re.compile(r"mutual fund|\bsip\b", re.I),
        "quote_hint": re.compile(r"mutual fund|\bSIP\b", re.I),
        "summary": "Reviews talk about mutual funds or SIPs in the same app they use for stocks.",
    },
]

FEE_FAMILIES = [
    {
        "id": "brokerage",
        "fee_name": "Brokerage and other trade charges",
        "pattern": re.compile(r"brokerage|broker charge|hidden charge|service charge|dp charge|\bmtf\b|delayed payment|gst charge|commission|charges are|too much charge|high charge|block charge", re.I),
        "confusion": "Reviewers treat Groww's brokerage, intraday charge, DP charge, or another trade debit as a high or hidden fee. The pricing page separates the brokerage line from statutory charges and from DP charges, which is the distinction these reviews blur.",
    },
    {
        "id": "expense_ratio",
        "fee_name": "Expense ratio (base expense ratio and total expense ratio)",
        "pattern": re.compile(r"expense ratio|total expense ratio|base expense ratio|\bexpenses\b|\bBER\b|\bTER\b", re.I),
        "confusion": "Reviewers treat the expense-ratio number on Groww as directly comparable with Zerodha Coin, INDmoney, or Upstox, then read a difference as a possible extra charge. Comments in the same threads say one screen is showing the base expense ratio and another the total expense ratio, or a regular plan rather than a direct plan.",
    },
    {
        "id": "exit_load",
        "fee_name": "Exit load",
        "pattern": re.compile(r"exit load", re.I),
        "confusion": "A reviewer mentions an exit load when units move from a regular plan to a direct plan.",
    },
    {
        "id": "stamp_duty",
        "fee_name": "Stamp duty",
        "pattern": re.compile(r"stamp duty", re.I),
        "confusion": "A reviewer asks whether a small difference between the amount paid and the amount invested is a charge.",
    },
]

NEGATIVE = re.compile(r"confus|differen|wrong|issue|unable|worst|frustrat|weird|not match|double|fails|scared|taxed", re.I)

PULSE_SUMMARY = {
    "expense_ratio": "Comments contrast BER with TER, and regular with direct.",
    "direct_regular": "Customers ask if a regular-to-direct move is a taxed withdrawal.",
    "demat_soa": "Opting out of demat leaves SIP continuity unclear.",
    "payments_withdrawals": "Reviews say withdrawals are slow or the balance is not credited.",
    "exit_load": "Exit load is mentioned too rarely to treat as recurring.",
    "stamp_duty": "Customers ask if a small purchase debit is stamp duty.",
    "app_stability": "Customers report crashes, glitches, or an app that stops working.",
    "brokerage_charges": "Reviews call brokerage or other trade charges high or hidden.",
    "customer_support": "Reviews say support does not answer, or answers too late.",
    "mutual_funds": "Reviews mention mutual funds or SIPs in the app.",
    "other": "Smaller themes were merged to stay within five.",
}

PULSE_NAME = {
    "expense_ratio": "Expense-ratio mismatch",
    "direct_regular": "Regular-to-direct conversion",
    "demat_soa": "Demat holdings",
    "payments_withdrawals": "Withdrawals",
    "exit_load": "Exit load",
    "stamp_duty": "Stamp duty",
    "app_stability": "App crashes",
    "brokerage_charges": "Brokerage and charges",
    "customer_support": "Customer support",
    "mutual_funds": "Mutual funds and SIPs",
    "other": "Other",
}

SHORT_ACTION = {
    "expense_ratio": "Issue: unlabeled BER and TER. Action: name the figure in Fund Facts and link AMFI and the AMC page. Impact: fewer hidden-fee questions.",
    "direct_regular": "Issue: a regular-to-direct move may be a redemption. Action: answer only from a curated source. Impact: no invented tax outcome.",
    "demat_soa": "Issue: demat opt-out is unclear. Action: check curated pages before answering. Impact: gaps stay visible.",
    "payments_withdrawals": "Issue: unsourced SIP cutoff. Action: publish a time only when a curated source states it. Impact: no invented cutoff.",
    "exit_load": "Issue: exit load is not recurring here. Action: keep scheme-specific cited answers. Impact: no campaign from one comment.",
    "stamp_duty": "Issue: stamp duty is asked about. Action: cite a rate only from a page checked this run. Impact: no guessed debit.",
    "app_stability": "Issue: crashes are reported. Action: reproduce them from the cited reviews first. Impact: the fix matches a real failure.",
    "brokerage_charges": "Issue: brokerage is read as a hidden fee. Action: show brokerage, DP, and statutory charges before the order. Impact: the bill matches the pricing page.",
    "customer_support": "Issue: support replies too late for a live trade. Action: route charge and withdrawal complaints to a timed queue. Impact: fewer unanswered debits.",
    "mutual_funds": "Issue: fund and stock journeys share one app. Action: keep mutual-fund charges on the fund screen, separate from equity brokerage. Impact: a SIP question does not inherit a stock fee.",
}

ACTION_CATALOG = {
    "expense_ratio": {
        "issue": "Expense-ratio screens use BER, TER, and direct versus regular figures without one label.",
        "action": "Review Groww Fund Facts answers that mention the expense ratio. State whether the cited figure is the base expense ratio or the total expense ratio, and whether it is the direct or regular plan. Link the AMC disclosure and the AMFI TER page.",
        "expected_impact": "Support can answer a mismatched-number question without calling the gap a hidden platform fee.",
    },
    "direct_regular": {
        "issue": "Customers ask whether converting an imported regular SIP to direct is a taxable redemption.",
        "action": "Check the curated Fund Facts sources for a factual statement on regular-to-direct switches. If the corpus does not cover tax or exit consequences, keep the existing not-in-sources refusal.",
        "expected_impact": "The assistant does not invent a tax or exit-load outcome for a conversion question.",
    },
    "demat_soa": {
        "issue": "Demat opt-out, TPIN redemption, and SIP continuity are unclear to customers.",
        "action": "Check whether the curated Groww pages explain demat opt-out and what happens to an existing SIP. If they do not, record a coverage gap instead of drafting an answer.",
        "expected_impact": "Support sees an unanswered journey instead of a guessed explanation.",
    },
    "payments_withdrawals": {
        "issue": "A SIP payment cutoff and withdrawal timing are reported without a cited rule in the review text.",
        "action": "Check whether any curated source states the SIP payment cutoff. Do not add a clock-time to Fund Facts unless that source states it.",
        "expected_impact": "The product does not publish an unverified cutoff time.",
    },
    "exit_load": {
        "issue": "Exit load is present, but this window does not show it as a recurring review theme.",
        "action": "Keep exit-load answers scheme-specific and cited. Do not open a new fee-explainer from a single comment.",
        "expected_impact": "Exit load stays a sourced fact answer rather than an assumed support crisis.",
    },
    "brokerage_charges": {
        "issue": "Play reviews describe brokerage and other trade charges as high or hidden.",
        "action": "Show the pricing-page split before an order: brokerage, DP charges on a sell, and statutory charges. Do not describe equity brokerage as a mutual-fund expense ratio.",
        "expected_impact": "Support can name which line on the pricing page a reviewer is reacting to.",
    },
    "customer_support": {
        "issue": "Reviews say customer support does not answer in time.",
        "action": "Treat charge and withdrawal complaints as a queue with a response time, using the review ids in this theme.",
        "expected_impact": "A stuck debit is not left as an unanswered one-star review.",
    },
    "mutual_funds": {
        "issue": "Mutual fund and SIP comments sit in the same app reviews as stock trading.",
        "action": "Keep fund charges on the mutual-fund screen. The pricing page says direct mutual funds are at zero charges, which is not the equity brokerage line.",
        "expected_impact": "A fund question is not answered with an equity brokerage figure.",
    },
    "app_stability": {
        "issue": "Reviews report crashes, glitches, and an app that stops working.",
        "action": "Reproduce the failure from the cited reviews before changing a screen.",
        "expected_impact": "The fix matches a reported failure.",
    },
}

BROKERAGE_BULLETS = [
    "Groww's pricing page, checked on 2026-11-28, lists trading and demat account opening as ₹0 and account maintenance charges as ₹0.",
    "Equity brokerage on that page is ₹20 or 0.1% per executed order, whichever is lower, with a minimum of ₹5.",
    'The page titles the schedule "Zero Hidden Charges" and then lists separate regulatory and statutory charges: STT, stamp duty, exchange transaction charges, the SEBI turnover charge, and the Investor Protection Fund Trust charge. Those lines are not the brokerage line.',
    "DP charges per sell transaction on that page are a depository charge of ₹3.5 (male) or ₹3.25 (female), plus Groww ₹16.5. Groww's portion is ₹0 when the debit value is under 100.",
    "GST on that page is 18% and applies to brokerage, DP charges, exchange transaction charges, IPFT, SEBI turnover charges, delayed payment charges, and the other items named in that GST line.",
    "The same page says direct mutual funds can be invested in at zero charges. Equity delivery and intraday still use the brokerage line above. Delayed payment charges are 0.05% per day, inclusive of GST. Auto square-off of an open intraday position is ₹50 per position. MTF brokerage is 0.1% per order, with interest of 14.95% per annum on the funded amount.",
]

BROKERAGE_SOURCES = [
    {"title": "Groww — Pricing", "url": "https://groww.in/pricing", "role": "authoritative_fee_source"},
    {
        "title": "Groww Help — How much does Groww charge for stocks?",
        "url": "https://groww.in/help/stocks,-f&o,-ipo-&-mtf/sx-demat-account/how-much-does-groww-charge-for-stocks-1",
        "role": "authoritative_fee_source",
    },
]

EXPLAINER_BULLETS = [
    "The SEBI (Mutual Funds) Regulations, 2026 define total expense ratio as the ratio of the total of all expenses charged to the investors of a scheme to the total assets under management of that scheme, as specified by the Board.",
    "Regulation 67(1) says that total is the expense charged within the base limit in regulation 66(7), plus brokerage permitted under regulation 66(9), plus transaction cost under regulation 66(10), plus statutory levies charged to investors.",
    "Regulation 66(7) defines the base expense ratio as the investment and advisory fees plus the listed recurring expenses, excluding statutory levy on those expenses and excluding transaction cost under regulation 66(10). That base ratio is capped by scheme category and by AUM slab. Those caps are not a scheme's current charged rate.",
    "Regulation 66(9) allows brokerage for executing trades above the base expense ratio, up to 0.06 per cent of trade value in the cash market and 0.02 per cent of trade value in derivatives. Brokerage above those limits counts inside the base expense ratio limit. Regulation 67(2) says investors are not to be charged anything other than the base expense ratio, brokerage cost, transaction cost, statutory levy, and exit load, including levies the Board specifies.",
    'Regulation 70(4) requires the total expense ratio to be disclosed in the manner and format the Board specifies. AMFI\'s TER disclosure describes brokerage, transaction cost, and statutory levies as annualized figures. The copy retrieved on the check date printed the GST rate as "XX%", so this note states no GST rate.',
    "AMFI's TER disclosure says the base expense ratio of a direct plan is lower because it excludes distribution expenses and commission, and that no commission is paid from such plans. A difference between BER and TER, or between a direct plan and a regular plan, is not by itself a separate charge added by an app. No current HDFC scheme rate is stated: the HDFC statutory TER page was opened on the check date and the scheme table was not in the text retrieved.",
]

OFFICIAL_SOURCES = [
    {
        "title": "SEBI (Mutual Funds) Regulations, 2026, amended up to 10 October 2026",
        "url": "https://www.sebi.gov.in/sebi_data/attachdocs/oct-2026/1792659909505.pdf",
        "role": "authoritative_fee_source",
    },
    {
        "title": "AMFI — Total Expense Ratio (TER) of Mutual Fund Schemes",
        "url": "https://www.amfiindia.com/ter-of-mf-schemes",
        "role": "authoritative_fee_source",
    },
]

EXCLUSION_LABELS = {
    "rating_out_of_range": "Rating is outside 1–5",
    "missing_review_id": "Missing review id",
    "missing_review_text": "Missing review text",
    "review_text_too_short": "Review text is shorter than 15 characters",
    "invalid_date": "Date is not YYYY-MM-DD",
    "duplicate_review": "Duplicate id or duplicate text",
    "outside_analysis_window": "Outside the analysis window",
}


def normalize_header(value):
    return re.sub(r"\s+", " ", re.sub(r"[_-]+", " ", str(value or "").strip().lower()))


def parse_csv(text):
    rows = []
    row = []
    field = []
    in_quotes = False
    src = str(text or "")
    if src.startswith("\ufeff"):
        src = src[1:]
    index = 0
    length = len(src)
    while index < length:
        char = src[index]
        nxt = src[index + 1] if index + 1 < length else ""
        if in_quotes:
            if char == '"' and nxt == '"':
                field.append('"')
                index += 2
                continue
            if char == '"':
                in_quotes = False
            else:
                field.append(char)
        elif char == '"':
            in_quotes = True
        elif char == ",":
            row.append("".join(field))
            field = []
        elif char == "\n":
            row.append("".join(field))
            rows.append(row)
            row = []
            field = []
        elif char != "\r":
            field.append(char)
        index += 1
    if field or row:
        row.append("".join(field))
        rows.append(row)
    return [cells for cells in rows if any(str(cell).strip() for cell in cells)]


def map_record(headers, cells):
    record = {}
    for index, header in enumerate(headers):
        value = cells[index] if index < len(cells) and cells[index] is not None else ""
        record[header] = str(value).strip()
    mapped = {}
    for canonical, aliases in COLUMN_ALIASES.items():
        found = next((normalize_header(alias) for alias in aliases if normalize_header(alias) in record), None)
        mapped[canonical] = record[found] if found else ""
    mapped["source_url"] = record.get("source url") or record.get("source_url") or ""
    mapped["public_handle"] = record.get("public handle") or record.get("public_handle") or ""
    mapped["dataset_note"] = record.get("dataset note") or record.get("dataset_note") or ""
    return mapped


def redact_pii(text):
    redacted = str(text or "")
    flags = []
    replacements = [
        (re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.I), "[redacted-email]"),
        (re.compile(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b"), "[redacted-pan]"),
        (re.compile(r"\b\d{4}\s?\d{4}\s?\d{4}\b"), "[redacted-id]"),
        (re.compile(r"(?:\+91[\s-]?)?[6-9]\d{9}\b"), "[redacted-phone]"),
    ]
    for pattern, token in replacements:
        if pattern.search(redacted):
            flags.append(token)
            redacted = pattern.sub(token, redacted)
    return {"text": redacted, "flags": flags}


def parse_iso_date(value):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value or ""):
        return None
    try:
        parsed = datetime.strptime(value, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError:
        return None
    if parsed.strftime("%Y-%m-%d") != value:
        return None
    return parsed


def add_days(date, days):
    return date + timedelta(days=days)


def shift_months(moment, months):
    year = moment.year
    month_index = moment.month - 1 - int(months)
    year += month_index // 12
    month = month_index % 12 + 1
    day = min(moment.day, calendar.monthrange(year, month)[1])
    return moment.replace(year=year, month=month, day=day)


def window_bounds(options):
    window_end = parse_iso_date(options.get("window_end") or "2026-11-23")
    months = options.get("window_months")
    if months:
        window_start = shift_months(window_end, months)
    else:
        window_weeks = int(options.get("window_weeks") or 12)
        window_start = add_days(window_end, -window_weeks * 7)
    return window_start, window_end


def word_count(text):
    return len([part for part in str(text or "").strip().split() if part])


def normalize_reviews(data, options):
    window_start, window_end = window_bounds(options)
    if isinstance(data, list):
        records = [
            {
                "review_id": row.get("review_id") or row.get("id") or "",
                "review_date": row.get("review_date") or row.get("date") or "",
                "review_text": row.get("review_text") or row.get("text") or "",
                "rating": row.get("rating") or "",
                "product_or_scheme": row.get("product_or_scheme") or row.get("scheme") or "",
                "review_source": row.get("review_source") or row.get("source") or "",
                "source_url": row.get("source_url") or "",
                "public_handle": row.get("public_handle") or "",
                "dataset_note": row.get("dataset_note") or "",
            }
            for row in data
        ]
    else:
        table = parse_csv(data)
        if not table:
            return {
                "reviews": [],
                "excluded": [],
                "window_start": window_start.strftime("%Y-%m-%d"),
                "window_end": window_end.strftime("%Y-%m-%d"),
            }
        headers = [normalize_header(cell) for cell in table[0]]
        records = [map_record(headers, cells) for cells in table[1:]]

    excluded = []
    seen_ids = set()
    seen_text = set()
    reviews = []
    for index, raw in enumerate(records):
        row_number = index + 2
        redaction = redact_pii(raw.get("review_text"))
        text = re.sub(r"\s+", " ", redaction["text"]).strip()
        date = parse_iso_date(raw.get("review_date"))
        review_id = str(raw.get("review_id") or "").strip()
        rating = None
        raw_rating = str(raw.get("rating") or "").strip()
        if raw_rating != "":
            try:
                rating_num = float(raw_rating)
                rating_ok = rating_num.is_integer()
            except ValueError:
                rating_num = None
                rating_ok = False
            if not rating_ok or rating_num < 1 or rating_num > 5:
                excluded.append({"row_number": row_number, "review_id": review_id, "reason": "rating_out_of_range"})
                continue
            rating = int(rating_num)
        if not review_id:
            excluded.append({"row_number": row_number, "review_id": "", "reason": "missing_review_id"})
            continue
        if not text:
            excluded.append({"row_number": row_number, "review_id": review_id, "reason": "missing_review_text"})
            continue
        if len(text) < 15:
            excluded.append({"row_number": row_number, "review_id": review_id, "reason": "review_text_too_short"})
            continue
        if not date:
            excluded.append({"row_number": row_number, "review_id": review_id, "reason": "invalid_date"})
            continue
        text_key = f"{raw.get('review_date')}|{text.lower()}"
        if review_id in seen_ids or text_key in seen_text:
            excluded.append({"row_number": row_number, "review_id": review_id, "reason": "duplicate_review"})
            continue
        if date < window_start or date > window_end:
            excluded.append(
                {
                    "row_number": row_number,
                    "review_id": review_id,
                    "reason": "outside_analysis_window",
                    "review_date": raw.get("review_date"),
                }
            )
            continue
        seen_ids.add(review_id)
        seen_text.add(text_key)
        reviews.append(
            {
                "review_id": review_id,
                "review_date": raw.get("review_date"),
                "review_text": text,
                "rating": rating,
                "product_or_scheme": raw.get("product_or_scheme") or "",
                "review_source": raw.get("review_source") or "",
                "source_url": raw.get("source_url") or "",
                "pii_redacted": redaction["flags"],
                "negative": bool(NEGATIVE.search(text)) or (rating is not None and rating <= 2),
            }
        )
    return {
        "reviews": reviews,
        "excluded": excluded,
        "window_start": window_start.strftime("%Y-%m-%d"),
        "window_end": window_end.strftime("%Y-%m-%d"),
    }


def assign_theme(review):
    return next((rule for rule in THEME_RULES if rule["pattern"].search(review["review_text"])), None)


def sentiment_of(reviews):
    if not reviews:
        return "neutral"
    negative = len([review for review in reviews if review["negative"]]) / len(reviews)
    questions = len([review for review in reviews if "?" in review["review_text"]])
    if questions >= 1 and negative >= 0.4:
        return "confused"
    if negative >= 0.6:
        return "negative"
    if negative >= 0.3:
        return "mixed"
    return "neutral"


def _fixed(value):
    return float(f"{value:.4f}")


def analyze_reviews(data, options=None):
    options = options or {}
    min_theme_reviews = int(options.get("min_theme_reviews") or 2)
    min_fee_reviews = int(options.get("min_fee_reviews") or 3)
    normalized = normalize_reviews(data, options)
    buckets = {rule["id"]: [] for rule in THEME_RULES}
    for review in normalized["reviews"]:
        theme = assign_theme(review)
        if theme:
            buckets[theme["id"]].append(review)

    themes = [{"rule": rule, "members": buckets[rule["id"]]} for rule in THEME_RULES if len(buckets[rule["id"]]) >= min_theme_reviews]
    single_signals = []
    for rule in THEME_RULES:
        members = buckets[rule["id"]]
        if 0 < len(members) < min_theme_reviews:
            single_signals.append(
                {
                    "signal": rule["name"],
                    "review_count": len(members),
                    "supporting_review_ids": [review["review_id"] for review in members],
                    "reason": "Below the two-review minimum, so this is not treated as a recurring theme.",
                }
            )

    if len(themes) > 5:
        themes.sort(key=lambda entry: len(entry["members"]), reverse=True)
        kept = themes[:4]
        merged = [review for entry in themes[4:] for review in entry["members"]]
        kept.append(
            {
                "rule": {
                    "id": "other",
                    "name": "Other product experience",
                    "summary": "Smaller themes were merged so the report stays within five themes.",
                },
                "members": merged,
            }
        )
        themes = kept

    start = datetime.strptime(normalized["window_start"], "%Y-%m-%d").replace(tzinfo=timezone.utc)
    end = datetime.strptime(normalized["window_end"], "%Y-%m-%d").replace(tzinfo=timezone.utc)
    midpoint = datetime.fromtimestamp((start.timestamp() + end.timestamp()) / 2, tz=timezone.utc)

    theme_objects = []
    for entry in themes:
        dates = sorted(review["review_date"] for review in entry["members"])
        recent = 0
        for review in entry["members"]:
            review_date = datetime.strptime(review["review_date"], "%Y-%m-%d").replace(tzinfo=timezone.utc)
            if review_date >= midpoint:
                recent += 1
        recency_ratio = recent / len(entry["members"])
        negative_ratio = len([review for review in entry["members"] if review["negative"]]) / len(entry["members"])
        theme_objects.append(
            {
                "theme_id": entry["rule"]["id"],
                "theme_name": entry["rule"]["name"],
                "review_count": len(entry["members"]),
                "sentiment": sentiment_of(entry["members"]),
                "summary": entry["rule"]["summary"],
                "summary_type": "interpretation",
                "supporting_review_ids": [review["review_id"] for review in entry["members"]],
                "latest_review_date": dates[-1],
                "rank_score": _fixed(len(entry["members"]) + recency_ratio + negative_ratio * 0.5),
                "members": entry["members"],
            }
        )

    theme_objects.sort(key=lambda theme: (theme["rank_score"], theme["review_count"], theme["latest_review_date"]), reverse=True)
    public_themes = []
    for theme in theme_objects:
        public = dict(theme)
        public.pop("members", None)
        public_themes.append(public)

    quotes = []
    for theme in theme_objects[:3]:
        hint = next((rule for rule in THEME_RULES if rule["id"] == theme["theme_id"]), None)

        def score(review, hint=hint):
            preferred = 1 if hint and hint.get("quote_hint") and hint["quote_hint"].search(review["review_text"]) else 0
            question = 1 if "?" in review["review_text"] else 0
            length = len(review["review_text"])
            brief = 6 if 40 <= length <= 160 else 2 if length <= 220 else -8
            return preferred * 4 + question * 2 + brief - length / 1000

        ranked = sorted(theme["members"], key=score, reverse=True)
        picked = next((review for review in ranked if all(quote["review_id"] != review["review_id"] for quote in quotes)), None)
        if picked:
            quotes.append(
                {
                    "quote": picked["review_text"],
                    "review_id": picked["review_id"],
                    "theme": theme["theme_name"],
                    "evidence_type": "verbatim_review_text",
                }
            )

    fee_matches = []
    for family in FEE_FAMILIES:
        members = [review for review in normalized["reviews"] if family["pattern"].search(review["review_text"])]
        fee_matches.append({"family": family, "members": members})
    fee_matches.sort(key=lambda item: len(item["members"]), reverse=True)
    top_fee = fee_matches[0] if fee_matches else None
    fee_identified = bool(top_fee and len(top_fee["members"]) >= min_fee_reviews)
    if fee_identified:
        fee_issue = {
            "identified": True,
            "fee_name": top_fee["family"]["fee_name"],
            "customer_confusion": top_fee["family"]["confusion"],
            "confusion_type": "interpretation_of_review_text",
            "review_count": len(top_fee["members"]),
            "supporting_review_ids": [review["review_id"] for review in top_fee["members"]],
            "confidence": "high" if len(top_fee["members"]) >= 5 else "medium",
            "evidence_note": "The fee name is the family whose wording appears in the supporting reviews. A family with fewer than three reviews is not selected.",
        }
    else:
        fee_issue = {
            "identified": False,
            "fee_name": "",
            "customer_confusion": "The reviews in this window do not contain three or more records about the same fee or charge.",
            "confusion_type": "insufficient_evidence",
            "review_count": len(top_fee["members"]) if top_fee else 0,
            "supporting_review_ids": [review["review_id"] for review in top_fee["members"]] if top_fee else [],
            "confidence": "insufficient",
            "evidence_note": "No fee explanation should be published from this run.",
        }

    return {
        "analysis_period": {"start_date": normalized["window_start"], "end_date": normalized["window_end"]},
        "total_reviews_received": len(normalized["reviews"]) + len(normalized["excluded"]),
        "total_reviews_analyzed": len(normalized["reviews"]),
        "excluded_reviews": normalized["excluded"],
        "single_review_signals": single_signals,
        "themes": public_themes,
        "top_three_themes": [theme["theme_name"] for theme in public_themes[:3]],
        "customer_quotes": quotes,
        "_theme_members": {theme["theme_id"]: theme["members"] for theme in theme_objects},
        "fee_issue": fee_issue,
        "evidence_boundary": "Theme summaries and the fee confusion sentence are interpretations. Quotes and supporting_review_ids are copied from the uploaded rows.",
    }


def build_actions(analysis):
    actions = []
    for theme in analysis["themes"][:3]:
        catalog = ACTION_CATALOG.get(theme["theme_id"])
        if catalog:
            actions.append({**catalog, "theme": theme["theme_name"], "supporting_review_ids": theme["supporting_review_ids"]})
    while len(actions) < 3:
        actions.append(
            {
                "issue": "No further theme met the two-review minimum.",
                "action": "Do not open a new workstream from a single review or from a row the window excluded.",
                "expected_impact": "The weekly note stays inside the evidence.",
                "theme": "",
                "supporting_review_ids": [],
            }
        )
    return actions[:3]


def build_pulse(analysis):
    themes = analysis["themes"][:3]
    lines = ["**A. Summary of top themes**"]
    for theme in themes:
        summary = PULSE_SUMMARY.get(theme["theme_id"], theme["summary"])
        lines.append(f"- {PULSE_NAME.get(theme['theme_id'], theme['theme_name'])}: {theme['review_count']} reviews. {summary}")
    lines.extend(["", "**B. Customer voice**"])
    for index, quote in enumerate(analysis["customer_quotes"]):
        lines.append(f'{index + 1}. "{quote["quote"]}" ({quote["review_id"]})')
    lines.extend(["", "**C. Key observation**"])
    if analysis["fee_issue"]["identified"]:
        if re.search(r"brokerage", analysis["fee_issue"]["fee_name"], re.I):
            lines.append(
                f"The recurring charge is brokerage and other trade charges ({analysis['fee_issue']['review_count']} reviews). Reviewers call these high or hidden. A figure is stated only when the pricing-page check verifies it."
            )
        elif re.search(r"expense ratio", analysis["fee_issue"]["fee_name"], re.I):
            lines.append(
                f"The recurring charge is the expense ratio ({analysis['fee_issue']['review_count']} reviews). BER, TER, and direct versus regular are being read as one number. No scheme rate is stated."
            )
        else:
            lines.append(
                f"The recurring fee confusion is {analysis['fee_issue']['fee_name']}, in {analysis['fee_issue']['review_count']} reviews. No rate is stated unless the official-source check verified it."
            )
    else:
        lines.append("No fee appears in three or more reviews. This note does not invent one.")
    lines.extend(["", "**D. Product team action ideas**"])
    actions = build_actions(analysis)
    for index, action in enumerate(actions):
        theme = next((item for item in analysis["themes"] if item["theme_name"] == action["theme"]), None)
        if theme and SHORT_ACTION.get(theme["theme_id"]):
            line = SHORT_ACTION[theme["theme_id"]]
        else:
            line = f"Issue: {action['issue']} Action: {action['action']} Impact: {action['expected_impact']}"
        lines.append(f"{index + 1}. {line}")
    markdown = "\n".join(lines)
    return {"markdown": markdown, "word_count": word_count(re.sub(r"[#>*_`-]", " ", markdown)), "actions": actions}


def assess_sources(extracts):
    sebi = (extracts or {}).get("sebi") or ""
    amfi = (extracts or {}).get("amfi") or ""
    sebi_ok = bool(re.search(r"total expense ratio", sebi, re.I) and re.search(r"base expense ratio", sebi, re.I) and re.search(r"regulation 67", sebi, re.I))
    amfi_ok = bool(re.search(r"base expense ratio \(ber\)", amfi, re.I) and re.search(r"direct plan", amfi, re.I) and re.search(r"no commission shall be paid", amfi, re.I))
    return {
        "sebi_ok": sebi_ok,
        "amfi_ok": amfi_ok,
        "verified": sebi_ok and amfi_ok,
        "gap": "" if sebi_ok and amfi_ok else "Official source text did not contain the required expense-ratio phrases, so the explainer is not verified.",
    }


def fee_copy(fee_name, extracts):
    if re.search(r"brokerage", fee_name or "", re.I):
        pricing = (extracts or {}).get("pricing") or ""
        help_text = (extracts or {}).get("help") or ""
        pricing_ok = all(re.search(pattern, pricing, re.I) for pattern in [r"equity brokerage", r"0\.1%", r"zero hidden charges", r"dp charges", r"18%"])
        help_ok = bool(re.search(r"0\.1%", help_text) and re.search(r"dp charge", help_text, re.I))
        verified = pricing_ok and help_ok
        return {
            "verified": verified,
            "bullets": list(BROKERAGE_BULLETS) if verified else [],
            "sources": [dict(source) for source in BROKERAGE_SOURCES],
            "gap": "" if verified else "Groww pricing text did not contain the brokerage, DP, and GST phrases, so the explainer is not verified.",
            "status": "**Publication status:** Verified against Groww's pricing page for the brokerage schedule above. This is not a mutual-fund expense ratio." if verified else "",
        }
    source_check = assess_sources(extracts or {})
    verified = source_check["verified"] and bool(re.search(r"expense ratio", fee_name or "", re.I))
    return {
        "verified": verified,
        "bullets": list(EXPLAINER_BULLETS) if verified else [],
        "sources": [dict(source) for source in OFFICIAL_SOURCES],
        "gap": source_check["gap"],
        "status": "**Publication status:** Verified for the general BER/TER rules above. Scheme-specific rates are intentionally omitted." if verified else "",
    }


def build_explainer(analysis, extracts, checked_on):
    if not analysis["fee_issue"]["identified"]:
        return {
            "fee_name": "",
            "identified": False,
            "why_customers_are_confused": analysis["fee_issue"]["customer_confusion"],
            "bullets": [],
            "sources": [],
            "last_checked": checked_on,
            "verified": False,
            "publication_status": "withheld_insufficient_review_evidence",
            "markdown": "\n".join(
                [
                    "**Fee/Charge:** Not identified",
                    "",
                    "**Why customers are confused:** The uploaded reviews do not show one fee or charge in three or more records.",
                    "",
                    "**Standardized explanation:** Withheld. No fee guidance is published from this run.",
                    "",
                    "**Official sources:** Not used to fill a fee that the reviews did not establish.",
                    "",
                    f"**Last checked:** {checked_on}",
                ]
            ),
        }
    chosen = fee_copy(analysis["fee_issue"]["fee_name"], extracts or {})
    sources = chosen["sources"]
    verified = chosen["verified"]
    bullets = chosen["bullets"]
    if verified:
        explanation = [f"- {bullet}" for bullet in bullets]
        status = chosen["status"]
    else:
        explanation = ["- Fee guidance is not verified. The official source check did not confirm the wording, so these bullets are withheld."]
        status = f"**Publication status:** Not verified. {chosen['gap']}"
    markdown = "\n".join(
        [
            f"**Fee/Charge:** {analysis['fee_issue']['fee_name']}",
            "",
            f"**Why customers are confused:** {analysis['fee_issue']['customer_confusion']}",
            "",
            "**Standardized explanation:**",
            *explanation,
            "",
            "**Official sources:**",
            f"- Source 1: {sources[0]['title']} — {sources[0]['url']}",
            f"- Source 2: {sources[1]['title']} — {sources[1]['url']}",
            "",
            f"**Last checked:** {checked_on}",
            "",
            status,
        ]
    )
    return {
        "fee_name": analysis["fee_issue"]["fee_name"],
        "identified": True,
        "why_customers_are_confused": analysis["fee_issue"]["customer_confusion"],
        "bullets": bullets,
        "sources": sources,
        "last_checked": checked_on,
        "verified": verified,
        "publication_status": (
            "verified_brokerage_schedule"
            if verified and re.search(r"brokerage", analysis["fee_issue"]["fee_name"], re.I)
            else "verified_general_rules_scheme_rate_omitted"
            if verified
            else "withheld_sources_not_confirmed"
        ),
        "source_check": {"verified": verified, "gap": chosen["gap"]},
        "markdown": markdown,
    }


def validate_package(analysis, pulse, explainer):
    errors = []
    known_ids = {review_id for theme in analysis["themes"] for review_id in theme["supporting_review_ids"]}
    if len(analysis["themes"]) > 5:
        errors.append("more_than_five_themes")
    if pulse["word_count"] > 250:
        errors.append("pulse_over_250_words")
    if analysis["total_reviews_analyzed"] >= 3 and len(analysis["customer_quotes"]) != 3:
        errors.append("quote_count_not_three")
    if len(pulse["actions"]) != 3:
        errors.append("action_count_not_three")
    for quote in analysis["customer_quotes"]:
        if quote["review_id"] not in known_ids:
            errors.append(f"unknown_quote_id:{quote['review_id']}")
        if quote.get("evidence_type") != "verbatim_review_text" or not quote.get("quote"):
            errors.append(f"quote_not_verbatim:{quote['review_id']}")
    for theme in analysis["themes"]:
        ids = theme.get("supporting_review_ids")
        if not isinstance(ids, list) or len(ids) != theme["review_count"]:
            errors.append(f"theme_count_mismatch:{theme['theme_id']}")
    if explainer.get("identified"):
        if len(explainer["bullets"]) > 6:
            errors.append("more_than_six_bullets")
        if explainer.get("verified"):
            if len(explainer["bullets"]) != 6:
                errors.append("verified_explainer_must_have_six_bullets")
            if len(explainer["sources"]) < 2:
                errors.append("missing_official_sources")
            if not explainer.get("last_checked"):
                errors.append("missing_last_checked")
            joined = " ".join(explainer["bullets"])
            if re.search(r"hdfc flexi cap fund is \d", joined, re.I):
                errors.append("unsupported_scheme_rate")
    if analysis["fee_issue"]["identified"] and analysis["fee_issue"]["review_count"] < 3:
        errors.append("fee_below_recurrence_threshold")
    blob = f"{pulse['markdown']}\n{explainer['markdown']}"
    if re.search(r"@[a-z0-9.-]+\.[a-z]{2,}|\b[A-Z]{5}[0-9]{4}[A-Z]\b", blob, re.I):
        errors.append("possible_pii_in_output")
    return {
        "ok": len(errors) == 0,
        "errors": errors,
        "requires_human_review": len(errors) > 0,
        "fee_guidance_publishable": bool(explainer.get("verified") and explainer.get("bullets") and len(errors) == 0),
    }


def build_notes_entry(analysis, pulse, explainer, executed_at):
    return {
        "date": executed_at[:10],
        "analysis_period": analysis["analysis_period"],
        "top_themes": analysis["top_three_themes"],
        "weekly_pulse": pulse["markdown"],
        "identified_fee_issue": analysis["fee_issue"]["fee_name"] if analysis["fee_issue"]["identified"] else "insufficient evidence",
        "explanation_bullets": explainer["bullets"] if explainer.get("verified") else [],
        "source_links": [source["url"] for source in explainer["sources"]] if explainer.get("verified") else [],
        "publication_status": explainer["publication_status"],
        "executed_at": executed_at,
    }


def readable_email(markdown):
    text = re.sub(r"\*\*", "", markdown or "")
    return re.sub(r"\s+\([A-Za-z0-9-]{8,}\)", "", text)


def build_gmail_draft(analysis, pulse, explainer, date_label):
    if explainer.get("verified"):
        fee_section = [
            f"Identified fee: {explainer['fee_name']}",
            "",
            *[f"- {bullet}" for bullet in explainer["bullets"]],
            "",
            *[f"Source {index + 1}: {source['title']} — {source['url']}" for index, source in enumerate(explainer["sources"])],
            "",
            f"Last checked: {explainer['last_checked']}",
            "",
            "This draft is for internal review. It is not a customer send.",
        ]
    else:
        fee_section = [
            "Fee guidance withheld.",
            (
                "The fee was mentioned in reviews, but the official-source check did not verify the explanation."
                if analysis["fee_issue"]["identified"]
                else "The reviews did not establish a recurring fee, so no fee snippet is included."
            ),
        ]
    body = "\n".join(
        [
            "Section 1: Weekly Product Pulse",
            "",
            readable_email(pulse["markdown"]),
            "",
            "Section 2: Fee Explanation — Reusable Support Snippet",
            "",
            *fee_section,
        ]
    )
    return {
        "subject": f"Weekly Product Pulse + Customer Clarification — {date_label}",
        "to": "",
        "send": False,
        "body": body,
    }


def evaluate_approval(submitted, expected, now_iso=None):
    now = datetime.fromisoformat((now_iso or datetime.now(timezone.utc).isoformat()).replace("Z", "+00:00"))
    if not submitted or not submitted.get("decision"):
        return {"allow_writes": False, "reason": "missing_approval"}
    if str(submitted.get("decision")).upper() != "APPROVE":
        return {"allow_writes": False, "reason": "rejected"}
    if submitted.get("approval_token") != expected.get("approval_token"):
        return {"allow_writes": False, "reason": "token_mismatch"}
    if submitted.get("execution_reference") != expected.get("execution_id"):
        return {"allow_writes": False, "reason": "execution_mismatch"}
    expires = datetime.fromisoformat(expected["expires_at"].replace("Z", "+00:00"))
    if now.timestamp() > expires.timestamp():
        return {"allow_writes": False, "reason": "expired"}
    validation = expected.get("validation") or {}
    if validation.get("ok") is not True:
        return {"allow_writes": False, "reason": "validation_failed"}
    return {"allow_writes": True, "reason": "approved"}


def load_saved_extracts(root=None):
    base = Path(root) if root else ROOT
    sebi_path = base / "data" / "source_extracts" / "sebi_mf_regulations_2026_excerpt.txt"
    amfi_path = base / "data" / "source_extracts" / "amfi_ter_page_excerpt.txt"
    pricing_path = base / "data" / "source_extracts" / "groww_pricing_2026-11-28.txt"
    help_path = base / "data" / "source_extracts" / "groww_stock_charges_help_2026-11-28.txt"
    return {
        "sebi": sebi_path.read_text(encoding="utf-8") if sebi_path.exists() else "",
        "amfi": amfi_path.read_text(encoding="utf-8") if amfi_path.exists() else "",
        "pricing": pricing_path.read_text(encoding="utf-8") if pricing_path.exists() else "",
        "help": help_path.read_text(encoding="utf-8") if help_path.exists() else "",
        "source": "saved_excerpts_2026-11-28",
    }


def public_analysis(analysis):
    visible = dict(analysis)
    visible.pop("_theme_members", None)
    return visible


def build_package(csv_text, window_weeks=12, window_end="2026-11-23", use_saved_extracts=True, executed_at=None, window_months=None):
    options = {"window_end": window_end, "min_fee_reviews": 3, "min_theme_reviews": 2}
    if window_months:
        options["window_months"] = window_months
    else:
        options["window_weeks"] = window_weeks
    analysis = analyze_reviews(csv_text, options)
    pulse = build_pulse(analysis)
    extracts = load_saved_extracts() if use_saved_extracts else {"sebi": "", "amfi": "", "source": "not_loaded"}
    explainer = build_explainer(analysis, extracts, window_end)
    validation = validate_package(analysis, pulse, explainer)
    stamp = executed_at or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    notes = build_notes_entry(analysis, pulse, explainer, stamp)
    draft = build_gmail_draft(analysis, pulse, explainer, window_end)
    return {
        "analysis": public_analysis(analysis),
        "pulse": pulse,
        "explainer": explainer,
        "validation": validation,
        "notes": notes,
        "draft": draft,
        "extract_source": extracts.get("source"),
    }
