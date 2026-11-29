"""Groww Fund Facts weekly product pulse.

Deploy on Streamlit Community Cloud with main file `streamlit_app.py`.
The app builds the pulse locally. It does not append a Google Doc or send email.
Optional: set N8N_WEBHOOK_URL in secrets to hand the same CSV to the n8n workflow.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import streamlit as st

from app.analysis import (
    EXCLUSION_LABELS,
    ROOT,
    build_package,
    evaluate_approval,
    shift_months,
    parse_iso_date,
)

SAMPLE_PATH = ROOT / "data" / "sample_reviews.csv"
WINDOW_END = "2026-11-28"
WINDOW_MONTHS = 1
WINDOW_START = shift_months(parse_iso_date(WINDOW_END), WINDOW_MONTHS).strftime("%Y-%m-%d")
CSV_PATTERN = """review_id,review_date,review_text,rating,product_or_scheme,review_source
RV-001,2026-11-12,Brokerage on this equity order was higher than the pricing page.,2,Groww app,Google Play
RV-002,2026-11-18,The app showed a different expense ratio than the fund house page.,3,HDFC Flexi Cap direct,Google Play"""
FIXTURES = {
    "Invalid rows (dates, duplicates, short text)": ROOT / "data" / "fixtures" / "invalid_rows.csv",
    "No recurring fee": ROOT / "data" / "fixtures" / "no_fee_reviews.csv",
    "Six themes, capped at five": ROOT / "data" / "fixtures" / "six_theme_synthetic.csv",
}

REASON_COPY = {
    "missing_approval": "No decision was submitted. Nothing is written.",
    "rejected": "Rejected. The Doc append and the Gmail draft stay off.",
    "token_mismatch": "The approval token does not match this package.",
    "execution_mismatch": "The execution reference does not match this package.",
    "expired": "The 72-hour approval window has passed.",
    "validation_failed": "Validation did not pass, so approval cannot publish this package.",
    "approved": "The gate would allow the n8n Doc append and Gmail draft. This app does not perform those writes.",
}


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def webhook_url() -> str:
    typed = st.session_state.get("webhook_url", "").strip()
    if typed:
        return typed
    try:
        secret = st.secrets.get("N8N_WEBHOOK_URL", "")
    except Exception:
        secret = ""
    return str(secret or "").strip()


def render_header() -> None:
    st.markdown(
        """
        <style>
          .stApp { background: #EEF3F0; }
          header[data-testid="stHeader"] { background: transparent; }
          .block-container { padding-top: 1.4rem; max-width: 1120px; }
          section[data-testid="stSidebar"] { background: #10241C; color: #E7F3ED; }
          section[data-testid="stSidebar"] h1,
          section[data-testid="stSidebar"] h2,
          section[data-testid="stSidebar"] h3,
          section[data-testid="stSidebar"] [data-testid="stWidgetLabel"] p,
          section[data-testid="stSidebar"] [data-testid="stRadio"] p,
          section[data-testid="stSidebar"] [data-testid="stSlider"] p,
          section[data-testid="stSidebar"] [data-testid="stToggle"] p,
          section[data-testid="stSidebar"] [data-testid="stCaptionContainer"] p,
          section[data-testid="stSidebar"] .stMarkdown p { color: #E7F3ED; }
          section[data-testid="stSidebar"] input {
            color: #10241C !important;
            -webkit-text-fill-color: #10241C !important;
            background-color: #FFFFFF !important;
            caret-color: #10241C !important;
            font-weight: 700 !important;
          }
          .gf-end-label { color: #E7F3ED; font-weight: 600; margin: 0.15rem 0 0.3rem; font-size: 0.9rem; }
          .gf-end-date {
            background: #FFFFFF;
            color: #10241C;
            -webkit-text-fill-color: #10241C;
            border-radius: 8px;
            padding: 0.55rem 0.75rem;
            font-size: 1.05rem;
            font-weight: 750;
            letter-spacing: 0.01em;
            margin: 0 0 0.35rem;
          }
          .gf-hero {
            background: linear-gradient(120deg, #0B3D2E 0%, #0B8F6A 72%);
            color: #F4FBF8;
            border-radius: 18px;
            padding: 1.35rem 1.5rem 1.2rem;
            margin-bottom: 1rem;
            box-shadow: 0 10px 28px rgba(11, 61, 46, 0.16);
          }
          .gf-kicker { color: #B7E4D2; font-weight: 700; letter-spacing: 0.08em; font-size: 0.72rem; text-transform: uppercase; margin: 0 0 0.35rem; }
          .gf-title { color: #FFFFFF; font-size: 2.05rem; font-weight: 750; line-height: 1.05; margin: 0; letter-spacing: -0.03em; }
          .gf-sub { color: #E4F6EE; margin: 0.55rem 0 0; max-width: 760px; line-height: 1.45; font-size: 0.98rem; }
          div[data-testid="stMetric"] {
            background: #FFFFFF;
            border: 1px solid #D7E4DD;
            border-top: 4px solid #0B8F6A;
            border-radius: 14px;
            padding: 0.7rem 0.95rem 0.85rem;
            box-shadow: 0 1px 2px rgba(16, 36, 28, 0.04);
          }
          div[data-testid="stMetric"] label { color: #5C6B66; }
          div[data-testid="stMetric"] [data-testid="stMetricValue"] { color: #10241C; font-size: 1.85rem; }
          .stTabs [data-baseweb="tab-list"] { gap: 0.35rem; background: #FFFFFF; border-radius: 12px; padding: 0.3rem; border: 1px solid #D7E4DD; }
          .stTabs [data-baseweb="tab"] { border-radius: 9px; }
          .stTextInput input, .stDateInput input { font-variant-ligatures: none; }
          div[data-testid="stVerticalBlockBorderWrapper"] { background: #FFFFFF; border-radius: 16px; }
        </style>
        <div class="gf-hero">
          <p class="gf-kicker">Groww app reviews</p>
          <p class="gf-title">Weekly product pulse</p>
          <p class="gf-sub">Play Store reviews become one internal note and one fee explanation. Approving the n8n form writes the Google Doc and creates a Gmail draft. This page never sends the email.</p>
        </div>
        """,
        unsafe_allow_html=True,
    )


def chosen_csv() -> tuple[str, str]:
    source = st.session_state.get("source_choice", "Sample reviews")
    if source == "Upload a CSV":
        upload = st.session_state.get("uploaded_csv")
        if upload is None:
            return "", "No file uploaded"
        return upload.getvalue().decode("utf-8-sig"), upload.name
    if source == "Fixture":
        label = st.session_state.get("fixture_choice")
        path = FIXTURES[label]
        return read_text(path), path.name
    return read_text(SAMPLE_PATH), SAMPLE_PATH.name


def render_metrics(package: dict) -> None:
    analysis = package["analysis"]
    fee = analysis["fee_issue"]
    validation = package["validation"]
    columns = st.columns(4)
    columns[0].metric("Reviews analyzed", analysis["total_reviews_analyzed"])
    columns[1].metric("Excluded", len(analysis["excluded_reviews"]))
    columns[2].metric("Themes", len(analysis["themes"]))
    fee_value = str(fee["review_count"]) if fee["identified"] else "None"
    columns[3].metric("Fee evidence", fee_value)
    render_exclusion_note(analysis)
    if validation["ok"] and package["explainer"].get("verified"):
        fee_name = package["explainer"].get("fee_name") or ""
        if "brokerage" in fee_name.lower():
            st.success("Validation passed. Fee guidance is the Groww brokerage schedule from the pricing page.")
        else:
            st.success("Validation passed. Fee guidance is limited to the general BER and TER rules. No scheme rate is stated.")
    elif validation["ok"]:
        st.warning("Validation passed, and the fee bullets are withheld because the source check did not verify them.")
    else:
        st.error("Validation failed: " + ", ".join(validation["errors"]))


def render_exclusion_note(analysis: dict) -> None:
    excluded = analysis.get("excluded_reviews") or []
    if not excluded:
        return
    from collections import Counter

    counts = Counter(item.get("reason") for item in excluded)
    bits = []
    for reason, count in counts.most_common():
        label = EXCLUSION_LABELS.get(reason, str(reason))
        bits.append(f"{count:,} {label[0].lower()}{label[1:]}")
    st.caption(
        "Excluded rows outnumber analyzed rows because most lines are too short to support a theme or a fee claim. "
        + "Breakdown: "
        + "; ".join(bits)
        + "."
    )


def render_csv_guide() -> None:
    st.markdown("**CSV pattern**")
    st.markdown(
        f"Header row required. One review per line. `review_date` is `YYYY-MM-DD` and must fall from **{WINDOW_START}** through **{WINDOW_END}**. "
        "`review_text` must be at least 15 characters. `rating`, when present, is a whole number from 1 to 5. "
        "A repeated `review_id`, or the same text on the same date, is dropped."
    )
    st.code(CSV_PATTERN, language="text")
    st.caption("Aliases also work: id, date, text or review, stars, scheme, source. Optional columns: source_url, public_handle, dataset_note.")


def render_themes(analysis: dict) -> None:
    if not analysis["themes"]:
        st.info("No theme reached two reviews in this window.")
        return
    rows = []
    for theme in analysis["themes"]:
        rows.append(
            {
                "Theme": theme["theme_name"],
                "Reviews": theme["review_count"],
                "Sentiment": theme["sentiment"],
                "Latest": theme["latest_review_date"],
                "Review ids": ", ".join(theme["supporting_review_ids"]),
            }
        )
    st.dataframe(rows, width="stretch", hide_index=True)
    for theme in analysis["themes"]:
        st.markdown(f"**{theme['theme_name']}.** {theme['summary']}")


def render_excluded(analysis: dict) -> None:
    if not analysis["excluded_reviews"]:
        st.caption("Every row in the file was kept.")
        return
    rows = []
    for item in analysis["excluded_reviews"]:
        rows.append(
            {
                "Row": item.get("row_number"),
                "Review id": item.get("review_id") or "—",
                "Reason": EXCLUSION_LABELS.get(item.get("reason"), item.get("reason")),
                "Date": item.get("review_date", ""),
            }
        )
    st.dataframe(rows, width="stretch", hide_index=True)
    if analysis["single_review_signals"]:
        st.markdown("**Seen once, not treated as a theme**")
        for signal in analysis["single_review_signals"]:
            ids = ", ".join(signal["supporting_review_ids"])
            st.markdown(f"- {signal['signal']} ({signal['review_count']}: {ids})")


def render_approval(package: dict) -> None:
    st.markdown(
        "This panel uses the same allow/refuse rules as the n8n gate. "
        "Submitting it here only labels the decision. It does not append a Google Doc and it does not create or send a Gmail message."
    )
    expected = st.session_state.get("local_approval") or {}
    st.code(
        "\n".join(
            [
                f"Execution reference: {expected.get('execution_id', '')}",
                f"Approval token: {expected.get('approval_token', '')}",
                f"Expires: {expected.get('expires_at', '')}",
            ]
        ),
        language=None,
    )
    with st.form("approval_sim"):
        decision = st.radio("Decision", ["APPROVE", "REJECT"], horizontal=True)
        token = st.text_input("Approval token", value=expected.get("approval_token", ""))
        execution = st.text_input("Execution reference", value=expected.get("execution_id", ""))
        submitted = st.form_submit_button("Check the gate")
    if submitted:
        result = evaluate_approval(
            {"decision": decision, "approval_token": token, "execution_reference": execution},
            expected,
        )
        st.session_state["gate_result"] = result
    result = st.session_state.get("gate_result")
    if not result:
        return
    message = REASON_COPY.get(result["reason"], result["reason"])
    if result["allow_writes"]:
        st.success(message)
    else:
        st.warning(message)


def post_to_n8n(csv_text: str, window_end: str) -> None:
    import requests

    url = webhook_url()
    if not url:
        st.warning("Add the n8n production webhook URL in the sidebar, or set N8N_WEBHOOK_URL in the app secrets.")
        return
    payload = {
        "csv": csv_text,
        "window_months": WINDOW_MONTHS,
        "window_weeks": 4,
        "window_end": window_end,
        "llm_base_url": "https://api.groq.com/openai/v1",
    }
    model = st.session_state.get("llm_model", "").strip()
    doc_id = st.session_state.get("google_doc_id", "").strip()
    if model:
        payload["llm_model"] = model
    if doc_id:
        payload["google_doc_id"] = doc_id
    try:
        response = requests.post(url, json=payload, timeout=180)
    except requests.RequestException as exc:
        st.error(f"The webhook request failed: {exc}")
        return
    st.session_state["n8n_status"] = response.status_code
    try:
        body = response.json()
    except ValueError:
        body = {"raw": response.text[:4000]}
    st.session_state["n8n_body"] = body


def form_link(body: dict) -> str:
    approval = body.get("approval") or {}
    return str(
        body.get("form_url")
        or approval.get("form_url")
        or approval.get("resume_url")
        or approval.get("resumeUrl")
        or body.get("resume_url")
        or ""
    ).strip()


def render_n8n() -> None:
    status = st.session_state.get("n8n_status")
    body = st.session_state.get("n8n_body")
    if status is None:
        return
    if not isinstance(body, dict):
        st.error(f"n8n returned HTTP {status}.")
        st.json(body)
        return
    link = form_link(body)
    if status >= 400:
        st.error(f"n8n returned HTTP {status}.")
    elif link:
        st.success("n8n is waiting. Open the approval form, choose APPROVE, and the Gmail draft is created.")
        st.link_button("Open the approval form", link, type="primary")
        st.caption(link)
    else:
        st.warning(f"n8n returned HTTP {status}, but the response had no form link.")
    fee = ((body.get("notes") or {}).get("identified_fee_issue")) or ((body.get("analysis") or {}).get("fee_issue") or {}).get("fee_name")
    validation = body.get("validation") or {}
    if fee or validation:
        st.write({"fee": fee, "validation_ok": validation.get("ok")})
    approval = body.get("approval") or {}
    if approval:
        st.write(
            {
                "execution_id": approval.get("execution_id"),
                "approval_token": approval.get("approval_token"),
                "expires_at": approval.get("expires_at"),
            }
        )
    with st.expander("What n8n returned"):
        st.json(body)


def ensure_local_token(package: dict) -> None:
    signature = json.dumps(
        {
            "period": package["analysis"]["analysis_period"],
            "analyzed": package["analysis"]["total_reviews_analyzed"],
            "fee": package["analysis"]["fee_issue"].get("fee_name"),
            "ok": package["validation"]["ok"],
        },
        sort_keys=True,
    )
    current = st.session_state.get("local_approval") or {}
    if current.get("signature") == signature:
        current["validation"] = package["validation"]
        st.session_state["local_approval"] = current
        return
    now = datetime.now(timezone.utc)
    token = secrets_token()
    st.session_state["local_approval"] = {
        "signature": signature,
        "execution_id": f"local-{now.strftime('%H%M%S')}",
        "approval_token": token,
        "expires_at": (now + timedelta(hours=72)).strftime("%Y-%m-%dT%H:%M:%S.000Z"),
        "validation": package["validation"],
    }
    st.session_state.pop("gate_result", None)


def secrets_token() -> str:
    import secrets

    return secrets.token_hex(8)


def main() -> None:
    st.set_page_config(page_title="Groww Fund Facts — Weekly product pulse", page_icon="📈", layout="wide")
    render_header()

    if "webhook_url" not in st.session_state:
        st.session_state["webhook_url"] = "https://nextleap1.app.n8n.cloud/webhook/hdfc-mf-weekly"
    google_doc_id = "1OY0nPHh3dYpw1pzXQWbxMRH32Hfvr_1zSNXXOb6mGJ8"
    if st.session_state.get("google_doc_id_pin") != google_doc_id:
        st.session_state["google_doc_id"] = google_doc_id
        st.session_state["google_doc_id_pin"] = google_doc_id
    if "source_choice" not in st.session_state:
        st.session_state["source_choice"] = "Sample reviews"

    with st.sidebar:
        st.header("Reviews")
        st.radio("Source", ["Sample reviews", "Upload a CSV", "Fixture"], key="source_choice")
        if st.session_state["source_choice"] == "Upload a CSV":
            st.file_uploader("CSV file", type=["csv"], key="uploaded_csv")
            render_csv_guide()
        if st.session_state["source_choice"] == "Fixture":
            st.selectbox("Fixture", list(FIXTURES), key="fixture_choice")
        st.markdown("**Analysis window**")
        st.markdown("Fixed at 1 month. This is not adjustable.")
        st.markdown(
            f'<p class="gf-end-date" style="background:#FFFFFF;color:#10241C;-webkit-text-fill-color:#10241C;">{WINDOW_START} to {WINDOW_END}</p>',
            unsafe_allow_html=True,
        )
        use_extracts = st.toggle("Use saved official excerpts", value=True)
        build = st.button("Build the weekly package", type="primary", use_container_width=True)

    cached = st.session_state.get("package") or {}
    cached_period = (cached.get("analysis") or {}).get("analysis_period") or {}
    if cached and (cached_period.get("start_date") != WINDOW_START or cached_period.get("end_date") != WINDOW_END):
        st.session_state["package"] = None

    if st.session_state.get("package") is None and st.session_state.get("source_choice") == "Sample reviews" and not build:
        csv_text, label = chosen_csv()
        package = build_package(
            csv_text,
            window_months=WINDOW_MONTHS,
            window_end=WINDOW_END,
            use_saved_extracts=use_extracts,
        )
        package["source_label"] = label
        st.session_state["package"] = package
        st.session_state["csv_text"] = csv_text

    if build:
        csv_text, label = chosen_csv()
        if not csv_text.strip():
            st.warning("Choose a CSV before building the package.")
        else:
            package = build_package(
                csv_text,
                window_months=WINDOW_MONTHS,
                window_end=WINDOW_END,
                use_saved_extracts=use_extracts,
            )
            package["source_label"] = label
            st.session_state["package"] = package
            st.session_state["csv_text"] = csv_text
            st.session_state.pop("n8n_status", None)
            st.session_state.pop("n8n_body", None)

    package = st.session_state.get("package")
    if not package:
        st.info("Choose a review file, then build the package. The sample is the Play Store set ending 28 November 2026.")
        return

    ensure_local_token(package)
    analysis = package["analysis"]
    period = analysis["analysis_period"]
    st.caption(
        f"{package.get('source_label', 'CSV')} · {period['start_date']} to {period['end_date']} · "
        f"{analysis['total_reviews_received']} rows received · "
        f"{'saved excerpts' if str(package.get('extract_source', '')).startswith('saved_excerpts') else 'source excerpts not loaded'}"
    )
    render_metrics(package)

    pulse_tab, fee_tab, theme_tab, draft_tab, approval_tab, n8n_tab = st.tabs(
        ["Pulse", "Fee explainer", "Themes and exclusions", "Draft preview", "Approval gate", "Send to n8n"]
    )
    with pulse_tab:
        st.markdown(package["pulse"]["markdown"])
        st.caption(f"{package['pulse']['word_count']} words. The limit is 250.")
        st.download_button(
            "Download pulse",
            data=package["pulse"]["markdown"] + "\n",
            file_name="weekly_product_pulse.md",
            mime="text/markdown",
        )
    with fee_tab:
        fee = analysis["fee_issue"]
        if fee["identified"]:
            st.markdown(f"**{fee['fee_name']}** · {fee['review_count']} reviews · confidence {fee['confidence']}")
        st.markdown(package["explainer"]["markdown"])
        st.caption(fee.get("evidence_note", ""))
        st.download_button(
            "Download explainer",
            data=package["explainer"]["markdown"] + "\n",
            file_name="fee_explainer.md",
            mime="text/markdown",
        )
    with theme_tab:
        render_themes(analysis)
        st.divider()
        render_excluded(analysis)
        st.caption(analysis["evidence_boundary"])
    with draft_tab:
        draft = package["draft"]
        st.markdown(f"**Subject:** {draft['subject']}")
        st.caption("No recipient. This is the draft text. Nothing is sent from this page.")
        st.text_area("Draft body", draft["body"], height=420, disabled=True, label_visibility="collapsed")
        notes = json.dumps(package["notes"], indent=2)
        st.download_button("Download notes entry", data=notes, file_name="notes_entry.json", mime="application/json")
    with approval_tab:
        render_approval(package)
    with n8n_tab:
        with st.container(border=True):
            st.markdown("**Send this package to n8n**")
            st.caption("One click posts the reviews. The approval link appears in this panel. Approving it in n8n writes the Doc and creates the Gmail draft.")
            st.text_input("Webhook URL", key="webhook_url")
            left, right = st.columns(2)
            with left:
                st.text_input("Google Doc id", key="google_doc_id")
            with right:
                st.text_input("LLM model id", key="llm_model", placeholder="Leave blank")
            if st.button("Send reviews and get the approval link", type="primary"):
                post_to_n8n(st.session_state.get("csv_text", ""), period["end_date"])
            render_n8n()


if __name__ == "__main__":
    main()
