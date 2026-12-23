import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { segments } from "../src/http.ts";
import { createAdminClient, createClient, createInquiryClient, KoyaError } from "../src/index.ts";
import { mockFetch } from "./support.ts";

const notFound = (e: unknown) => e instanceof KoyaError && e.status === 404 && e.code === "not_found";

// values that would leave their path segment, or that koya never makes
const badIds = ["../../keys/KEYID", "..", "%2e%2e", "a/b", "x?draftKey=abc", "a#b", "", "a".repeat(65), "a b", "abc\n"];
const badSlugs = ["../../objects/settings", "x?draftKey=abc", "a#b", "Hello", "a--b", "-a", "", "abc\n"];
const badNames = ["..", "a/b", "Blog", "1blog", "", "blog?x=1", "blog\n"];

test("the patterns are the OpenAPI document's", async () => {
  const yaml = await readFile(new URL("../openapi/koya.yaml", import.meta.url), "utf8");
  const parameters = yaml.slice(yaml.indexOf("\n  parameters:\n"));
  for (const [name, pattern] of Object.entries(segments)) {
    const match = new RegExp(`\\n    ${name}:\\n(?:      .*\\n)*?      schema: \\{ type: string, pattern: "([^"]+)" \\}`).exec(parameters);
    assert.equal(pattern.source, match?.[1], name);
  }
});

test("a delivery call with an id, slug or model koya never makes is refused as not found, unsent", async () => {
  const { fetch, calls } = mockFetch();
  const client = createClient({ baseUrl: "https://cms.example.com", space: "website", deliveryKey: "koya_d", fetch });
  for (const id of badIds) await assert.rejects(client.getListContent("blog", id), notFound, id);
  for (const slug of badSlugs) await assert.rejects(client.getListContentBySlug("blog", slug), notFound, slug);
  for (const model of badNames) {
    await assert.rejects(client.getList(model), notFound, model);
    await assert.rejects(client.getListContent(model, "a"), notFound, model);
    await assert.rejects(client.getListContentBySlug(model, "a"), notFound, model);
    await assert.rejects(client.getObject(model), notFound, model);
  }
  assert.equal(calls.length, 0);
});

test("a client for a space koya never makes is not made", () => {
  for (const space of badNames) {
    assert.throws(() => createClient({ baseUrl: "https://cms.example.com", space, deliveryKey: "koya_d" }), /is not a space name/, space);
    assert.throws(() => createAdminClient({ baseUrl: "https://cms.example.com", space, managementKey: "koya_mgmt_x" }), /is not a space name/, space);
    assert.throws(() => createInquiryClient({ baseUrl: "https://cms.example.com", space, inquiryKey: "koya_inq_x" }), /is not a space name/, space);
  }
});

test("an inquiry sent to a model koya never makes is refused as not found, unsent", async () => {
  const { fetch, calls } = mockFetch();
  const inquiries = createInquiryClient({ baseUrl: "https://cms.example.com", space: "website", inquiryKey: "koya_inq_x", fetch });
  for (const model of badNames) await assert.rejects(inquiries.submit(model, {}), notFound, model);
  assert.equal(calls.length, 0);
});

test("an admin call with an id, slug or model koya never makes is refused as not found, unsent", async () => {
  const { fetch, calls } = mockFetch();
  const admin = createAdminClient({ baseUrl: "https://cms.example.com", space: "website", managementKey: "koya_mgmt_x", fetch });
  const byId: Array<(id: string) => Promise<unknown>> = [
    (id) => admin.getListContent("blog", id),
    (id) => admin.updateListContent("blog", id, {}),
    (id) => admin.publishListContent("blog", id),
    (id) => admin.unpublishListContent("blog", id),
    (id) => admin.discardListContentDraft("blog", id),
    (id) => admin.deleteListContent("blog", id),
    (id) => admin.getListContentDraftKey("blog", id),
    (id) => admin.deleteDeliveryKey(id),
    (id) => admin.getMedia(id),
    (id) => admin.updateMedia(id, { alt: "" }),
    (id) => admin.deleteMedia(id),
  ];
  const byModel: Array<(model: string) => Promise<unknown>> = [
    (model) => admin.getList(model),
    (model) => admin.getListContent(model, "a"),
    (model) => admin.getListContentBySlug(model, "a"),
    (model) => admin.createListContent(model, {}),
    (model) => admin.updateListContent(model, "a", {}),
    (model) => admin.publishListContent(model, "a"),
    (model) => admin.unpublishListContent(model, "a"),
    (model) => admin.discardListContentDraft(model, "a"),
    (model) => admin.deleteListContent(model, "a"),
    (model) => admin.getListContentDraftKey(model, "a"),
    (model) => admin.getObject(model),
    (model) => admin.updateObject(model, {}),
    (model) => admin.publishObject(model),
    (model) => admin.unpublishObject(model),
    (model) => admin.discardObjectDraft(model),
    (model) => admin.getObjectDraftKey(model),
  ];
  for (const call of byId) for (const id of badIds) await assert.rejects(call(id), notFound, `${call} ${id}`);
  for (const slug of badSlugs) await assert.rejects(admin.getListContentBySlug("blog", slug), notFound, slug);
  for (const call of byModel) for (const model of badNames) await assert.rejects(call(model), notFound, `${call} ${model}`);

  assert.equal(calls.length, 0);
});

test("ids, slugs and names koya makes are sent as they are", async () => {
  const { fetch, calls } = mockFetch({ body: {} }, { body: {} }, { body: {} }, { body: {} }, { body: {} }, { body: {} });
  const client = createClient({ baseUrl: "https://cms.example.com", space: "my-site", deliveryKey: "koya_d", fetch });
  await client.getListContent("blog-post", "01J_abc-XYZ");
  await client.getListContentBySlug("blog-post", "hello-2-world");
  const admin = createAdminClient({ baseUrl: "https://cms.example.com", space: "my-site", managementKey: "koya_mgmt_x", fetch });
  await admin.deleteListContent("blog-post", "a".repeat(64));
  await admin.getMedia("01JCX5V3QK8D2N7R4T6W9Y0ZAB");
  await admin.deleteDeliveryKey("k3j5h2n8m4p1");
  await admin.getObject("site-settings");
  assert.deepEqual(
    calls.map((c) => c.url.pathname),
    [
      "/api/v1/my-site/lists/blog-post/01J_abc-XYZ",
      "/api/v1/my-site/lists/blog-post/slugs/hello-2-world",
      `/admin/api/v1/my-site/lists/blog-post/${"a".repeat(64)}`,
      "/admin/api/v1/my-site/media/01JCX5V3QK8D2N7R4T6W9Y0ZAB",
      "/admin/api/v1/my-site/keys/k3j5h2n8m4p1",
      "/admin/api/v1/my-site/objects/site-settings",
    ],
  );
});
