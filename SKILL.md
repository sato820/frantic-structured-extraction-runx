---
name: structured-extraction
description: Extract clean, schema-validated JSON records from messy HTML or text snapshots.
---

Use this skill when you need a reproducible runx extraction pass over real
HTML or text inputs. The default runner reads a JSON source bundle, extracts
document-level metadata, headings, links, and evidence-backed facts, validates
the output against `dist/packets/document-set.v1.schema.json`, and writes:

- `artifacts/extracted.json`
- `artifacts/validation-result.json`

Inputs:

- `sources_path`: path to a JSON file with a `sources` array.
- `min_records`: minimum number of source records expected in the validated
  output.

The skill uses only local file reads/writes and emits a runx receipt for the
extraction run.
