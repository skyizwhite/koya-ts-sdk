// Type-level checks: `npm run typecheck` fails when one of these stops holding.
import { test } from "node:test";
import type * as sdk from "../src/index.ts";
import type {
  AdminClient,
  Client,
  ContentQuery,
  CreatedDeliveryKey,
  CustomField,
  Deleted,
  Delivered,
  DeliveryKeys,
  DeployResult,
  InquiryClient,
  ListQuery,
  Me,
  Media,
  MediaList,
  MediaWithReferences,
  Misfit,
} from "../src/index.ts";
import { defineSchema } from "../src/index.ts";
import type { GetAdminListParams, ListMediaParams } from "../src/generated/koya.ts";
import type { AdminListQuery, MediaQuery } from "../src/index.ts";
import type { KoyaModels } from "./fixtures/koya.gen.ts";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
function expect<T extends true>(): void {}

type M = KoyaModels;
type Blog = Delivered<M, "blog">;
type BlogWithTags = Delivered<M, "blog", "tags" | "author.mentor">;

expect<Equal<Blog["tags"], string[] | null | undefined>>();
expect<Equal<Blog["cover"], Media | null | undefined>>();
expect<Equal<Blog["publishedAt"], string | null>>();
expect<Equal<BlogWithTags["tags"], Delivered<M, "tag">[] | null | undefined>>();
// author.mentor embeds author, and the mentor inside it
expect<Equal<NonNullable<BlogWithTags["author"]>["mentor"], Delivered<M, "author"> | null | undefined>>();
expect<Equal<Delivered<M, "blog", "tags">["author"], string | null | undefined>>();
expect<Equal<Delivered<M, "author", "mentor.mentor">["mentor"], Delivered<M, "author", "mentor"> | null | undefined>>();

// custom fields and repeaters: media expanded when delivered, references ids unless included through them
expect<Equal<Blog["gallery"], Media[] | null | undefined>>();
expect<Equal<M["blog"]["data"]["gallery"], string[] | null | undefined>>();
expect<Equal<NonNullable<Blog["meta"]>["image"], Media | null | undefined>>();
expect<Equal<NonNullable<Blog["meta"]>["author"], string | null | undefined>>();
expect<Equal<NonNullable<Delivered<M, "blog", "meta.author.mentor">["meta"]>["author"], Delivered<M, "author", "mentor"> | null | undefined>>();
type Block = Blog["blocks"][number];
expect<Equal<Extract<Block, { fieldId: "quote" }>["by"], string[] | null | undefined>>();
type BlockWithBy = Delivered<M, "blog", "blocks.by">["blocks"][number];
expect<Equal<Extract<BlockWithBy, { fieldId: "quote" }>["by"], Delivered<M, "author">[] | null | undefined>>();
expect<Equal<Extract<BlockWithBy, { fieldId: "heading" }>["text"], string>>();
expect<Equal<M["blog"]["data"]["blocks"][number]["fieldId"], "heading" | "quote">>();

