"""Check a review CSV for columns, duplicates, and unusable rows.

This is the local guard for the sample file. The same rules are in
scripts/analysis_core.js, which the n8n Code nodes inline.
"""

from __future__ import annotations

import csv
import sys
from pathlib import Path


REQUIRED = ("review_id", "review_date", "review_text")


def validate(path: Path) -> list[str]:
    issues: list[str] = []
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        fields = [name.strip().lower() for name in (reader.fieldnames or [])]
        for column in REQUIRED:
            if column not in fields:
                issues.append(f"missing column: {column}")
        seen: set[str] = set()
        for index, row in enumerate(reader, start=2):
            normalized = {key.strip().lower(): (value or "").strip() for key, value in row.items() if key}
            review_id = normalized.get("review_id", "")
            text = normalized.get("review_text", "")
            if not review_id:
                issues.append(f"row {index}: missing review_id")
                continue
            if review_id in seen:
                issues.append(f"duplicate review_id {review_id} (workflow excludes this row)")
            seen.add(review_id)
            if not text:
                issues.append(f"row {index}: missing review_text")
    return issues


def main() -> int:
    target = Path(sys.argv[1] if len(sys.argv) > 1 else "data/sample_reviews.csv")
    issues = validate(target)
    blocking = [issue for issue in issues if not issue.startswith("duplicate review_id")]
    if issues:
        print(f"{target} notes:")
        for issue in issues:
            print(f"- {issue}")
    if blocking:
        print(f"{target} failed.")
        return 1
    print(f"{target} passed. Duplicate ids, if any, are left for the workflow to drop.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
