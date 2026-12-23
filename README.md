# koya-ts-sdk

A TypeScript client for [koya](https://github.com/skyizwhite/koya), a
self-hosted headless CMS:

- **Delivery API** — `getList` / `getListContent` / `getListContentBySlug` /
  `getObject`, typed by model, `include` and `fields` included.
- **Inquiries** — `submit` what a site's form receives to an `inquiry` model,
  from the site's server, with an inquiry key.
- **Admin API** — schema, contents, delivery keys and media, with a management key.
- **A `koya` CLI** — `plan`, `deploy`, `pull` and `types`, to run from npm scripts.

ESM, nothing at runtime but `fetch`: Node 22.18+, Deno, Bun, edge runtimes.
Its types need TypeScript 5.0+.

It works with koya 1.2.0 and its later releases of the same major version. A
koya release whose site needs a newer koya-ts-sdk says so in its notes.

```sh
npm install koya-ts-sdk
```

## Reading content

```ts
import { createClient } from "koya-ts-sdk";
import type { KoyaModels } from "./koya.gen.ts";

const koya = createClient<KoyaModels>({
  baseUrl: "https://cms.example.com",
  space: "website",
  deliveryKey: process.env.KOYA_DELIVERY_KEY!,
});

const { contents, totalCount } = await koya.getList("blog", {
  limit: 10,
  orders: ["-publishedAt"],
  filters: "title[contains]lisp",
  include: ["tags", "author.team"], // embeds tags, author, and team inside author
});
contents[0]?.tags; // the tag contents; ids when not included

const found = await koya.getList("blog", { q: "macros" }); // the text fields, rich text as its text, or a whole id

const post = await koya.getListContent("blog", id, { draftKey }); // a draft, for previews
const bySlug = await koya.getListContentBySlug("blog", "hello-world"); // its model's slug field
const draft = await koya.getListContentBySlug("blog", slug, { draftKey }); // by its draft's slug
const about = await koya.getObject("about");
```

`createClient` works on a server and in a browser: the delivery API answers
cross-origin requests from any site. A delivery key in a page can be read by
anyone who loads it, and it reads only what is published. Keep draft keys on
preview pages.

`KoyaModels` is what `koya types` writes (below). Without it every model and
field is accepted and every content is `{ [field: string]: unknown }`. Name a
content's type with `Delivered<KoyaModels, "blog", "tags">` (the include paths
last), not by indexing `KoyaModels`. A typed client exported from a project
that emits declarations needs its type written: `export const koya:
Client<KoyaModels> = createClient<KoyaModels>(...)`.

A reference inside a custom field or a repeater's rows is included through it:
`include: ["meta.author", "blocks.by"]` embeds `author` in `meta`, and `by` in
each row that has it.

`include` embeds three levels at most (`author.mentor.mentor`) and 1000
contents in all, each counted as often as it is embedded; past either, the
server answers `400 bad_query`.

`fields` narrows the result type too: `fields: ["title"]` gives `{ title }`
with the system fields (`id`, `createdAt`, `updatedAt`, `publishedAt`,
`revisedAt`), which are always delivered.

Errors are thrown as `KoyaError` with the server's `status`, `code`, `message`
and `details`. An error answer that is not koya's (from a proxy, say) has the
code `http_error`, and a 2xx answer that is not JSON `not_json`. A model, id or
slug that cannot exist is refused as `404 not_found` without a request, so a
slug from a URL can be passed as it is.

## Sending an inquiry

An `inquiry` model keeps what a site's form sends, for the owner to read and
follow up in koya's admin UI. The site's server receives the form and sends it
on:

```ts
import { createInquiryClient } from "koya-ts-sdk";

const inquiries = createInquiryClient<KoyaModels>({
  baseUrl: "https://cms.example.com",
  space: "website",
  inquiryKey: process.env.KOYA_INQUIRY_KEY!,
});

const { id } = await inquiries.submit("contact", { name, email, message });
```

