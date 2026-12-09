// Copies koya's OpenAPI document into openapi/koya.yaml, which `npm run generate`
// reads, and its koya version into src/generated/koya-version.ts, which the CLI
// compares with the server's. The source is the first argument, a path or a URL;
// by default koya's master branch on GitHub.
import { readFile, writeFile } from "node:fs/promises";

const DEFAULT = "https://raw.githubusercontent.com/skyizwhite/koya/master/docs/openapi.yaml";
const source = process.argv[2] ?? DEFAULT;

let text: string;
if (/^https?:\/\//.test(source)) {
  const response = await fetch(source);
  if (!response.ok) throw new Error(`${source}: HTTP ${response.status}`);
  text = await response.text();
} else {
  text = await readFile(source, "utf8");
}
if (!/^openapi: 3\./m.test(text)) throw new Error(`${source} is not an OpenAPI 3 document`);

const version = /^\s+version: (\S+)/m.exec(text)?.[1];
if (!version) throw new Error(`${source} names no koya version`);

await writeFile(new URL("../openapi/koya.yaml", import.meta.url), text);
await writeFile(new URL("../src/generated/koya-version.ts", import.meta.url), `export const koyaVersion = ${JSON.stringify(version)};\n`);
console.log(`openapi/koya.yaml, src/generated/koya-version.ts <- ${source} (koya ${version})`);
