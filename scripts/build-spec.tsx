// Writes the component library's prompt spec and JSON schema to shared/generated/,
// so the Convex backend can build the system prompt and validate programs without React.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { lodgicLibrary } from "../src/openui/library";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "shared", "generated");
mkdirSync(out, { recursive: true });
const spec = lodgicLibrary.toSpec();
const schema = lodgicLibrary.toJSONSchema();
writeFileSync(join(out, "spec.json"), JSON.stringify(spec, null, 2) + "\n");
writeFileSync(join(out, "schema.json"), JSON.stringify(schema, null, 2) + "\n");
console.log(`spec: ${Object.keys(spec.components).length} components -> shared/generated/`);
