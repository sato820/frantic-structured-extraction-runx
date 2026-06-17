import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(TOOL_DIR, "..", "..", "..");
const SCHEMA_ID = "https://schemas.runx.dev/structured/extraction/document-set/v1.json";
const PACKET_ID = "structured.extraction.document_set.v1";

const inputs = readInputs();
const minRecords = Number.parseInt(String(inputs.min_records ?? 1), 10);
const sourcesPath = resolveFromSkillRoot(String(inputs.sources_path || ""));
const schemaPath = resolveFromSkillRoot(String(inputs.schema_path || "dist/packets/document-set.v1.schema.json"));
const artifactDir = resolveFromSkillRoot(String(inputs.artifact_dir || "artifacts"));

if (!sourcesPath) {
  throw new Error("sources_path is required");
}

const sourceBundle = JSON.parse(readTextFile(sourcesPath));
const sources = Array.isArray(sourceBundle.sources) ? sourceBundle.sources : [];
if (sources.length < minRecords) {
  throw new Error(`expected at least ${minRecords} sources, got ${sources.length}`);
}

const records = sources.map((source, index) => extractSource(source, index));
const documentSet = {
  schema_id: SCHEMA_ID,
  generated_at: new Date().toISOString(),
  source_count: records.length,
  schema_valid: false,
  validation_errors: [],
  records,
  validation: {
    validator: "scripts/validate-output.mjs",
    schema_path: path.relative(SKILL_ROOT, schemaPath).replaceAll("\\", "/"),
    valid: false,
    checked_at: new Date().toISOString()
  }
};

let validation = validateDocumentSet(documentSet, { minRecords });
documentSet.schema_valid = validation.valid;
documentSet.validation_errors = validation.errors;
documentSet.validation.valid = validation.valid;
documentSet.validation.checked_at = new Date().toISOString();
validation = validateDocumentSet(documentSet, { minRecords });
documentSet.schema_valid = validation.valid;
documentSet.validation_errors = validation.errors;
documentSet.validation.valid = validation.valid;
documentSet.validation.checked_at = new Date().toISOString();

fs.mkdirSync(artifactDir, { recursive: true });
fs.writeFileSync(path.join(artifactDir, "extracted.json"), JSON.stringify({ schema: PACKET_ID, data: documentSet }, null, 2));
fs.writeFileSync(path.join(artifactDir, "validation-result.json"), JSON.stringify({
  schema: "structured.extraction.validation_result.v1",
  checked_at: documentSet.validation.checked_at,
  schema_path: documentSet.validation.schema_path,
  valid: validation.valid,
  errors: validation.errors,
  record_count: records.length,
  source_ids: records.map((record) => record.source_id)
}, null, 2));

process.stdout.write(JSON.stringify({ schema: PACKET_ID, data: documentSet }));

function readInputs() {
  const rawInputs = process.env.RUNX_INPUTS_PATH
    ? readTextFile(process.env.RUNX_INPUTS_PATH)
    : process.env.RUNX_INPUTS_JSON || "{}";
  return JSON.parse(stripBom(rawInputs));
}

function readTextFile(filePath) {
  return stripBom(fs.readFileSync(filePath, "utf8"));
}

function stripBom(value) {
  return String(value).replace(/^\uFEFF/, "");
}

function resolveFromSkillRoot(value) {
  if (!value) return "";
  if (path.isAbsolute(value)) return value;
  const fromRoot = path.resolve(SKILL_ROOT, value);
  if (fs.existsSync(fromRoot) || value.startsWith("artifacts")) return fromRoot;
  return path.resolve(TOOL_DIR, value);
}

function extractSource(source, index) {
  const content = String(source.content ?? "");
  const contentType = String(source.content_type || guessContentType(content));
  const sourceUri = String(source.uri || source.source_uri || `source:${index + 1}`);
  const sourceId = String(source.id || `source-${index + 1}`);
  const isHtml = contentType.includes("html") || /<html|<meta|<title|<body/i.test(content);
  return isHtml
    ? extractHtml({ sourceId, sourceUri, contentType, content })
    : extractText({ sourceId, sourceUri, contentType, content });
}

