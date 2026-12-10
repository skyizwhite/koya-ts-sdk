import {
  createAdminListContent,
  createDeliveryKey,
  deleteAdminListContent,
  deleteDeliveryKey,
  deleteMedia,
  deploySchema,
  discardAdminListContentDraft,
  discardAdminObjectDraft,
  getAdminList,
  getAdminListContent,
  getAdminListContentBySlug,
  getAdminListContentDraftKey,
  getAdminObject,
  getAdminObjectDraftKey,
  getMe,
  getMedia,
  getSchema,
  listDeliveryKeys,
  listMedia,
  planSchema,
  publishAdminListContent,
  publishAdminObject,
  unpublishAdminListContent,
  unpublishAdminObject,
  updateAdminListContent,
  updateAdminObject,
  updateMedia,
  uploadMedia,
} from "./generated/koya.ts";
import type {
  AdminContent as RawAdminContent,
  ContentData,
  GetAdminListParams,
  ListMediaParams,
  PublishContent,
  Schema,
} from "./generated/koya.ts";
import { checkSegments, checkSpace } from "./http.ts";
import type { Transport } from "./http.ts";
import type { AnyModels, ListModels, ModelMap, ObjectModels } from "./models.ts";

export interface AdminClientOptions {
  baseUrl: string;
  space: string;
  /** Made on the space's Keys page. It can change everything in the space: keep it on a server. */
  managementKey: string;
  /** Used for every request instead of the global `fetch`: to add headers, a timeout or a cache, or in tests. */
  fetch?: typeof globalThis.fetch;
}

/** A content as the admin API returns it: both versions, as stored. */
export interface AdminContent<Data> extends Omit<RawAdminContent, "published" | "draft"> {
  published: Data | null;
  draft: Data | null;
}

export interface AdminContentList<Data> {
  contents: AdminContent<Data>[];
  totalCount: number;
  offset: number;
  limit: number;
}

/**
 * Field values merged onto a draft: any may be left out, and `null` removes an
 * optional one. The merged data is checked whole, so a required one stays.
 */
export type DataInput<Data> = { [F in keyof Data]?: {} extends Pick<Data, F> ? Data[F] | null : Data[F] };

/**
 * What `createListContent` takes besides the data. The timestamps (ISO 8601) are
 * for importing contents made elsewhere; the server sets each one left out.
 */
export interface CreateOptions {
  /** Publish at once instead of saving a draft. */
  publish?: boolean;
  createdAt?: string;
  updatedAt?: string;
  /** Stored only when publishing. */
  publishedAt?: string;
  revisedAt?: string;
}

export interface AdminListQuery {
  /** At most 100: a larger one is taken as 100. Default 10. */
  limit?: number;
  offset?: number;
  orders?: string | readonly string[];
  filters?: string;
  /** Search the text fields, as the delivery API's `q`; it applies to the draft when there is one. */
  q?: string;
}

export interface PublishOptions<Data> {
  /**
   * Published instead of the draft, whole: it replaces the published data, so
   * its required fields are required.
   */
  data?: Data;
  /** The publish date (ISO 8601) instead of the first one's; `revisedAt` is set to now either way. */
  publishedAt?: string;
}

/** What `listMedia` takes: `q` matches file names; `limit` is at most 100 (a larger one is taken as 100), default 10. */
export type MediaQuery = ListMediaParams;

export interface DeployOptions {
  /** Apply destructive changes too. Without it they are refused with `409 destructive_changes`. */
  force?: boolean;
}

/**
 * An admin API client for one space: its schema, contents, delivery keys and
 * media. Pass the generated `KoyaModels` to type content data.
 */
