#!/usr/bin/env node
import { existsSync, realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createAdminClient } from "./admin.ts";
import type { Config } from "./config.ts";
import type { Change, Schema } from "./generated/koya.ts";
import { koyaVersion } from "./generated/koya-version.ts";
import { KoyaError, segments } from "./http.ts";
import { generateTypes } from "./typegen.ts";

const USAGE = `Usage: koya <command> [options]

Commands:
  plan               Show what deploy would change in the space
  deploy             Deploy the config's schema; asks before destructive changes
  pull               Print the space's deployed schema as JSON
  types              Write TypeScript types for the schema

Options:
  -c, --config <file>  Config file (default: koya.config.ts, .mts, .js or .mjs)
      --space <name>   Space, over the config's and KOYA_SPACE
  -f, --force          deploy: apply destructive changes without asking
  -o, --out <file>     pull: write to a file; types: where to write
      --from <source>  types: "config" (default when it has a schema), "server",
                       or a schema JSON file

Environment: KOYA_URL, KOYA_SPACE, KOYA_MANAGEMENT_KEY (a .env file in the
current directory is read when present).`;

const CONFIG_NAMES = ["koya.config.ts", "koya.config.mts", "koya.config.js", "koya.config.mjs"];

class UsageError extends Error {}

async function loadConfig(path: string | undefined): Promise<{ config: Config; dir: string }> {
  const file = path ? resolve(path) : CONFIG_NAMES.map((n) => resolve(n)).find((f) => existsSync(f));
  if (!file) return { config: {}, dir: process.cwd() };
  if (!existsSync(file)) throw new UsageError(`No config file at ${file}`);
  const module = await import(pathToFileURL(file).href).catch((e: unknown) => {
    if (
      e instanceof SyntaxError &&
      /Cannot use import statement outside a module|Unexpected token 'export'/.test(e.message) &&
      e.stack?.startsWith(`${realpathSync(file)}:`)
    ) {
      const esm = basename(file, extname(file)) + ([".js", ".cjs"].includes(extname(file)) ? ".mjs" : ".mts");
      throw new UsageError(`${basename(file)} is loaded as CommonJS: name it ${esm}, or set "type": "module" in its package.json`);
    }
    throw e;
  });
  return { config: (module.default ?? {}) as Config, dir: dirname(file) };
}

async function readSchema(file: string): Promise<Schema> {
  const text = await readFile(file, "utf8");
  try {
    return JSON.parse(text) as Schema;
  } catch (e) {
    throw new UsageError(`${file} is not JSON: ${(e as Error).message}`);
  }
}

async function write(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
}

function setting(value: string | undefined, env: string, what: string): string {
  const v = process.env[env] || value;
  if (!v) throw new UsageError(`${what} is not set: give it in koya.config.ts or ${env}`);
  return v;
}

function reason(e: unknown): string {
  const cause = e instanceof Error && e.cause instanceof Error ? e.cause : e;
  if (cause instanceof AggregateError && cause.errors.length > 0) return cause.errors.map(reason).join(", ");
  return cause instanceof Error ? cause.message : String(cause);
}

function reaching(baseUrl: string): typeof fetch {
  return async (input, init) => {
    try {
      const response = await fetch(input, init);
      const body = response.body && (await response.arrayBuffer());
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (e) {
      throw new UsageError(`No answer from ${baseUrl}: ${reason(e)}`);
    }
  };
}

function serverUrl(config: Config): string {
  const url = setting(config.url, "KOYA_URL", "The server URL");
  const protocol = URL.canParse(url) && new URL(url).protocol;
  if (protocol !== "http:" && protocol !== "https:") throw new UsageError(`The server URL is not an http or https URL: ${url}`);
  return url;
}

interface Version {
  major: number;
  minor: number;
  patch: number;
  prerelease: boolean;
}

function parseVersion(text: string): Version | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.exec(text);
  if (!match) return undefined;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), prerelease: match[4] !== undefined };
}

// a prerelease comes before its release; two prereleases of one release are not told apart
function compareVersions(a: Version, b: Version): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch || Number(!a.prerelease) - Number(!b.prerelease);
}

async function connect(config: Config, space: string | undefined) {
  const client = admin(config, space);
  const url = serverUrl(config);
  const notKoya = () => new UsageError(`${url} is not a koya server: it does not answer /admin/api/v1/me as koya does`);
  // koya answers this route with JSON, an error included: an error that is not
  // koya's is from another server, or from a proxy in front of koya
  const me: unknown = await client.getMe().catch((e: unknown) => {
    if (e instanceof KoyaError && e.code === "not_json") throw notKoya();
    if (e instanceof KoyaError && e.code === "http_error") {
      throw new UsageError(`${url} answered /admin/api/v1/me with HTTP ${e.status}, not as koya does: it is not a koya server, or what is in front of it failed`);
    }
    throw e;
  });
  const version = typeof me === "object" && me !== null ? (me as { version?: unknown }).version : undefined;
  const server = typeof version === "string" ? parseVersion(version) : undefined;
  if (!server) throw notKoya();
  const made = parseVersion(koyaVersion)!;
  if (server.major !== made.major || compareVersions(server, made) < 0) {
    console.error(
      `koya: warning: the server is koya ${version}, and this koya-ts-sdk is made for koya ${koyaVersion} and its later releases of the same major version`,
    );
  }
  return client;
}

