import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { koyaVersion } from "../src/generated/koya-version.ts";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const sdk = fileURLToPath(new URL("../src/index.ts", import.meta.url));

const destructive = { op: "remove_field", path: "tag.slug", destructive: true, description: "! - tag.slug (slug)" };
const tightened = {
  op: "change_field_options",
  path: "tag.name",
  destructive: false,
  description: "~ tag.name options tightened (required none -> true), 2 contents do not fit",
  misfits: [
    { id: "t1", label: "Lisp", field: "name", version: "draft", message: "is required" },
    { id: "t2", label: "t2", field: "name", version: "published", message: "is required" },
  ],
};
const statuses = {
  op: "change_statuses",
  path: "contact.statuses",
  destructive: false,
  description: "~ contact.statuses, 1 inquiry does not fit",
  misfits: [{ id: "i1", label: "a@example.com", field: "status", message: "is at a status taken away" }],
};
let serverVersion = koyaVersion;
const requests: Array<{ method: string; url: string; auth: string | undefined; body: string }> = [];

const server = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  requests.push({ method: req.method!, url: req.url!, auth: req.headers.authorization, body });
  const send = (status: number, value: unknown) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(value));
  };
  if (req.method === "GET" && req.url === "/admin/api/v1/me") {
    return send(200, { space: "site", version: serverVersion });
  }
  if (req.method === "POST" && req.url === "/admin/api/v1/site/schema/plan") {
    return send(200, { changes: [{ op: "add_model", path: "tag", destructive: false, description: "+ tag" }, destructive], destructive: true });
  }
  if (req.method === "PUT" && req.url === "/admin/api/v1/site/schema") {
    return send(409, { error: { code: "destructive_changes", message: "retry with force=true", details: [destructive] } });
  }
  if (req.method === "PUT" && req.url === "/admin/api/v1/site/schema?force=true") {
    return send(200, { applied: [destructive], schema: JSON.parse(body) });
  }
  if (req.method === "POST" && req.url === "/admin/api/v1/fit/schema/plan") {
    return send(200, { changes: [tightened, statuses], destructive: false });
  }
  if (req.method === "PUT" && req.url?.startsWith("/admin/api/v1/fit/schema")) {
    return send(409, { error: { code: "contents_do_not_fit", message: "Some contents do not fit", details: [tightened] } });
  }
  if (req.method === "GET" && req.url === "/admin/api/v1/site/schema") {
    return send(200, { koyaSchema: 1, models: [{ name: "tag", kind: "list", fields: [{ name: "name", type: "text" }] }] });
  }
  if (req.method === "POST" && req.url === "/admin/api/v1/bare/schema/plan") {
    return send(400, { error: { code: "invalid_schema", message: "koyaSchema must be 1" } });
  }
  if (req.method === "POST" && req.url === "/admin/api/v1/detailed/schema/plan") {
    return send(422, {
      error: { code: "validation_failed", message: "Validation failed", details: [{ field: "name", code: "required", message: "is required" }] },
    });
  }
  send(404, { error: { code: "not_found", message: "No such endpoint" } });
});

let dir: string;
let env: NodeJS.ProcessEnv;

before(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  dir = await mkdtemp(join(tmpdir(), "koya-cli-"));
  await writeFile(
    join(dir, "koya.config.ts"),
    `import { defineConfig, defineSchema } from ${JSON.stringify(sdk)};
export default defineConfig({
  space: "site",
  schema: defineSchema({ models: [{ name: "tag", kind: "list", fields: [{ name: "name", type: "text", required: true }] }] }),
  types: { out: "src/koya.gen.ts" },
});
`,
  );
  env = { ...process.env, KOYA_URL: `http://127.0.0.1:${port}`, KOYA_MANAGEMENT_KEY: "koya_mgmt_t", KOYA_SPACE: "" };
});

after(() => server.close());

function run(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done) => {
    execFile(process.execPath, [cli, ...args], { cwd: dir, env }, (error, stdout, stderr) =>
      done({ code: error ? Number(error.code ?? 1) : 0, stdout, stderr }),
    );
  });
}

test("plan prints each change, destructive ones marked", async () => {
  const { code, stdout } = await run("plan");
  assert.equal(code, 0);
  assert.equal(stdout, "  + tag\n! - tag.slug (slug)\n");
  assert.equal(requests.at(-1)?.auth, "Bearer koya_mgmt_t");
});