declare const client: Client<M>;
async function calls() {
  const page = await client.getList("blog", { fields: ["title"] });
  // fields narrows the content's own fields; the system fields are always there
  expect<Equal<keyof (typeof page.contents)[number], "id" | "createdAt" | "updatedAt" | "publishedAt" | "revisedAt" | "title">>();
  const settings = await client.getObject("site-settings");
  // a boolean is left out of the answer when it was never given, required or not; absent is false
  expect<Equal<typeof settings.maintenance, boolean | undefined>>();
  // @ts-expect-error an object model is not listed
  client.getList("site-settings");
  // @ts-expect-error only reference fields can be included
  client.getList("blog", { include: ["title"] });
  // @ts-expect-error nor a media field inside an embedded content
  client.getList("blog", { include: ["author.avatar"] });
  client.getList("blog", { include: ["meta.author.mentor", "blocks.by"] });
  // @ts-expect-error a custom field is included through its references, not whole
  client.getList("blog", { include: ["meta"] });
  // @ts-expect-error nor a repeater
  client.getList("blog", { include: ["blocks"] });
  // the server embeds three levels at most
  client.getList("author", { include: ["mentor.mentor.mentor"] });
  // @ts-expect-error a fourth is 400 bad_query
  client.getList("author", { include: ["mentor.mentor.mentor.mentor"] });
  client.getList("blog", { include: ["meta.author.mentor.mentor"] });
  // @ts-expect-error a custom field is not a level of its own, so this is a fourth
  client.getList("blog", { include: ["meta.author.mentor.mentor.mentor"] });
  client.getList("blog", { include: ["blocks.by.mentor.mentor"] });
  // @ts-expect-error nor is a repeater
  client.getList("blog", { include: ["blocks.by.mentor.mentor.mentor"] });
  // @ts-expect-error a list model is not an object
  client.getObject("blog");
  const bySlug = await client.getListContentBySlug("blog", "hello-world", { fields: ["title"] });
  expect<Equal<keyof typeof bySlug, "id" | "createdAt" | "updatedAt" | "publishedAt" | "revisedAt" | "title">>();
  // @ts-expect-error an object model has no slug to reach it by
  client.getListContentBySlug("site-settings", "x");
}
void calls;

declare const admin: AdminClient<M>;
async function adminCalls() {
  const settings = await admin.getObject("site-settings");
  expect<Equal<typeof settings.published, M["site-settings"]["data"] | null>>();
  await admin.updateObject("site-settings", { maintenance: true });
  expect<Equal<M["site-settings"]["data"]["maintenance"], boolean | null | undefined>>();
  // @ts-expect-error a list model's contents are reached through their ids
  admin.getObject("blog");
  // @ts-expect-error an object model's content is reached through the model
  admin.getListContent("site-settings", "id");
  // @ts-expect-error nor made as one of many
  admin.createListContent("site-settings", {});
  // @ts-expect-error nor reached by a slug
  admin.getListContentBySlug("site-settings", "x");
  // @ts-expect-error the server makes a content's id
  admin.createListContent("blog", { title: "x", blocks: [{ fieldId: "heading", text: "Hi" }] }, { id: "x" });
  // a required field is required in a draft too
  // @ts-expect-error blocks is required
  admin.createListContent("blog", { title: "x" });
  // @ts-expect-error and is not removed with null
  admin.createListContent("blog", { title: "x", blocks: null });
  admin.createListContent("blog", { title: "x", blocks: [{ fieldId: "heading", text: "Hi" }], slug: null });
  // publishing data replaces the published data whole, so it is held to required too
  // @ts-expect-error title is required
  admin.publishListContent("blog", "id", { data: { blocks: [{ fieldId: "heading", text: "Hi" }] } });
  admin.publishListContent("blog", "id", { data: { title: "x", blocks: [{ fieldId: "heading", text: "Hi" }] } });
  // an update is merged: any field may be left out, and an optional one removed with null
  admin.updateListContent("blog", "id", { slug: null });
  // @ts-expect-error not a required one: the merged data is checked whole
  admin.updateListContent("blog", "id", { title: null });
  admin.updateObject("site-settings", { postsPerPage: null, maintenance: null });

  expect<Equal<Awaited<ReturnType<typeof admin.getMe>>, Me>>();
  expect<Equal<Awaited<ReturnType<typeof admin.deploySchema>>, DeployResult>>();
  expect<Equal<Awaited<ReturnType<typeof admin.getMedia>>, MediaWithReferences>>();
  expect<Equal<Awaited<ReturnType<typeof admin.listMedia>>, MediaList>>();
  expect<Equal<Awaited<ReturnType<typeof admin.listDeliveryKeys>>, DeliveryKeys>>();
  expect<Equal<Awaited<ReturnType<typeof admin.createDeliveryKey>>, CreatedDeliveryKey>>();
}
void adminCalls;