export function createAdminClient<M extends ModelMap = AnyModels>(options: AdminClientOptions) {
  const transport: Transport = { baseUrl: options.baseUrl, managementKey: options.managementKey, fetch: options.fetch };
  const space = checkSpace(options.space);
  const init = { transport };
  type Data<K extends keyof M> = M[K]["data"];
  type Content<K extends keyof M> = Promise<AdminContent<Data<K>>>;

  return {
    /** Who the key is, and the server's version. */
    getMe: () => getMe(init),

    getSchema: () => getSchema(space, init),
    /** What `deploySchema` of this schema would change; stores nothing. */
    planSchema: (schema: Schema) => planSchema(space, schema, init),
    deploySchema: (schema: Schema, { force = false }: DeployOptions = {}) =>
      deploySchema(space, schema, force ? { force: "true" } : undefined, init),

    /** Every content of a `list` model, drafts included; filters, orders and `q` apply to the draft when there is one. */
    async getList<K extends ListModels<M>>(model: K, query: AdminListQuery = {}): Promise<AdminContentList<Data<K>>> {
      checkSegments({ model });
      const params: GetAdminListParams = {};
      if (query.limit !== undefined) params.limit = query.limit;
      if (query.offset !== undefined) params.offset = query.offset;
      if (query.orders) params.orders = typeof query.orders === "string" ? query.orders : query.orders.join(",");
      if (query.filters) params.filters = query.filters;
      if (query.q) params.q = query.q;
      return getAdminList(space, model, params, init) as Promise<any>;
    },
    /** One content of a `list` model, reached through its id: both versions, as stored. */
    async getListContent<K extends ListModels<M>>(model: K, id: string): Content<K> {
      checkSegments({ model, id });
      return getAdminListContent(space, model, id, init) as Promise<any>;
    },
    /** One content of a `list` model, found by its published slug or its draft's: both versions, as stored. */
    async getListContentBySlug<K extends ListModels<M>>(model: K, slug: string): Content<K> {
      checkSegments({ model, slug });
      return getAdminListContentBySlug(space, model, slug, init) as Promise<any>;
    },
    /** Saved as a draft unless `publish`; its required fields are required in a draft too. */
    async createListContent<K extends ListModels<M>>(model: K, data: Data<K>, options: CreateOptions = {}): Content<K> {
      checkSegments({ model });
      return createAdminListContent(space, model, { data: data as ContentData, ...options }, init) as Promise<any>;
    },
    /**
     * Merged onto the current draft (or the published data): keys given replace, `null` removes.
     * What results is checked whole, so a required field cannot be removed.
     */
    async updateListContent<K extends ListModels<M>>(model: K, id: string, data: DataInput<Data<K>>): Content<K> {
      checkSegments({ model, id });
      return updateAdminListContent(space, model, id, { data }, init) as Promise<any>;
    },
    /** Publishes `data` when given, else the draft, else re-publishes. */
    async publishListContent<K extends ListModels<M>>(model: K, id: string, options: PublishOptions<Data<K>> = {}): Content<K> {
      checkSegments({ model, id });
      return publishAdminListContent(space, model, id, options as PublishContent, init) as Promise<any>;
    },
    /**
     * Takes it off the delivery API, keeping its data as a draft. Refused with `409 not_published`
     * when it is not published, and `409 in_use` while another content refers to it.
     */
    async unpublishListContent<K extends ListModels<M>>(model: K, id: string): Content<K> {
      checkSegments({ model, id });
      return unpublishAdminListContent(space, model, id, init) as Promise<any>;
    },
    /**
     * Drops the draft of a published content. Refused with `409 not_published` when it is not
     * published, and `409 no_draft` when it has no draft.
     */
    async discardListContentDraft<K extends ListModels<M>>(model: K, id: string): Content<K> {
      checkSegments({ model, id });
      return discardAdminListContentDraft(space, model, id, init) as Promise<any>;
    },
    /** Refused with `409 in_use` while another content refers to it. */
    deleteListContent: async (model: ListModels<M>, id: string) => {
      checkSegments({ model, id });
      return deleteAdminListContent(space, model, id, init);
    },
    /** The key that serves the draft through the delivery API, for preview URLs. */
    getListContentDraftKey: async (model: ListModels<M>, id: string) => {
      checkSegments({ model, id });
      return (await getAdminListContentDraftKey(space, model, id, init)).draftKey;
    },

    /**
     * The one content of an `object` model, reached through the model: both versions, as stored.
     * Refused with `404 not_found` until its first update or publish.
     */
    async getObject<K extends ObjectModels<M>>(model: K): Content<K> {
      checkSegments({ model });
      return getAdminObject(space, model, init) as Promise<any>;
    },
    /**
     * Merged onto the current draft (or the published data), and checked whole. The first
     * update makes the content, so it must give the required fields.
     */
    async updateObject<K extends ObjectModels<M>>(model: K, data: DataInput<Data<K>>): Content<K> {
      checkSegments({ model });
      return updateAdminObject(space, model, { data }, init) as Promise<any>;
    },
    /** Publishes `data` when given, else the draft, else re-publishes; `data` makes the content when it has none. */
    async publishObject<K extends ObjectModels<M>>(model: K, options: PublishOptions<Data<K>> = {}): Content<K> {
      checkSegments({ model });
      return publishAdminObject(space, model, options as PublishContent, init) as Promise<any>;
    },
    /**
     * Takes it off the delivery API, keeping its data as a draft. Refused with `409 not_published`
     * when it is not published, and `409 in_use` while another content refers to it.
     */
    async unpublishObject<K extends ObjectModels<M>>(model: K): Content<K> {
      checkSegments({ model });
      return unpublishAdminObject(space, model, init) as Promise<any>;
    },
    /** Drops its draft. Refused with `409 not_published` when it is not published, and `409 no_draft` when it has no draft. */
    async discardObjectDraft<K extends ObjectModels<M>>(model: K): Content<K> {
      checkSegments({ model });
      return discardAdminObjectDraft(space, model, init) as Promise<any>;
    },
    /** The key that serves the draft through the delivery API, for preview URLs. */
    getObjectDraftKey: async (model: ObjectModels<M>) => {
      checkSegments({ model });
      return (await getAdminObjectDraftKey(space, model, init)).draftKey;
    },

    /** The keys, without their plaintext, and the webhook secret. */
    listDeliveryKeys: () => listDeliveryKeys(space, init),
    /** The plaintext `key` is in this answer only. */
    createDeliveryKey: (label = "") => createDeliveryKey(space, { label }, init),
    deleteDeliveryKey: async (id: string) => {
      checkSegments({ id });
      return deleteDeliveryKey(space, id, init);
    },

    /** A page of the space's media, newest first. */
    listMedia: (query: MediaQuery = {}) => listMedia(space, query, init),
    getMedia: async (id: string) => {
      checkSegments({ id });
      return getMedia(space, id, init);
    },
    /**
     * Stores one file or several, in order, with `alt` given to all of them; none is refused
     * with `400 bad_request`. PNG, JPEG, GIF or WebP, told by the file's first bytes, up to 20 MB
     * each and 20 MB together: more is refused with `413 too_large`, an empty file with
     * `422 empty_file`, another type with `422 unsupported_type`. A Blob is stored as `blob`:
     * give a `File` for its name, in Node `new File([await fs.openAsBlob(path)], "cover.png")`.
     */
    uploadMedia: async (files: Blob | readonly Blob[], { alt }: { alt?: string } = {}) =>
      (await uploadMedia(space, { file: Array.isArray(files) ? [...files] : [files as Blob], ...(alt ? { alt } : {}) }, init)).media,
    updateMedia: async (id: string, { alt }: { alt: string }) => {
      checkSegments({ id });
      return updateMedia(space, id, { alt }, init);
    },
    /** Refused with `409 in_use` while a content uses it. */
    deleteMedia: async (id: string) => {
      checkSegments({ id });
      return deleteMedia(space, id, init);
    },
  };
}

export type AdminClient<M extends ModelMap = AnyModels> = ReturnType<typeof createAdminClient<M>>;
