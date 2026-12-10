# koya-ts-sdk

A TypeScript client for [koya](https://github.com/skyizwhite/koya), a
self-hosted headless CMS:

- **Delivery API** — `getList` / `getListContent` / `getListContentBySlug` /
  `getObject`, typed by model, `include` and `fields` included.
- **Admin API** — schema, contents, delivery keys and media, with a management key.
- **A `koya` CLI** — `plan`, `deploy`, `pull` and `types`, to run from npm scripts.

ESM, nothing at runtime but `fetch`: Node 22.18+, Deno, Bun, edge runtimes.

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
field is accepted and every content is `{ [field: string]: unknown }`. A
client exported from a project that emits declarations is given its type:
`export const koya: Client<KoyaModels> = createClient<KoyaModels>({ ... })`
(`AdminClient<KoyaModels>` for the admin client).

A reference inside a custom field or a repeater's rows is included through it:
`include: ["meta.author", "blocks.by"]` embeds `author` in `meta`, and `by` in
each row that has it.

`include` embeds three levels at most (`author.mentor.mentor`; a custom field
or a repeater is not a level of its own) and 1000 contents in all, each counted
as often as it is embedded; past either,
the server answers `400 bad_query`. The type of `include` allows three levels.

`fields` narrows the result type too: `fields: ["title"]` gives `{ title }`
with the system fields (`id`, `createdAt`, `updatedAt`, `publishedAt`,
`revisedAt`), which are always delivered.

Errors are thrown as `KoyaError` with the server's `status`, `code`, `message`
and `details`. Two codes are the SDK's own: `http_error`, for an error answer
that is not koya's JSON (from a proxy in front of it, say), and `not_json`,
for a 2xx answer that is not JSON, which koya never gives: its `status` is the
2xx one, and the server is most likely not koya.

Both clients check what goes into a URL path. A model, id or slug that koya
never makes (one outside its pattern in the OpenAPI document, such as `Hello`
for a slug or `../keys/x` for an id) is not sent: the call is refused with a
`KoyaError` of status 404 and code `not_found`, as the server answers for
content that does not exist, so a slug taken from a URL can be passed as it is.
A space name koya never makes is a mistake in the options: `createClient` and
`createAdminClient` throw on it.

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
// a draft; the required fields are required in a draft too
const post = await admin.createListContent("blog", { title: "Hello", slug: "hello", cover: cover!.id });
await admin.updateListContent("blog", post.id, { cover: null }); // merged: null removes a field
await admin.publishListContent("blog", post.id);

await admin.updateObject("about", { body: "<p>Hi</p>" }); // an object model's content: no id
await admin.publishObject("about");
```

| | |
|---|---|
| the key | `getMe()`: its space and the server version |
| the schema | `getSchema()`, `planSchema(schema)`, `deploySchema(schema, { force })` |
| a `list` model's contents, through their ids | `getList` (with `q`), `getListContent`, `getListContentBySlug`, `createListContent`, `updateListContent`, `publishListContent`, `unpublishListContent`, `discardListContentDraft`, `deleteListContent`, `getListContentDraftKey` |
| an `object` model's content, through the model | `getObject`, `updateObject` (the first update makes it, so it gives the required fields), `publishObject`, `unpublishObject`, `discardObjectDraft`, `getObjectDraftKey` |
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
and on the generated property. `defineSchema` types a custom field's fields as
the server takes them (no `slug`, `custom` or `repeater` field, no `unique`, no
`was`); a schema passed without it is checked when it is deployed.

`koya types` types a custom field's value as its own `<Name>Data` /
`<Name>Fields` pair (`SeoData`, `SeoFields`), a repeater's as an array of
`{ fieldId: "heading" } & HeadingData` rows, and a `many` media field's as
`Media[]` when delivered: a file that is gone drops out. A `boolean` field is
optional whether it is `required` or not: koya leaves one that was never given
out of the content, and it reads as `false`.

What a release of koya-ts-sdk reads from `KoyaModels` stays the same through
1.x: a file `koya types` wrote keeps working after an upgrade within the major
version. Run `koya types` again after upgrading to type what the new release
adds. How a model is laid out inside `KoyaModels` is the SDK's own: name a
content's type with `Delivered<KoyaModels, "blog">` and the `<Name>Data` /
`<Name>Fields` interfaces, and a helper generic over the models with
`M extends ModelMap`.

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
| `koya plan` | what `deploy` would change; `!` marks a destructive change, and the contents a tightened option would leave out of fit are listed under it |
| `koya deploy` | deploys the schema. Destructive changes are asked about on a terminal and refused elsewhere, unless `--force`; while stored contents do not fit, it is refused whatever `--force` says |
| `koya pull [-o file]` | the deployed schema as JSON |
| `koya types [--from config\|server\|file.json] [-o file]` | writes `KoyaModels` and a `<Name>Data` / `<Name>Fields` pair per model and per custom field a model uses |

`types` reads the config's schema when it has one, the server's otherwise — so a
project whose schema lives elsewhere (a Lisp site, say) can still type its content.

The CLI reads `KOYA_URL`, `KOYA_SPACE` and `KOYA_MANAGEMENT_KEY`, over the
config's `url` and `space`, and a `.env` in the current directory. The
management key is only ever read from the environment.

Each command that reaches the server first asks its version. A server older
than the koya this koya-ts-sdk is made for, or of another major version, is
warned of on stderr, and the command goes on.

## Developing

Node comes from [mise](https://mise.jdx.dev), as `mise.toml` pins it: `mise install`,
then run commands where mise is activated, or prefix them with `mise exec --`.

```sh
npm install
npm run openapi:sync [-- 0.27.2 | ../koya/docs/openapi.yaml]   # also src/generated/koya-version.ts; default: koya's latest release
npm run generate    # openapi/koya.yaml -> src/generated/koya.ts (orval)
npm test
npm run typecheck   # also checks the type-level tests in test/types.test.ts
npm run build
```

`src/generated/` is generated from koya's OpenAPI document and checked in; the
hand-written layer over it is `client.ts`, `admin.ts`, `models.ts`, `typegen.ts`
and `cli.ts`. Every generated call goes through `koyaFetch` in `http.ts`, which
adds the key the path needs and turns error answers, and answers that are not
JSON, into `KoyaError`.

## Releasing

Bump `version` in `package.json`, commit, and push the tag `v<version>`: the
Publish workflow checks the tag against `package.json`, runs the type check and
the tests, builds `dist/` and publishes it to npm with provenance. Only a
`vX.Y.Z` tag starts it; a prerelease tag does not.

## License

MIT
