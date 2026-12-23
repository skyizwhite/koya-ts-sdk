import type { ApiError, Change, ValidationProblem } from "./generated/koya.ts";

/** What a client hands every generated call: where the server is and how to authenticate. */
export interface Transport {
  baseUrl: string;
  deliveryKey?: string | undefined;
  inquiryKey?: string | undefined;
  managementKey?: string | undefined;
  fetch?: typeof globalThis.fetch | undefined;
}

// optional only because the generated calls take their options optionally; the
// clients always pass it
export type KoyaRequestInit = RequestInit & { transport?: Transport };

/**
 * A non-2xx answer from the server, carrying its `{"error": {...}}` body; or,
 * with code `not_json`, a 2xx answer that is not JSON, which koya never gives.
 */
export class KoyaError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ValidationProblem[] | Change[] | undefined;

  constructor(status: number, code: string, message: string, details?: ValidationProblem[] | Change[], options?: { cause?: unknown }) {
    super(message, options);
    this.name = "KoyaError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function authHeaders(path: string, transport: Transport): Record<string, string> {
  if (/^\/api\/v1\/[^/]+\/inquiries\//.test(path)) {
    if (!transport.inquiryKey) throw new Error("koya-ts-sdk: sending an inquiry needs an inquiryKey");
    return { Authorization: `Bearer ${transport.inquiryKey}` };
  }
  if (path.startsWith("/api/")) {
    if (!transport.deliveryKey) throw new Error("koya-ts-sdk: the delivery API needs a deliveryKey");
    return { Authorization: `Bearer ${transport.deliveryKey}` };
  }
  if (path.startsWith("/admin/api/")) {
    if (!transport.managementKey) throw new Error("koya-ts-sdk: the admin API needs a managementKey");
    return { Authorization: `Bearer ${transport.managementKey}` };
  }
  return {};
}

function isApiError(value: unknown): value is ApiError {
  return typeof value === "object" && value !== null && typeof (value as ApiError).error?.code === "string";
}

/** The mutator every generated call goes through (see orval.config.ts). */
export async function koyaFetch<T>(path: string, init: KoyaRequestInit): Promise<T> {
  const { transport, ...request } = init;
  if (!transport) throw new Error("koya-ts-sdk: call the API through createClient, createInquiryClient or createAdminClient");
  const headers = new Headers(request.headers);
  headers.set("Accept", "application/json");
  for (const [name, value] of Object.entries(authHeaders(path, transport))) headers.set(name, value);

  const fetch = transport.fetch ?? globalThis.fetch;
  const response = await fetch(transport.baseUrl.replace(/\/+$/, "") + path, { ...request, headers });
  const text = await response.text();
  const type = response.headers.get("content-type") ?? "";
  const isJson = /^application\/json\s*(;|$)/i.test(type);
  let json: unknown;
  let parsed = false;
  let parseError: unknown;
  if (isJson && text) {
    try {
      json = JSON.parse(text);
      parsed = true;
    } catch (e) {
      parseError = e;
    }
  }

  if (!response.ok) {
    if (isApiError(json)) {
      throw new KoyaError(response.status, json.error.code, json.error.message, json.error.details);
    }
    throw new KoyaError(response.status, "http_error", `HTTP ${response.status}`);
  }
  // every answer koya gives is JSON: anything else is from something that is not koya
  if (!parsed) {
    const what = !isJson ? `it is ${type || "of no content type"}` : text ? "it does not parse" : "it is empty";
    const message = `The answer to ${path.split("?")[0]} is not JSON: ${what}`;
    throw new KoyaError(response.status, "not_json", message, undefined, parseError === undefined ? undefined : { cause: parseError });
  }
  return json as T;
}

// The path parameters' patterns in koya's OpenAPI document (test/paths.test.ts
// holds them to it). A value outside its pattern is never one koya made, and it
// may not stay in its path segment: `..`, `%2e%2e`, `/`, `?` and `#` would take
// the request to another route.
export const segments = {
  space: /^[a-z][a-z0-9-]*$/,
  model: /^[a-z][a-z0-9-]*$/,
  id: /^[A-Za-z0-9_-]{1,64}$/,
  slug: /^[a-z0-9]+(-[a-z0-9]+)*$/,
};

/**
 * A client's space, checked when it is made: one koya never makes is a mistake
 * in its options, not a content that is missing.
 */
export function checkSpace(space: string): string {
  if (typeof space !== "string" || !segments.space.test(space)) {
    throw new Error(`koya-ts-sdk: ${JSON.stringify(space)} is not a space name`);
  }
  return space;
}

/**
 * Refuses, before anything is sent, a model, id or slug koya never makes, with
 * the `404 not_found` the server gives for one that does not exist.
 */
export function checkSegments(values: { model?: string; id?: string; slug?: string }): void {
  for (const [kind, value] of Object.entries(values) as ["model" | "id" | "slug", string][]) {
    if (typeof value !== "string" || !segments[kind].test(value)) {
      throw new KoyaError(404, "not_found", `There is no ${kind} ${JSON.stringify(value)}: koya makes none like it`);
    }
  }
}
