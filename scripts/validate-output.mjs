import fs from "node:fs";

const [outputPath, schemaPath] = process.argv.slice(2);
if (!outputPath || !schemaPath) {
  console.error("usage: node scripts/validate-output.mjs <output-json> <schema-json>");
  process.exit(2);
}

const envelope = JSON.parse(readText(outputPath));
const schema = JSON.parse(readText(schemaPath));
const data = envelope.data || envelope;
const result = validate(data, schema);
process.stdout.write(JSON.stringify(result, null, 2));
if (!result.valid) process.exit(1);

function validate(value, schemaNode, path = "$") {
  const errors = [];
  walk(value, schemaNode, path, errors);
  return { valid: errors.length === 0, errors };
}

function walk(value, schemaNode, path, errors) {
  if (schemaNode.$ref) {
    const ref = schemaNode.$ref.replace("#/$defs/", "");
    return walk(value, schema.$defs[ref], path, errors);
  }
  if (Object.hasOwn(schemaNode, "const") && value !== schemaNode.const) {
    errors.push(`${path} expected const ${schemaNode.const}`);
  }
  if (schemaNode.enum && !schemaNode.enum.includes(value)) {
    errors.push(`${path} expected one of ${schemaNode.enum.join(", ")}`);
  }
  if (schemaNode.type) {
    const types = Array.isArray(schemaNode.type) ? schemaNode.type : [schemaNode.type];
    if (!types.some((type) => matchesType(value, type))) {
      errors.push(`${path} expected type ${types.join("|")}`);
      return;
    }
  }
  if (typeof value === "string") {
    if (schemaNode.minLength && value.length < schemaNode.minLength) errors.push(`${path} shorter than minLength`);
    if (schemaNode.pattern && !(new RegExp(schemaNode.pattern).test(value))) errors.push(`${path} does not match ${schemaNode.pattern}`);
  }
  if (typeof value === "number") {
    if (schemaNode.minimum !== undefined && value < schemaNode.minimum) errors.push(`${path} below minimum`);
    if (schemaNode.maximum !== undefined && value > schemaNode.maximum) errors.push(`${path} above maximum`);
  }
  if (Array.isArray(value)) {
    if (schemaNode.minItems && value.length < schemaNode.minItems) errors.push(`${path} has too few items`);
    if (schemaNode.items) value.forEach((item, index) => walk(item, schemaNode.items, `${path}[${index}]`, errors));
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const required of schemaNode.required || []) {
      if (!Object.hasOwn(value, required)) errors.push(`${path}.${required} is required`);
    }
    for (const [key, child] of Object.entries(schemaNode.properties || {})) {
      if (Object.hasOwn(value, key)) walk(value[key], child, `${path}.${key}`, errors);
    }
    if (schemaNode.additionalProperties === false) {
      const allowed = new Set(Object.keys(schemaNode.properties || {}));
      for (const key of Object.keys(value)) {
        if (!allowed.has(key)) errors.push(`${path}.${key} is not allowed`);
      }
    }
  }
}

function matchesType(value, type) {
  if (type === "array") return Array.isArray(value);
  if (type === "integer") return Number.isInteger(value);
  if (type === "null") return value === null;
  if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  return typeof value === type;
}

function readText(filePath) {
  return fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
}