function extractHtml({ sourceId, sourceUri, contentType, content }) {
  const title = firstNonEmpty(
    meta(content, "property", "og:title"),
    meta(content, "name", "twitter:title"),
    tagText(content, "title"),
    heading(content, "h1"),
    sourceUri
  );
  const description = firstNonEmpty(
    meta(content, "property", "og:description"),
    meta(content, "name", "description"),
    meta(content, "name", "twitter:description"),
    firstParagraph(stripHtml(content))
  );
  const canonicalUrl = firstNonEmpty(
    linkHref(content, "canonical"),
    meta(content, "property", "og:url"),
    sourceUri
  );
  const publishedAt = firstNonEmpty(
    meta(content, "property", "article:published_time"),
    meta(content, "name", "date"),
    null
  );
  const headings = unique([...allTagText(content, "h1"), ...allTagText(content, "h2")]).slice(0, 12);
  const links = extractLinks(content, sourceUri).slice(0, 20);
  const authors = unique([meta(content, "name", "author"), ...jsonLdAuthors(content)].filter(Boolean));
  const plain = stripHtml(content);
  const wordCount = wordCountOf(plain);

  return {
    source_id: sourceId,
    source_uri: sourceUri,
    content_type: contentType,
    title: normalize(title),
    description: normalize(description).slice(0, 600),
    canonical_url: canonicalUrl || null,
    published_at: publishedAt || null,
    authors,
    headings,
    links,
    facts: [
      { name: "word_count", value: String(wordCount), evidence: "computed from visible text after script/style removal" },
      { name: "heading_count", value: String(headings.length), evidence: "h1/h2 tags extracted from source HTML" },
      { name: "link_count", value: String(links.length), evidence: "anchor tags normalized from source HTML" }
    ],
    extraction_method: "html-metadata",
    source_sha256: sha256(content),
    confidence: scoreConfidence(title, description, headings, links)
  };
}

function extractText({ sourceId, sourceUri, contentType, content }) {
  const lines = content.split(/\r?\n/).map(normalize).filter(Boolean);
  const title = firstNonEmpty(lines.find((line) => /^#{1,2}\s+/.test(line))?.replace(/^#+\s+/, ""), lines[0], sourceUri);
  const description = firstParagraph(lines.slice(1).join(" "));
  const headings = lines.filter((line) => /^#{1,3}\s+/.test(line)).map((line) => line.replace(/^#+\s+/, "")).slice(0, 12);
  const links = [...content.matchAll(/\[([^\]]+)\]\(([^)]+)\)|https?:\/\/[^\s)]+/g)].slice(0, 20).map((match) => ({
    href: match[2] || match[0],
    text: match[1] || match[0],
    rel: null
  }));

  return {
    source_id: sourceId,
    source_uri: sourceUri,
    content_type: contentType,
    title: normalize(title),
    description: normalize(description).slice(0, 600),
    canonical_url: sourceUri,
    published_at: null,
    authors: [],
    headings,
    links,
    facts: [
      { name: "word_count", value: String(wordCountOf(content)), evidence: "computed from text source" },
      { name: "line_count", value: String(lines.length), evidence: "non-empty normalized lines in source" }
    ],
    extraction_method: "text-structure",
    source_sha256: sha256(content),
    confidence: scoreConfidence(title, description, headings, links)
  };
}

function validateDocumentSet(data, options = {}) {
  const errors = [];
  expect(data.schema_id === SCHEMA_ID, "schema_id must match declared schema");
  expect(typeof data.generated_at === "string" && data.generated_at.length > 0, "generated_at must be a string");
  expect(Number.isInteger(data.source_count) && data.source_count >= 1, "source_count must be a positive integer");
  expect(typeof data.schema_valid === "boolean", "schema_valid must be boolean");
  expect(Array.isArray(data.validation_errors), "validation_errors must be an array");
  expect(Array.isArray(data.records), "records must be an array");
  expect(data.records.length >= (options.minRecords || 1), `records must include at least ${options.minRecords || 1} item(s)`);
  expect(data.source_count === data.records.length, "source_count must equal records.length");
  expect(data.validation && typeof data.validation === "object", "validation must be an object");
  if (data.validation) {
    expect(typeof data.validation.validator === "string", "validation.validator must be a string");
    expect(typeof data.validation.schema_path === "string", "validation.schema_path must be a string");
    expect(typeof data.validation.valid === "boolean", "validation.valid must be boolean");
    expect(typeof data.validation.checked_at === "string", "validation.checked_at must be a string");
  }
  for (const [index, record] of (data.records || []).entries()) {
    validateRecord(record, index, errors);
  }
  return { valid: errors.length === 0, errors };

  function expect(condition, message) {
    if (!condition) errors.push(message);
  }
}

