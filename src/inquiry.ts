import { submitInquiry } from "./generated/koya.ts";
import { checkSegments, checkSpace } from "./http.ts";
import type { Transport } from "./http.ts";
import type { AnyModels, InquiryData, InquiryModels, ModelMap } from "./models.ts";

export interface InquiryClientOptions {
  /** The server, e.g. `https://cms.example.com`. */
  baseUrl: string;
  space: string;
  /** Made on the space's Keys page. Keep it on the site's server: anyone who has it can send inquiries. */
  inquiryKey: string;
  /** Used for every request instead of the global `fetch`: to add headers, a timeout or a cache, or in tests. */
  fetch?: typeof globalThis.fetch;
}

/**
 * A client that sends what a site's form receives to an `inquiry` model of one
 * space, from the site's server. Pass the `KoyaModels` that `koya types`
 * generates to type each inquiry by its model.
 */
export function createInquiryClient<M extends ModelMap = AnyModels>(options: InquiryClientOptions) {
  const transport: Transport = { baseUrl: options.baseUrl, inquiryKey: options.inquiryKey, fetch: options.fetch };
  const space = checkSpace(options.space);

  return {
    /**
     * Keeps `data` as a new inquiry of `model`, at its first status, and gives
     * its id. A field the model does not declare, or an `internal` one, is
     * refused with `422`, as is a value that does not fit.
     */
    async submit<K extends InquiryModels<M>>(model: K, data: InquiryData<M, K>): Promise<{ id: string }> {
      checkSegments({ model });
      return submitInquiry(space, model, { data: data as { [field: string]: unknown } }, { transport });
    },
  };
}

export type InquiryClient<M extends ModelMap = AnyModels> = ReturnType<typeof createInquiryClient<M>>;
