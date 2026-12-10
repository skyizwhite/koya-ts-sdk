import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = async (path: string) => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), "utf8"));

test("the types are found without `exports`, as moduleResolution node finds them", async () => {
  const pkg = await read("package.json");
  assert.equal(pkg.types, pkg.exports["."].types);
});

test("the build writes no source map: the sources it would point at are not published", async () => {
  const build = await read("tsconfig.build.json");
  const pkg = await read("package.json");
  assert.ok(!pkg.files.includes("src"));
  assert.notEqual(build.compilerOptions.sourceMap, true);
  assert.notEqual(build.compilerOptions.declarationMap, true);
});

test("the bin path is the one npm keeps when it publishes", async () => {
  const pkg = await read("package.json");
  assert.equal(pkg.bin.koya, "dist/cli.js");
});