function validateRecord(record, index, errors) {
  const prefix = `records[${index}]`;
  const requiredStrings = ["source_id", "source_uri", "content_type", "title", "description", "extraction_method", "source_sha256"];
  for (const key of requiredStrings) {
    if (typeof record[key] !== "string") errors.push(`${prefix}.${key} must be a string`);
  }
  if (!["html-metadata", "text-structure"].includes(record.extraction_method)) {
    errors.push(`${prefix}.extraction_method must be html-metadata or text-structure`);
  }
  if (!/^sha256:[0-9a-f]{64}$/.test(String(record.source_sha256 || ""))) {
    errors.push(`${prefix}.source_sha256 must be sha256:<64 hex chars>`);
  }
  if (!(record.canonical_url === null || typeof record.canonical_url === "string")) {
    errors.push(`${prefix}.canonical_url must be string or null`);
  }
  if (!(record.published_at === null || typeof record.published_at === "string")) {
    errors.push(`${prefix}.published_at must be string or null`);
  }
  for (const key of ["authors", "headings", "links", "facts"]) {
    if (!Array.isArray(record[key])) errors.push(`${prefix}.${key} must be an array`);
  }
  if (typeof record.confidence !== "number" || record.confidence < 0 || record.confidence > 1) {
    errors.push(`${prefix}.confidence must be a number between 0 and 1`);
  }
  for (const [linkIndex, link] of (record.links || []).entries()) {
    if (typeof link.href !== "string" || !link.href) errors.push(`${prefix}.links[${linkIndex}].href is required`);
    if (typeof link.text !== "string") errors.push(`${prefix}.links[${linkIndex}].text must be a string`);
    if (!(link.rel === null || typeof link.rel === "string")) errors.push(`${prefix}.links[${linkIndex}].rel must be string or null`);
  }
  for (const [factIndex, fact] of (record.facts || []).entries()) {
    for (const key of ["name", "value", "evidence"]) {
      if (typeof fact[key] !== "string") errors.push(`${prefix}.facts[${factIndex}].${key} must be a string`);
    }
  }
}

function meta(html, attr, key) {
  const pattern = new RegExp(`<meta\\s+[^>]*${attr}=["']${escapeRegex(key)}["'][^>]*>`, "i");
  const tag = html.match(pattern)?.[0] || "";
  return attrValue(tag, "content");
}

function linkHref(html, rel) {
  const tag = html.match(new RegExp(`<link\\s+[^>]*rel=["'][^"']*${escapeRegex(rel)}[^"']*["'][^>]*>`, "i"))?.[0] || "";
  return attrValue(tag, "href");
}

function attrValue(tag, name) {
  const match = tag.match(new RegExp(`${name}=["']([^"']*)["']`, "i"));
  return decode(match?.[1] || "");
}

function tagText(html, tag) {
  const match = html.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? stripHtml(match[1]) : "";
}

function allTagText(html, tag) {
  return [...html.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "gi"))]
    .map((match) => normalize(stripHtml(match[1])))
    .filter(Boolean);
}

function heading(html, tag) {
  return allTagText(html, tag)[0] || "";
}

function extractLinks(html, baseUri) {
  return [...html.matchAll(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((match) => ({
    href: normalizeUrl(decode(match[1]), baseUri),
    text: normalize(stripHtml(match[2])).slice(0, 120),
    rel: attrValue(match[0], "rel") || null
  })).filter((link) => link.href && !link.href.startsWith("javascript:"));
}

function jsonLdAuthors(html) {
  const authors = [];
  for (const match of html.matchAll(/<script\s+[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(decode(match[1]).trim());
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        const author = item.author;
        if (typeof author === "string") authors.push(author);
        if (Array.isArray(author)) {
          for (const entry of author) {
            if (typeof entry === "string") authors.push(entry);
            if (entry?.name) authors.push(String(entry.name));
          }
        }
        if (author?.name) authors.push(String(author.name));
      }
    } catch {
      // Ignore malformed JSON-LD; metadata tags still provide evidence.
    }
  }
  return authors;
}

function stripHtml(html) {
  return decode(String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " "));
}

function firstParagraph(text) {
  return normalize(String(text).split(/\n{2,}|(?<=\.)\s{2,}/).find((part) => normalize(part).length > 40) || text).slice(0, 500);
}

function normalize(value) {
  return decode(String(value || "")).replace(/\s+/g, " ").trim();
}

function decode(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const normalized = value === null ? null : normalize(value);
    if (normalized) return normalized;
  }
  return "";
}

function unique(values) {
  return [...new Set(values.map(normalize).filter(Boolean))];
}

function wordCountOf(text) {
  return (normalize(text).match(/\b[\w'-]+\b/g) || []).length;
}

function scoreConfidence(title, description, headings, links) {
  let score = 0.4;
  if (normalize(title)) score += 0.2;
  if (normalize(description).length > 40) score += 0.2;
  if (headings.length > 0) score += 0.1;
  if (links.length > 0) score += 0.1;
  return Math.min(1, Number(score.toFixed(2)));
}

function normalizeUrl(value, baseUri) {
  try {
    return new URL(value, baseUri).toString();
  } catch {
    return value;
  }
}

function sha256(value) {
  return `sha256:${crypto.createHash("sha256").update(value).digest("hex")}`;
}

function guessContentType(content) {
  return /<html|<meta|<title|<body/i.test(content) ? "text/html" : "text/plain";
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
