# Frantic #22 Delivery Report

## Bounty

- Venue: Frantic
- Bounty: #22, "runx skill: structured extraction"
- URL: https://gofrantic.com/bounties/p-40c7eb6c41
- Reward: $10

## Deliverable

`structured-extraction` is a governed runx skill that turns messy HTML/text
snapshots into schema-validated JSON. It includes a deterministic extractor, a
typed output packet, real input fixtures, generated artifacts, and signed runx
receipt evidence.

## Evidence

- Output schema: `dist/packets/document-set.v1.schema.json`
- Extracted output: `artifacts/extracted.json`
- Validator result: `artifacts/validation-result.json`
- Signed receipt: `artifacts/runx-step-receipt.json`
- Verification result: `artifacts/runx-verify-result.json`
- Public verification key: `artifacts/runx-public-key.json`
- Evidence summary: `evidence.json`

Receipt id:

```text
sha256:1cd857056490560b5f6270a898b830801ab19bc5324ccf4665622b6d834a0f3e
```

Public receipt verification key:

```text
kid: runx-local-sato820-codex-20260617
ed25519 public key: pGPD6CWUTIDQxuvp6mxkWJ3uqboeqlQ+yVjr045qv4Y=
```

## Verification Summary

- `runx doctor --json`: passed with zero errors.
- `runx list --json`: tool, graph, and packet are listed as `ok`.
- `scripts/validate-output.mjs`: output is valid and contains 2 records.
- `runx verify --receipt artifacts/runx-step-receipt.json --json`: valid
  digest, valid content address, and valid production signature.

## Windows Receipt Store Note

The graph run completes and writes graph state, but `runx skill` currently fails
when finalizing a receipt store on this Windows environment. The signed step
receipt was extracted from the graph state written by the run and then verified
with the official `runx verify` command.

## Payment

Requested bounty payout target:

```text
BTC: bc1q4zlvgnskuxmrnywk2y8klcdjf4zmkjau0e5srm
```
