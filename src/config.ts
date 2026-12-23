import type {
  CustomField as AnyCustomField,
  CustomFieldField,
  Field,
  Model,
  RepeaterField,
  Schema,
  SlugField,
  Webhook,
} from "./generated/koya.ts";

// each member of a union without `was` or `internal`, and with `unique` at most false where it has `unique`
type Inside<T> = T extends { unique?: unknown }
  ? Omit<T, "unique" | "was" | "internal"> & { unique?: false; was?: never; internal?: never }
  : T extends unknown
    ? Omit<T, "was" | "internal"> & { was?: never; internal?: never }
    : never;

/** A field inside a custom field: any type but `slug`, `custom` and `repeater`, neither `unique`, `internal` nor renamed with `was`. */
export type CustomFieldMember = Inside<Exclude<Field, SlugField | CustomFieldField | RepeaterField>>;

/**
 * A set of fields a model uses as one field of type `custom`, or as the rows of
 * a `repeater`. None of its fields may be named `fieldId`. `defineSchema` holds
 * custom fields to this type; a `Schema` taken as it is (one from `getSchema`,
 * say) is checked by the server when it is deployed.
 */
export interface CustomField extends Omit<AnyCustomField, "fields"> {
  fields: CustomFieldMember[];
}

/** A schema document (`koyaSchema: 1`), as SCHEMA.md in koya specifies it. */
export function defineSchema(schema: { webhooks?: Webhook[]; models: Model[]; customFields?: CustomField[] }): Schema {
  return { koyaSchema: 1, ...schema };
}

export interface Config {
  /** The server; `KOYA_URL` overrides it. */
  url?: string;
  /** The space the schema is deployed to; `KOYA_SPACE` overrides it. */
  space?: string;
  /** What `koya plan` / `deploy` send, and what `koya types` reads without `--from`. */
  schema?: Schema;
  types?: {
    /** Where `koya types` writes, relative to the config file. Default `koya.gen.ts`. */
    out?: string;
  };
}

/**
 * The shape of `koya.config.ts`. The management key is never in it: the CLI reads
 * it from `KOYA_MANAGEMENT_KEY`.
 */
export function defineConfig(config: Config): Config {
  return config;
}

export type { Field, Model, Schema, Webhook };