test("deploy without a terminal refuses destructive changes", async () => {
  const { code, stdout, stderr } = await run("deploy");
  assert.equal(code, 1);
  assert.match(stdout, /destructive changes/);
  assert.match(stderr, /pass --force/);
});

test("deploy --force applies them", async () => {
  const { code, stdout } = await run("deploy", "--force");
  assert.equal(code, 0);
  assert.equal(stdout, "Applied 1 change.\n");
  assert.equal(JSON.parse(requests.at(-1)!.body).koyaSchema, 1);
});

test("pull prints the deployed schema", async () => {
  const { code, stdout } = await run("pull");
  assert.equal(code, 0);
  assert.equal(JSON.parse(stdout).models[0].name, "tag");
});

test("pull writes to a file, making its directory", async () => {
  assert.equal((await run("pull", "-o", "schema/koya.json")).code, 0);
  assert.equal(JSON.parse(await readFile(join(dir, "schema/koya.json"), "utf8")).models[0].name, "tag");
});

test("types writes where the config says, making its directory, from the config's schema or the server", async () => {
  assert.equal((await run("types")).code, 0);
  assert.match(await readFile(join(dir, "src/koya.gen.ts"), "utf8"), /name: string;/);
  assert.equal((await run("types", "--from", "server", "-o", "server.gen.ts")).code, 0);
  assert.match(await readFile(join(dir, "server.gen.ts"), "utf8"), /name\?: string \| null;/);
});

