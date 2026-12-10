// Copies koya's OpenAPI document into openapi/koya.yaml, which `npm run generate`
// reads, and its koya version into src/generated/koya-version.ts, which the CLI
// compares with the server's, and into the README. The source is the first argument: a koya release
// (`0.27.2` or `v0.27.2`), whose tag is read on GitHub, or a path or a URL; by
// default koya's latest release. A release's document names that release's version.
import { readFile, writeFile } from "node:fs/promises";

const REPO = "skyizwhite/koya";

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

async function latestRelease(): Promise<string> {
  const response = await get(`https://api.github.com/repos/${REPO}/releases/latest`);
  const { tag_name } = (await response.json()) as { tag_name: string };
  return tag_name;
}

const arg = process.argv[2];
const release = arg === undefined ? await latestRelease() : /^v?\d+\.\d+\.\d+$/.test(arg) ? arg : undefined;
const tag = release && (release.startsWith("v") ? release : `v${release}`);
const source = tag ? `https://raw.githubusercontent.com/${REPO}/${tag}/docs/openapi.yaml` : arg!;

let text: string;
if (/^https?:\/\//.test(source)) {
  text = await (await get(source)).text();
} else {
  text = await readFile(source, "utf8");
}
if (!/^openapi: 3\./m.test(text)) throw new Error(`${source} is not an OpenAPI 3 document`);

const version = /^\s+version: (\S+)/m.exec(text)?.[1];
if (!version) throw new Error(`${source} names no koya version`);
// the CLI compares the server's version with it, part by part
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${source} names koya ${version}, which is not a release version (x.y.z)`);
if (tag && `v${version}` !== tag) throw new Error(`${source} names koya ${version}, not ${tag}`);

// the README names the same koya as the CLI's version check (test/readme.test.ts); it is read
// before anything is written, so that a sync that cannot update it updates nothing
const readme = new URL("../README.md", import.meta.url);
const said = /It works with koya \d+\.\d+\.\d+(?=\s)/;
const before = await readFile(readme, "utf8");
if (!said.test(before)) throw new Error("README.md does not say which koya it works with");

await writeFile(new URL("../openapi/koya.yaml", import.meta.url), text);
await writeFile(new URL("../src/generated/koya-version.ts", import.meta.url), `export const koyaVersion = ${JSON.stringify(version)};\n`);
await writeFile(readme, before.replace(said, `It works with koya ${version}`));
console.log(`openapi/koya.yaml, src/generated/koya-version.ts, README.md <- ${source} (koya ${version})`);
