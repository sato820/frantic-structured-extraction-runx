# structured-extraction

Governed runx skill for extracting schema-validated JSON records from messy
HTML or text snapshots.

This was built as the deliverable for Frantic bounty #22, "runx skill:
structured extraction" ($10).

## What It Does

- Reads a JSON source file containing real HTML/text snapshots.
- Extracts source metadata, title, headings, links, tasks, dollar amounts, and
  verification hints.
- Writes a typed document set to `artifacts/extracted.json`.
- Validates the result against
  `dist/packets/document-set.v1.schema.json`.
- Produces a signed runx step receipt and local verification evidence.

The sample input in `fixtures/real-inputs/sources.json` contains real snapshots
from:

- `https://gofrantic.com/bounties/p-40c7eb6c41`
- `https://runx.ai/spec`

## Important Files

- `SKILL.md`: skill contract for agents and reviewers.
- `X.yaml`: runx graph runner and policy.
- `tools/structured/extract/run.mjs`: deterministic extractor.
- `tools/structured/extract/manifest.json`: runx tool manifest.
- `dist/packets/document-set.v1.schema.json`: output packet schema.
- `scripts/validate-output.mjs`: schema and record-count validator.
- `artifacts/extracted.json`: generated extraction output.
- `artifacts/validation-result.json`: validator result.
- `artifacts/runx-step-receipt.json`: signed runx receipt extracted from the
  graph run state.
- `artifacts/runx-verify-result.json`: `runx verify` result.
- `artifacts/runx-public-key.json`: public key for receipt verification.
- `evidence.json`: compact bounty evidence summary.
- `report.md`: reviewer-facing delivery report.

## Verify

```powershell
$env:PATH='C:\Users\deski\Desktop\work\node;' + $env:PATH
$node='C:\Users\deski\Desktop\work\node\node.exe'
$runx='C:\Users\deski\Desktop\work\runx-cli-work\node_modules\@runxhq\cli\bin\runx'

& $node $runx doctor --json
& $node $runx list --json
& $node scripts/validate-output.mjs artifacts/extracted.json dist/packets/document-set.v1.schema.json

$env:RUNX_RECEIPT_VERIFY_KID='runx-local-sato820-codex-20260617'
$env:RUNX_RECEIPT_VERIFY_ED25519_PUBLIC_KEY_BASE64='pGPD6CWUTIDQxuvp6mxkWJ3uqboeqlQ+yVjr045qv4Y='
& $node $runx verify --receipt artifacts/runx-step-receipt.json --json
```

Expected verification:

- `runx doctor`: zero errors.
- `runx list`: tool, graph, and packet listed as `ok`.
- Output validator: `valid: true`, `recordCount: 2`.
- `runx verify`: `valid: true`, with valid digest, content address, and
  production signature.

## Notes

On Windows, `runx skill . --receipt-dir <store> --json` successfully executes
the graph step but the local receipt store finalization returns an OS error
after writing graph state. The signed step receipt included in
`artifacts/runx-step-receipt.json` was extracted from that graph state and
verified independently with `runx verify`.
