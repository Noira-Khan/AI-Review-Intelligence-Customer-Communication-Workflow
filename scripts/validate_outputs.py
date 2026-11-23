"""Check the generated pulse and fee explainer files.

Run scripts/run_local.js first. This does not call n8n.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path


def words(text: str) -> int:
    return len(re.sub(r"[#>*_`-]", " ", text).split())


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    pulse = (root / "outputs" / "weekly_product_pulse.md").read_text(encoding="utf-8")
    explainer = (root / "outputs" / "fee_explainer.md").read_text(encoding="utf-8")
    analysis = json.loads((root / "outputs" / "sample_analysis.json").read_text(encoding="utf-8"))
    errors: list[str] = []
    count = words(pulse)
    if count > 250:
        errors.append(f"pulse has {count} words")
    if len(analysis.get("themes", [])) > 5:
        errors.append("more than five themes")
    if len(analysis.get("customer_quotes", [])) != 3:
        errors.append("expected three quotes")
    if pulse.count("Issue:") < 3:
        errors.append("expected three action ideas")
    section = explainer.split("**Standardized explanation:**", 1)[-1].split("**Official sources:**", 1)[0]
    bullets = [line for line in section.splitlines() if line.startswith("- ")]
    if len(bullets) > 6:
        errors.append("more than six explainer bullets")
    if "2026-11-23" not in explainer:
        errors.append("missing last-checked date")
    if explainer.count("http") < 2:
        errors.append("expected two source URLs")
    for quote in analysis.get("customer_quotes", []):
        if quote["quote"] not in pulse:
            errors.append(f"quote missing from pulse: {quote['review_id']}")
        if quote["review_id"] not in json.dumps(analysis):
            errors.append(f"quote id missing: {quote['review_id']}")
    if re.search(r"hdfc flexi cap fund is \d", explainer, re.I):
        errors.append("unsupported scheme rate")
    if errors:
        print("Output validation failed:")
        for error in errors:
            print(f"- {error}")
        return 1
    print(f"Outputs passed. Pulse words: {count}. Fee identified: {analysis['fee_issue']['identified']}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
