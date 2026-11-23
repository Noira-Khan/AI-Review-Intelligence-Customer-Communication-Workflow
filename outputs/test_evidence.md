# Testing evidence

Simulated local test run. Not an n8n execution.

## How to read this file

These checks were run locally with `node scripts/run_tests.js` on 2026-11-23. They simulate the workflow rules. They are not an execution of the imported n8n workflow, and they did not call Google Docs, Gmail, or an MCP server.

## Valid CSV

19 reviews stayed inside 2026-08-31 to 2026-11-23. Fee: Expense ratio (base expense ratio and total expense ratio). Supporting reviews: 9.

## Duplicate, invalid, cap, no-fee, sources, approval, retry

The assertions above passed for duplicate exclusion, missing text, the five-theme cap, insufficient fee evidence, withheld guidance when source text is missing, rejected and missing approval, expired and mismatched tokens, duplicate-write prevention, Gmail failure without sending, and document failure that remains retryable.