The inquiry key, made on the space's Keys page, only sends inquiries, but
anyone who has it can: keep it on the server, and put the site's own spam
protection in front of the form. `submit` takes the model's fields but its
`internal` ones, which the owner fills in on the admin UI; a value that does
not fit is refused as `422 validation_failed`, with each problem in `details`.
What an inquiry model takes is in koya's
[schema.md](https://github.com/skyizwhite/koya/blob/master/docs/schema.md#inquiry-model),
and what keeping visitors' data asks of whoever runs koya in its
[operations.md](https://github.com/skyizwhite/koya/blob/master/docs/operations.md#personal-data).

## Managing content

The management key can change everything in its space: use it on a server only.

```ts
import { createAdminClient } from "koya-ts-sdk";
import { openAsBlob } from "node:fs";

const admin = createAdminClient<KoyaModels>({
  baseUrl: "https://cms.example.com",
  space: "website",
  managementKey: process.env.KOYA_MANAGEMENT_KEY!,
});

const [cover] = await admin.uploadMedia(new File([await openAsBlob("cover.png")], "cover.png"), { alt: "Cover" });
const post = await admin.createListContent("blog", { title: "Hello", slug: "hello", cover: cover!.id }); // a draft
await admin.updateListContent("blog", post.id, { cover: null }); // null removes a field
await admin.publishListContent("blog", post.id);

await admin.updateObject("about", { body: "<p>Hi</p>" }); // an object model's content: no id
await admin.publishObject("about");
```

| | |
|---|---|
| the key | `getMe()`: its space and the server version |
| the schema | `getSchema()`, `planSchema(schema)`, `deploySchema(schema, { force })` |
| a `list` model's contents, through their ids | `getList` (with `q`), `getListContent`, `getListContentBySlug`, `createListContent`, `updateListContent`, `publishListContent`, `unpublishListContent`, `discardListContentDraft`, `deleteListContent`, `getListContentDraftKey` |
| an `object` model's content, through the model | `getObject`, `updateObject` (the first update makes it), `publishObject`, `unpublishObject`, `discardObjectDraft`, `getObjectDraftKey` |
| delivery keys | `listDeliveryKeys` (with the webhook secret), `createDeliveryKey(label)`, `deleteDeliveryKey(id)` |
| media | `listMedia`, `getMedia`, `uploadMedia`, `updateMedia(id, { alt })`, `deleteMedia` |

## The CLI

`koya.config.ts` at the project root holds the schema, when the project owns it:

```ts
import { defineConfig, defineSchema } from "koya-ts-sdk";

export default defineConfig({
  url: "https://cms.example.com",
  space: "website",
  schema: defineSchema({
    webhooks: [{ label: "revalidate", url: "https://example.com/api/revalidate" }],
    models: [
      {
        name: "blog",
        kind: "list",
        label: "title",
        history: true,
        fields: [
          { name: "title", type: "text", required: true },
          { name: "slug", type: "slug", required: true },
          { name: "cover", type: "media" },
          { name: "author", type: "reference", model: "author" },
          { name: "tags", type: "reference", model: "tag", many: true },
          { name: "gallery", type: "media", many: true },
          { name: "meta", type: "custom", customField: "seo" },
          { name: "blocks", type: "repeater", customFields: ["heading", "quote"] },
        ],
      },
      { name: "tag", kind: "list", fields: [{ name: "name", type: "text", required: true }] },
      {
        name: "author",
        kind: "list",
        fields: [
          { name: "name", type: "text", required: true },
          { name: "team", type: "reference", model: "team" },
        ],
      },
      { name: "team", kind: "list", fields: [{ name: "name", type: "text", required: true }] },
      { name: "about", kind: "object", fields: [{ name: "body", type: "richtext" }] },
    ],
    customFields: [
      {
        name: "seo",
        fields: [
          { name: "title", type: "text" },
          { name: "image", type: "media", help: "1200x630" },
          { name: "author", type: "reference", model: "author" },
        ],
      },
      { name: "heading", fields: [{ name: "text", type: "text", required: true }] },
      { name: "quote", fields: [{ name: "text", type: "textarea" }, { name: "by", type: "reference", model: "author" }] },
    ],
  }),
  types: { out: "src/koya.gen.ts" },
});
```

The document is the one koya's
[schema.md](https://github.com/skyizwhite/koya/blob/master/docs/schema.md)
specifies, typed field by field. The space itself is made in koya's admin UI.

The config is an ES module: in a project whose `package.json` does not say
`"type": "module"`, name it `koya.config.mts`.

A custom field is a set of fields defined once in `customFields`: a `custom`
field holds one of them as an object, and a `repeater` holds any number of rows,
each naming its custom field in `fieldId`. A `media` field with `many` holds
several files in order. `help` on any field is shown under it in the editor,
and on the generated property.

`koya types` types a custom field's value as its own `<Name>Data` /
`<Name>Fields` pair (`SeoData`, `SeoFields`), a repeater's as an array of
`{ fieldId: "heading" } & HeadingData` rows, and a `many` media field's as
`Media[]` when delivered: a file that is gone drops out.

A file `koya types` wrote keeps working when koya-ts-sdk is upgraded within its
major version; run `koya types` again to type what the new release adds.

```json
{
  "scripts": {
    "koya:plan": "koya plan",
    "koya:deploy": "koya deploy",
    "koya:types": "koya types"
  }
}
```

| Command | |
|---|---|
| `koya plan` | what `deploy` would change; `!` marks a destructive change, and the contents or inquiries a change would leave out of fit are listed under it |
| `koya deploy` | deploys the schema. Destructive changes are asked about on a terminal and refused elsewhere, unless `--force`; while stored contents or inquiries do not fit, it is refused whatever `--force` says |
| `koya pull [-o file]` | the deployed schema as JSON |
| `koya types [--from config\|server\|file.json] [-o file]` | writes `KoyaModels` and a `<Name>Data` / `<Name>Fields` pair per model and per custom field a model uses; an `inquiry` model has its `<Name>Data` alone, what a form sends |

`types` reads the config's schema when it has one, the server's otherwise — so a
project whose schema lives elsewhere (a Lisp site, say) can still type its content.

The CLI reads `KOYA_URL`, `KOYA_SPACE` and `KOYA_MANAGEMENT_KEY`, over the
config's `url` and `space`, and a `.env` in the current directory. The
management key is only ever read from the environment.

Each command that reaches the server first asks its version. A server older
than the koya this koya-ts-sdk is made for, or of another major version, is
warned of on stderr, and the command goes on.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for developing and releasing koya-ts-sdk.

## License

MIT
