import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { koyaVersion } from "../src/generated/koya-version.ts";

test("the README names the koya the CLI's version check is made for", async () => {
  const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
  assert.equal(/It works with koya (\d+\.\d+\.\d+)\s/.exec(readme)?.[1], koyaVersion);
});
