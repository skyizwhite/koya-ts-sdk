import { getList, getListContent, getListContentBySlug, getObject } from "./generated/koya.ts";
import type { GetListParams } from "./generated/koya.ts";
import { checkSegments, checkSpace } from "./http.ts";
import type { Transport } from "./http.ts";
import type {
  AnyModels,
  Delivered,
  FieldName,
  IncludePath,
  ListModels,
  ModelMap,
  ObjectModels,
  Selected,
} from "./models.ts";

export interface ClientOptions {
  /** The server, e.g. `https://cms.example.com`. */
  baseUrl: string;
  space: string;
  /** Made on the space's Keys page. Safe to ship to a browser: it only reads what is published. */
  deliveryKey: string;
  /** Used for every request instead of the global `fetch`: to add headers, a timeout or a cache, or in tests. */
  fetch?: typeof globalThis.fetch;
}

/** What a delivery call reads besides its content: I are the `include` paths it takes, F the `fields`. */
export interface ContentQuery<I extends string = string, F extends string = string> {
  /** Reference fields to embed, dotted for nesting: `["tags", "author.avatar"]`. */
  include?: readonly I[];
  /** Fields to keep in each content; the system fields are always kept. */
  fields?: readonly F[];
  /** Serves the draft instead, for previews. */
  draftKey?: string;
}

export interface ListQuery<I extends string = string, F extends string = string> extends Omit<ContentQuery<I, F>, "draftKey"> {
  /** At most 100: a larger one is taken as 100. Default 10. */
  limit?: number;
  offset?: number;
  /** Field names, `-` for descending: `["-publishedAt", "title"]`. */
  orders?: string | readonly string[];
  /** `title[contains]lisp[and]publishedAt[exists]`; see the delivery API. */
  filters?: string;
  /** Search: the text of the model's text, textarea, slug and rich text fields contains it, or it is a whole id. */
  q?: string;
}

export interface ContentList<T> {
  contents: T[];
  totalCount: number;
  offset: number;
  limit: number;
}

type Result<M extends ModelMap, K extends keyof M, I extends string, F extends string> = Selected<Delivered<M, K, I>, F>;

function joined(value: string | readonly string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === "string" ? value : value.join(",");
}

function params(query: ListQuery & { draftKey?: string } = {}): GetListParams & { draftKey?: string } {
  const out: GetListParams & { draftKey?: string } = {};
  if (query.limit !== undefined) out.limit = query.limit;
  if (query.offset !== undefined) out.offset = query.offset;
  const orders = joined(query.orders);
  if (orders) out.orders = orders;
  if (query.filters) out.filters = query.filters;
  if (query.q) out.q = query.q;
  const fields = joined(query.fields);
  if (fields) out.fields = fields;
  const include = joined(query.include);
  if (include) out.include = include;
  if (query.draftKey) out.draftKey = query.draftKey;
  return out;
}

/**
 * A delivery API client for one space. Pass the `KoyaModels` that `koya types`
 * generates to type every content by its model.
 */
export function createClient<M extends ModelMap = AnyModels>(options: ClientOptions) {
  const transport: Transport = { baseUrl: options.baseUrl, deliveryKey: options.deliveryKey, fetch: options.fetch };
  const space = checkSpace(options.space);

  return {
    /** A page of published contents of a `list` model, newest published first by default. */
    async getList<K extends ListModels<M>, const I extends IncludePath<M, K> = never, const F extends FieldName<M, K> = never>(
      model: K,
      query?: ListQuery<I, F>,
    ): Promise<ContentList<Result<M, K, I, F>>> {
      checkSegments({ model });
      return getList(space, model, params(query), { transport }) as Promise<any>;
    },

    /** One published content of a `list` model, or its draft with `draftKey`. */
    async getListContent<K extends ListModels<M>, const I extends IncludePath<M, K> = never, const F extends FieldName<M, K> = never>(
      model: K,
      id: string,
      query?: ContentQuery<I, F>,
    ): Promise<Result<M, K, I, F>> {
      checkSegments({ model, id });
      return getListContent(space, model, id, params(query), { transport }) as Promise<any>;
    },

    /** One published content of a `list` model, found by its slug; with its `draftKey`, by its draft's slug, and its draft is read. */
    async getListContentBySlug<K extends ListModels<M>, const I extends IncludePath<M, K> = never, const F extends FieldName<M, K> = never>(
      model: K,
      slug: string,
      query?: ContentQuery<I, F>,
    ): Promise<Result<M, K, I, F>> {
      checkSegments({ model, slug });
      return getListContentBySlug(space, model, slug, params(query), { transport }) as Promise<any>;
    },

    /** The content of an `object` model, or its draft with `draftKey`. */
    async getObject<K extends ObjectModels<M>, const I extends IncludePath<M, K> = never, const F extends FieldName<M, K> = never>(
      model: K,
      query?: ContentQuery<I, F>,
    ): Promise<Result<M, K, I, F>> {
      checkSegments({ model });
      return getObject(space, model, params(query), { transport }) as Promise<any>;
    },
  };
}

export type Client<M extends ModelMap = AnyModels> = ReturnType<typeof createClient<M>>;