test("a file that cannot be read or written is reported without a stack trace", async () => {
  const read = await run("types", "--from", "missing.json", "-o", "missing.gen.ts");
  assert.equal(read.code, 1);
  assert.match(read.stderr, /^koya: ENOENT: .*missing\.json'\n$/);
  await writeFile(join(dir, "broken.json"), "{bad");
  const parsed = await run("types", "--from", "broken.json", "-o", "broken.gen.ts");
  assert.equal(parsed.code, 1);
  assert.match(parsed.stderr, /^koya: broken\.json is not JSON: .+\n$/);
  await mkdir(join(dir, "taken.gen.ts"));
  const written = await run("types", "-o", "taken.gen.ts");
  assert.equal(written.code, 1);
  assert.match(written.stderr, /^koya: EISDIR: .*taken\.gen\.ts'\n$/);
});

async function runAt(url: string, ...args: string[]) {
  const saved = env.KOYA_URL;
  env.KOYA_URL = url;
  try {
    return await run(...args);
  } finally {
    env.KOYA_URL = saved;
  }
}

async function closedPort(): Promise<number> {
  const closed = createServer();
  await new Promise<void>((done) => closed.listen(0, "127.0.0.1", done));
  const { port } = closed.address() as AddressInfo;
  await new Promise((done) => closed.close(done));
  return port;
}

test("a server that does not answer is reported without a stack trace", async () => {
  const port = await closedPort();
  const refused = await runAt(`http://127.0.0.1:${port}`, "pull");
  assert.equal(refused.code, 1);
  assert.equal(refused.stderr, `koya: No answer from http://127.0.0.1:${port}: connect ECONNREFUSED 127.0.0.1:${port}\n`);

  const named = await runAt(`http://localhost:${port}`, "pull");
  assert.equal(named.code, 1);
  assert.match(named.stderr, new RegExp(`^koya: No answer from http://localhost:${port}: connect ECONNREFUSED [^,]+:${port}(, connect ECONNREFUSED [^,]+:${port})*\\n$`), "each address a name has tried is named");

  const cut = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json", "content-length": "100" });
    res.write('{"koyaSchema"');
    setTimeout(() => res.socket?.destroy(), 20);
  });
  await new Promise<void>((done) => cut.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(cut.address() as AddressInfo).port}`;
  const dropped = await runAt(url, "pull");
  cut.close();
  assert.equal(dropped.code, 1);
  assert.match(dropped.stderr, new RegExp(`^koya: No answer from ${url}: .+\\n$`), "a connection lost in the answer's body too");
});

test("a server URL that is not http or https is reported as such", async () => {
  for (const url of ["not a url", "localhost:8080"]) {
    const { code, stderr } = await runAt(url, "pull");
    assert.equal(code, 1);
    assert.equal(stderr, `koya: The server URL is not an http or https URL: ${url}\n`);
  }
});

test("a config is loaded as Node loads it, and one with ES syntax loaded as CommonJS is told how", async () => {
  const esm = `import { defineConfig } from ${JSON.stringify(sdk)};\nexport default defineConfig({ schema: { koyaSchema: 1, models: [] } });\n`;
  for (const type of ["module", "commonjs", undefined]) {
    const site = await mkdtemp(join(dir, "site-"));
    await writeFile(join(site, "package.json"), JSON.stringify({ name: "site", type }));
    await writeFile(join(site, "koya.config.mts"), esm);
    assert.equal((await run("types", "--config", join(site, "koya.config.mts"), "-o", join(site, "a.gen.ts"))).code, 0, `koya.config.mts in a ${type ?? "typeless"} package`);
    for (const name of ["koya.config.ts", "koya.config.js"]) {
      await writeFile(join(site, name), esm);
      const loaded = await run("types", "--config", join(site, name), "-o", join(site, "b.gen.ts"));
      if (type === "commonjs") {
        assert.equal(loaded.code, 1);
        const renamed = name.replace(/\.ts$/, ".mts").replace(/\.js$/, ".mjs");
        assert.equal(
          loaded.stderr.split("\n").at(-2),
          `koya: ${name} is loaded as CommonJS: name it ${renamed}, or set "type": "module" in its package.json`,
        );
        assert.doesNotMatch(loaded.stderr, /^\s+at /m, "without a stack trace");
      } else {
        assert.equal(loaded.code, 0, `${name} in a ${type ?? "typeless"} package`);
      }
    }
  }
  const cjs = await mkdtemp(join(dir, "site-"));
  await writeFile(join(cjs, "package.json"), JSON.stringify({ name: "site", type: "commonjs" }));
  await writeFile(join(cjs, "koya.config.js"), `module.exports = { schema: { koyaSchema: 1, models: [] } };\n`);
  assert.equal((await run("types", "--config", join(cjs, "koya.config.js"), "-o", join(cjs, "c.gen.ts"))).code, 0, "a config written as CommonJS still loads");
  await writeFile(join(cjs, "broken.mts"), `export default {\n`);
  const broken = await run("types", "--config", join(cjs, "broken.mts"), "-o", join(cjs, "d.gen.ts"));
  assert.equal(broken.code, 1);
  assert.doesNotMatch(broken.stderr, /is loaded as CommonJS/, "a config's own syntax error is not taken for one");
  await writeFile(join(cjs, "models.ts"), `export default [];\n`);
  await writeFile(join(cjs, "importing.mts"), `import models from "./models.ts";\nexport default { schema: { koyaSchema: 1, models } };\n`);
  const imported = await run("types", "--config", join(cjs, "importing.mts"), "-o", join(cjs, "e.gen.ts"));
  assert.equal(imported.code, 1);
  assert.doesNotMatch(imported.stderr, /is loaded as CommonJS/, "nor is a file the config imports taken for the config");
});

test("a server older than the koya this SDK is made for, or of another major version, is warned of", async () => {
  const [major, minor, patch] = koyaVersion.split(".").map(Number) as [number, number, number];
  const older = minor > 0 ? `${major}.${minor - 1}.9` : `${major - 1}.99.0`;
  const cases: Array<[string, boolean]> = [
    [koyaVersion, false],
    [`${major}.${minor}.${patch + 1}`, false],
    [`${major}.${minor + 1}.0`, false],
    [older, true],
    [`${major + 1}.0.0`, true],
    // a prerelease comes before its release
    [`${koyaVersion}-rc.1`, true],
    [`${major}.${minor}.${patch + 1}-rc.1`, false],
  ];
  try {
    for (const [version, warned] of cases) {
      serverVersion = version;
      for (const args of [["plan"], ["deploy", "--force"], ["pull"], ["types", "--from", "server", "-o", "warned.gen.ts"]]) {
        const { code, stderr } = await run(...args);
        assert.equal(code, 0, `${args[0]} goes on against koya ${version}`);
        assert.equal(
          stderr,
          warned ? `koya: warning: the server is koya ${version}, and this koya-ts-sdk is made for koya ${koyaVersion} and its later releases of the same major version\n` : "",
          `${args[0]} against koya ${version}`,
        );
      }
    }
  } finally {
    serverVersion = koyaVersion;
  }
});

test("plan and deploy refuse a config without a schema before reaching the server", async () => {
  await writeFile(join(dir, "schemaless.mjs"), `export default { space: "site" };\n`);
  for (const command of ["plan", "deploy"]) {
    requests.length = 0;
    const { code, stderr } = await run(command, "--config", "schemaless.mjs");
    assert.equal(code, 1);
    assert.equal(stderr, "koya: The config has no schema to send\n");
    assert.deepEqual(requests, [], `${command} sends nothing`);
  }
});

test("a missing management key is reported without a stack trace", async () => {
  const saved = env.KOYA_MANAGEMENT_KEY;
  env.KOYA_MANAGEMENT_KEY = "";
  const { code, stderr } = await run("plan");
  env.KOYA_MANAGEMENT_KEY = saved;
  assert.equal(code, 1);
  assert.equal(stderr, "koya: The management key is not set: give it in koya.config.ts or KOYA_MANAGEMENT_KEY\n");
});

test("plan lists the contents a tightened option would leave out of fit", async () => {
  const { code, stdout } = await run("plan", "--space", "fit");
  assert.equal(code, 0);
  assert.match(stdout, /2 contents do not fit/);
  assert.match(stdout, /^ {4}Lisp \(t1\) name \(draft\): is required$/m, "a misfit is named by its label and id");
  assert.match(stdout, /^ {4}t2 name \(published\): is required$/m, "and by its id alone when its label is its id");
  assert.match(stdout, /^ {4}a@example\.com \(i1\) status: is at a status taken away$/m, "an inquiry's misfit has no version");
});

test("deploy is refused while contents do not fit, and force is not tried", async () => {
  requests.length = 0;
  const { code, stdout } = await run("deploy", "--space", "fit");
  assert.equal(code, 1);
  assert.match(stdout, /^The deploy is refused/m);
  assert.match(stdout, /^ {4}Lisp \(t1\) name \(draft\): is required$/m);
  assert.deepEqual(
    requests.map((r) => r.url),
    ["/admin/api/v1/me", "/admin/api/v1/fit/schema"],
  );
});

test("a space koya never makes is reported without a stack trace", async () => {
  const { code, stderr } = await run("pull", "--space", "My-Site");
  assert.equal(code, 1);
  assert.equal(stderr, `koya: The space is not a space name koya makes: "My-Site"\n`);
});

test("an answer to /me that koya does not give is reported in one line; koya's own errors as they are", async () => {
  const answers: Array<[number, string, string, (url: string) => string]> = [
    [200, "text/html", "<!doctype html><title>Welcome</title>", (url) => `${url} is not a koya server: it does not answer /admin/api/v1/me as koya does`],
    [200, "application/json", "{}", (url) => `${url} is not a koya server: it does not answer /admin/api/v1/me as koya does`],
    [200, "application/json", "null", (url) => `${url} is not a koya server: it does not answer /admin/api/v1/me as koya does`],
    [200, "application/json", '{"version": "1.2.3abc"}', (url) => `${url} is not a koya server: it does not answer /admin/api/v1/me as koya does`],
    [
      404,
      "text/html",
      "<!doctype html><title>Not Found</title>",
      (url) => `${url} answered /admin/api/v1/me with HTTP 404, not as koya does: it is not a koya server, or what is in front of it failed`,
    ],
    [
      502,
      "text/html",
      "<!doctype html><title>Bad Gateway</title>",
      (url) => `${url} answered /admin/api/v1/me with HTTP 502, not as koya does: it is not a koya server, or what is in front of it failed`,
    ],
    [401, "application/json", JSON.stringify({ error: { code: "unauthorized", message: "Invalid management key" } }), () => "401 unauthorized: Invalid management key"],
  ];
  for (const [status, type, body, message] of answers) {
    const other = createServer((_req, res) => {
      res.writeHead(status, { "content-type": type });
      res.end(body);
    });
    await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
    const url = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    const { code, stderr } = await runAt(url, "pull");
    other.close();
    assert.equal(code, 1);
    assert.equal(stderr, `koya: ${message(url)}\n`, `${status} ${body}`);
  }
});

test("an error's details are printed only when it has some", async () => {
  const bare = await run("plan", "--space", "bare");
  assert.equal(bare.code, 1);
  assert.equal(bare.stderr, "koya: 400 invalid_schema: koyaSchema must be 1\n");
  const detailed = await run("plan", "--space", "detailed");
  assert.equal(detailed.code, 1);
  assert.match(detailed.stderr, /^koya: 422 validation_failed: Validation failed\n\[\n  \{\n    "field": "name"/);
});
