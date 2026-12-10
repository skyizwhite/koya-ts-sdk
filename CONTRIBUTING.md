# Contributing to koya-ts-sdk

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

A release made after `npm run openapi:sync` to a newer koya that the SDK now
needs also changes the koya version the README says it works with.
