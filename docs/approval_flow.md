# Approval flow

The gate is the **Human approval form** Wait node in `workflows/complete_workflow.json`. It is not a label on a button. The Google Docs node and the Gmail node are connected only through the true output of **Approved and valid?**.

## What the caller receives before the wait

**Return package to caller** sends:

- weekly pulse markdown
- fee explainer markdown
- official source links
- validation status
- `approval.execution_id`
- `approval.approval_token`
- `approval.expires_at` (72 hours from the run)

The same package is stored in workflow static data at `packages[<execution id>]`.

## What the person submits

On the form attached to the waiting execution:

| Field | Required value |
|---|---|
| Decision | `APPROVE` or `REJECT` |
| Approval token | The token from the webhook response |
| Execution reference | The execution id from the webhook response |

The resume URL is shown on the waiting execution. In n8n it is `$execution.resumeUrl` while **Human approval form** is the waiting node. This repository could not open the n8n instance, so the exact resume URL was not observed live.

## When writes are refused

| Condition | `reason` | External write |
|---|---|---|
| Form not submitted, or the Wait node times out | `missing_approval` | No |
| Decision is anything other than APPROVE | `rejected` | No |
| Token does not match the stored package | `token_mismatch` | No |
| Execution reference does not match this execution | `execution_mismatch` | No |
| Current time is after `expires_at` | `expired` | No |
| Validation `ok` is not true | `validation_failed` | No |

Unverified fee bullets are already removed before validation. A failed source check fails validation, so APPROVE still does not publish that guidance.

## When writes are allowed

`allow_writes` is true only for a matching, unexpired APPROVE of a package that validated. **Plan external writes** then skips a Doc append or a Gmail draft that static data already marks successful for the same content hash.

The local tests in `scripts/run_tests.js` cover these branches against the same rules. They do not submit the n8n form.
