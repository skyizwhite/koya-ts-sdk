import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const read = async (path: string) => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), "utf8"));

test("a top-level `types` names the declarations `exports` does, for resolvers that read no `exports`", async () => {
  const pkg = await read("package.json");
  assert.match(pkg.types, /^\.\/dist\/.+\.d\.ts$/);
  assert.equal(pkg.types, pkg.exports["."].types);
});

test("the build writes no source map: the sources it would point at are not published", () => {
  // the options as tsc resolves them, the config it extends included
  const tsc = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));
  const config = JSON.parse(execFileSync(process.execPath, [tsc, "--showConfig", "-p", fileURLToPath(new URL("../tsconfig.build.json", import.meta.url))], {
      encoding: "utf8",
    }));
  for (const option of ["sourceMap", "inlineSourceMap", "declarationMap"]) {
    assert.notEqual(config.compilerOptions[option], true, option);
  }
});

test("the bin path is in the form npm keeps when it publishes: relative, normalized, without ./", async () => {
  const pkg = await read("package.json");
  const bin: string = pkg.bin.koya;
  assert.equal(bin, posix.normalize(bin));
  assert.ok(!bin.startsWith("./") && !bin.startsWith("/"), bin);
  assert.ok(pkg.files.some((dir: string) => bin.startsWith(`${dir}/`)), bin);
});

test("the declarations need no lib newer than es2020", async () => {
  const out = await mkdtemp(join(tmpdir(), "koya-dts-"));
  const tsc = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));
  const build = fileURLToPath(new URL("../tsconfig.build.json", import.meta.url));
  const check = ["--noEmit", "--strict", "--lib", "es2020,dom", "--types", "", "--module", "nodenext", "--skipLibCheck", "false"];
  try {
    execFileSync(process.execPath, [tsc, "-p", build, "--emitDeclarationOnly", "--outDir", out], { encoding: "utf8" });
    execFileSync(process.execPath, [tsc, "--ignoreConfig", ...check, join(out, "index.d.ts")], { encoding: "utf8" });
  } catch (e) {
    assert.fail((e as { stdout?: string }).stdout || String(e));
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