declare const inquiries: InquiryClient<M>;
async function inquiryCalls() {
  const sent = await inquiries.submit("contact", { name: "Ann", email: "a@example.com", message: "Hi", topic: "work" });
  expect<Equal<typeof sent, { id: string }>>();
  // @ts-expect-error a required field is left out
  await inquiries.submit("contact", { name: "Ann", email: "a@example.com" });
  // @ts-expect-error an internal field is the owner's, not the form's
  await inquiries.submit("contact", { name: "Ann", email: "a@example.com", message: "Hi", assignee: "Bob" });
  // @ts-expect-error only an inquiry model takes inquiries
  await inquiries.submit("blog", { title: "x" });
  // @ts-expect-error an inquiry model is not delivered
  await client.getList("contact");
}
void inquiryCalls;

declare const untypedInquiries: InquiryClient;
async function untypedInquiryCalls() {
  await untypedInquiries.submit("anything", { x: 1 });
}
void untypedInquiryCalls;

declare const untyped: Client;
async function untypedCalls() {
  const page = await untyped.getList("anything", { include: ["a.b"], fields: ["id", "x"] });
  expect<Equal<(typeof page.contents)[number]["x"], unknown>>();
  const item = await untyped.getListContent("anything", "id");
  expect<Equal<typeof item.id, string>>();
  await untyped.getObject("settings");
}
void untypedCalls;

// the query types take what the calls are typed by, with defaults
const query: ListQuery = { include: ["anything"], fields: ["x"], limit: 1 };
const one: ContentQuery<"tags", "title"> = { include: ["tags"], fields: ["title"], draftKey: "dk" };
void query;
void one;
// the answers' types are exported by name
expect<Equal<Misfit["version"], "draft" | "published" | undefined>>();
expect<Equal<Awaited<ReturnType<typeof admin.deleteMedia>>, Deleted>>();

// only the types a user writes are exported; the shape koya types writes stays the SDK's own
// @ts-expect-error
type _ModelShape = sdk.ModelShape;
// @ts-expect-error
type _RefShape = sdk.RefShape;
// @ts-expect-error
type _Refs = sdk.Refs;

// a custom field's fields are not slug, custom or repeater, and are neither unique nor renamed
defineSchema({
  models: [],
  customFields: [
    { name: "seo", fields: [{ name: "title", type: "text", maxLength: 60 }, { name: "image", type: "media" }] },
    // @ts-expect-error slug
    { name: "a", fields: [{ name: "s", type: "slug" }] },
    // @ts-expect-error custom
    { name: "b", fields: [{ name: "c", type: "custom", customField: "seo" }] },
    // @ts-expect-error repeater
    { name: "c", fields: [{ name: "r", type: "repeater", customFields: ["seo"] }] },
    // @ts-expect-error unique
    { name: "d", fields: [{ name: "t", type: "text", unique: true }] },
    { name: "f", fields: [{ name: "t", type: "text", unique: false }] },
    // @ts-expect-error unique is a text field's option only
    { name: "g", fields: [{ name: "t", type: "textarea", unique: false }] },
    // @ts-expect-error was
    { name: "e", fields: [{ name: "t", type: "text", was: "old" }] },
    // @ts-expect-error internal is an inquiry model's own fields' only
    { name: "h", fields: [{ name: "t", type: "text", internal: true }] },
  ],
});
// a webhook names, per model, the field or fields it sends
defineSchema({
  webhooks: [
    { label: "chat", url: "https://chat.example/hook", on: "submit", fields: { contact: ["subject", "topic"], blog: "title" } },
    // @ts-expect-error the fields are given per model
    { label: "flat", url: "https://chat.example/hook", fields: ["subject"] },
  ],
  models: [],
});
const seo: CustomField = { name: "seo", fields: [{ name: "title", type: "text" }] };
void seo;

// the hand-written queries take what the API does: a sync that changes its parameters fails here
// (AdminListQuery also takes `orders` as an array, so only its names are held to the API's)
expect<Equal<MediaQuery, ListMediaParams>>();
expect<Equal<keyof AdminListQuery, keyof GetAdminListParams>>();

test("types hold (checked by tsc)", () => {});
