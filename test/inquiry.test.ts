import assert from "node:assert/strict";
import { test } from "node:test";
import { createInquiryClient, KoyaError } from "../src/index.ts";
import type { KoyaModels } from "./fixtures/koya.gen.ts";
import { mockFetch } from "./support.ts";

const options = { baseUrl: "https://cms.example.com/", space: "website", inquiryKey: "koya_inq_x" };

test("submit posts the data to the inquiry model with the inquiry key and gives the inquiry's id", async () => {
  const { fetch, calls } = mockFetch({ status: 201, body: { id: "inq1" } });
  const client = createInquiryClient<KoyaModels>({ ...options, fetch });
  const sent = await client.submit("contact", { name: "Ann", email: "ann@example.com", message: "Hello" });
  assert.deepEqual(sent, { id: "inq1" });
  const [call] = calls;
  assert.equal(call?.method, "POST");
  assert.equal(call?.url.href, "https://cms.example.com/api/v1/website/inquiries/contact");
  assert.equal(call?.headers.get("authorization"), "Bearer koya_inq_x");
  assert.deepEqual(JSON.parse(String(call?.body)), { data: { name: "Ann", email: "ann@example.com", message: "Hello" } });
});

test("a model koya never makes is refused before anything is sent", async () => {
  const { fetch, calls } = mockFetch();
  const client = createInquiryClient({ ...options, fetch });
  await assert.rejects(client.submit("../contact", {}), (e: unknown) => e instanceof KoyaError && e.status === 404);
  assert.equal(calls.length, 0);
});

test("an inquiry the server refuses is a KoyaError with its problems", async () => {
  const problem = { field: "email", code: "required", message: "email is required" };
  const { fetch } = mockFetch({ status: 422, body: { error: { code: "validation_failed", message: "invalid", details: [problem] } } });
  const client = createInquiryClient({ ...options, fetch });
  await assert.rejects(client.submit("contact", { name: "Ann" }), (e: unknown) => {
    assert.ok(e instanceof KoyaError);
    assert.equal(e.code, "validation_failed");
    assert.deepEqual(e.details, [problem]);
    return true;
  });
});