function admin(config: Config, space: string | undefined) {
  const baseUrl = serverUrl(config);
  const name = space ?? setting(config.space, "KOYA_SPACE", "The space");
  if (!segments.space.test(name)) throw new UsageError(`The space is not a space name koya makes: ${JSON.stringify(name)}`);
  return createAdminClient({
    baseUrl,
    fetch: reaching(baseUrl),
    space: name,
    managementKey: setting(undefined, "KOYA_MANAGEMENT_KEY", "The management key"),
  });
}

function configSchema(config: Config): Schema {
  if (!config.schema) throw new UsageError("The config has no schema to send");
  return config.schema;
}

function printChanges(changes: readonly Change[]) {
  if (changes.length === 0) console.log("No changes.");
  for (const change of changes) {
    // the server's description already starts with "!" on a destructive change
    console.log(change.destructive ? change.description : `  ${change.description}`);
    for (const misfit of change.misfits ?? []) {
      const name = misfit.label === misfit.id ? misfit.id : `${misfit.label} (${misfit.id})`;
      const version = misfit.version ? ` (${misfit.version})` : "";
      console.log(`    ${name} ${misfit.field}${version}: ${misfit.message}`);
    }
  }
}

async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await rl.question(`${question} [y/N] `)).trim());
  } finally {
    rl.close();
  }
}

async function deploy(client: ReturnType<typeof admin>, schema: Schema, force: boolean): Promise<number> {
  try {
    const { applied } = await client.deploySchema(schema, { force });
    console.log(`Applied ${applied.length} change${applied.length === 1 ? "" : "s"}.`);
    return 0;
  } catch (e) {
    if (e instanceof KoyaError && e.code === "contents_do_not_fit") {
      console.log("The deploy is refused: what is stored does not fit it yet:");
      printChanges((e.details ?? []) as Change[]);
      console.error("Nothing deployed; change what is listed first.");
      return 1;
    }
    if (!(e instanceof KoyaError && e.code === "destructive_changes")) throw e;
    console.log("The deploy contains destructive changes:");
    printChanges((e.details ?? []) as Change[]);
    if (!(await confirm("Apply them anyway?"))) {
      console.error(process.stdin.isTTY ? "Nothing deployed." : "Nothing deployed; pass --force to apply them.");
      return 1;
    }
    return deploy(client, schema, true);
  }
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: "string", short: "c" },
      space: { type: "string" },
      force: { type: "boolean", short: "f", default: false },
      out: { type: "string", short: "o" },
      from: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [command] = positionals;
  if (values.help || !command) {
    console.log(USAGE);
    return values.help ? 0 : 1;
  }
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { config, dir } = await loadConfig(values.config);

  switch (command) {
    case "plan": {
      const schema = configSchema(config);
      const plan = await (await connect(config, values.space)).planSchema(schema);
      printChanges(plan.changes);
      return 0;
    }
    case "deploy": {
      const schema = configSchema(config);
      return deploy(await connect(config, values.space), schema, values.force);
    }
    case "pull": {
      const json = JSON.stringify(await (await connect(config, values.space)).getSchema(), null, 2) + "\n";
      if (values.out) await write(values.out, json);
      else process.stdout.write(json);
      return 0;
    }
    case "types": {
      const from = values.from ?? (config.schema ? "config" : "server");
      const schema =
        from === "config"
          ? configSchema(config)
          : from === "server"
            ? await (await connect(config, values.space)).getSchema()
            : await readSchema(from);
      const out = values.out ?? resolve(dir, config.types?.out ?? "koya.gen.ts");
      await write(out, generateTypes(schema));
      console.log(`Wrote ${out}`);
      return 0;
    }
    default:
      throw new UsageError(`Unknown command ${command}\n\n${USAGE}`);
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    if (e instanceof KoyaError) {
      console.error(`koya: ${e.status} ${e.code}: ${e.message}`);
      if ((e.code === "validation_failed" || e.code === "invalid_schema") && e.details?.length) {
        console.error(JSON.stringify(e.details, null, 2));
      }
    } else if (
      e instanceof UsageError ||
      (e instanceof Error && "code" in e && String(e.code).startsWith("ERR_PARSE_ARGS")) ||
      (e instanceof Error && "syscall" in e)
    ) {
      console.error(`koya: ${e.message}`);
    } else {
      console.error(e);
    }
    process.exit(1);
  },
);
