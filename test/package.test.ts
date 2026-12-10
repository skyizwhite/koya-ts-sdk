import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const read = async (path: string) => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), "utf8"));

test("the types are found without `exports`, as moduleResolution node finds them", async () => {
  const pkg = await read("package.json");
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

test("the bin path is the one npm keeps when it publishes", async () => {
  const pkg = await read("package.json");
  assert.equal(pkg.bin.koya, "dist/cli.js");
});
