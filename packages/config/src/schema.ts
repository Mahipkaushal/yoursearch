import { z } from 'zod';

/**
 * The configuration schema. It describes shape and types only, and contains no
 * transforms or refinements, so `z.toJSONSchema` can represent all of it for editors.
 * Semantic checks (path confinement, hard ceilings, URL rules) run in `resolveConfig`.
 * Numeric ranges of index settings are validated by `@yoursearch/core` itself, so the
 * two can never disagree.
 */

const positiveInt = z.int().min(1);
const finite = z.number();

const sourceSchema = z
  .strictObject({
    id: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
      .describe('Stable source id, used in document ids and as the `source` filter value.'),
    adapter: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,63}$/)
      .describe(
        'Adapter name: `markdown`, `mdx`, `json`, or a custom adapter registered in a code config.',
      ),
    type: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe("Default document type for this source, e.g. 'doc' or 'post'. Defaults to 'page'."),
    onInvalid: z
      .enum(['error', 'skip'])
      .optional()
      .describe('Overrides the top-level onInvalid policy for this source.'),
    options: z
      .unknown()
      .optional()
      .describe("Adapter options, validated by the adapter's own parser."),
  })
  .describe('One configured content source.');

const indexSettingsShape = {
  fields: z
    .strictObject({
      title: finite.optional(),
      headings: finite.optional(),
      tags: finite.optional(),
      description: finite.optional(),
      authors: finite.optional(),
      content: finite.optional(),
      code: finite.optional(),
    })
    .optional()
    .describe('Searchable field weights. Omitted fields are not searchable when this is set.'),
  ranking: z
    .strictObject({
      bm25: z
        .strictObject({ k: finite.optional(), b: finite.optional(), d: finite.optional() })
        .optional(),
      typeBoost: z.record(z.string(), finite).optional(),
      exactTitleBoost: finite.optional(),
      recency: z
        .union([
          z.null(),
          z.strictObject({
            field: z.enum(['publishedAt', 'modifiedAt']),
            halfLifeDays: finite,
            weight: finite,
          }),
        ])
        .optional(),
    })
    .optional(),
  query: z
    .strictObject({
      combineWith: z.enum(['AND', 'OR']).optional(),
      relaxToOr: z.boolean().optional(),
      prefix: z.boolean().optional(),
      prefixMinLength: z.int().optional(),
      fuzzy: z.boolean().optional(),
      fuzziness: finite.optional(),
      fuzzyMinLength: z.int().optional(),
      maxFuzzy: z.int().optional(),
      weights: z.strictObject({ fuzzy: finite.optional(), prefix: finite.optional() }).optional(),
      maxQueryChars: z.int().optional(),
      maxQueryTerms: z.int().optional(),
      defaultLimit: z.int().optional(),
      maxLimit: z.int().optional(),
      maxOffset: z.int().optional(),
      maxFacetValues: z.int().optional(),
      maxFilterValues: z.int().optional(),
      defaultSuggestLimit: z.int().optional(),
      maxSuggestLimit: z.int().optional(),
    })
    .optional(),
  analyzer: z
    .strictObject({
      foldDiacritics: z.boolean().optional(),
      minTokenLength: z.int().optional(),
      maxTokenLength: z.int().optional(),
      preserve: z.array(z.string()).optional(),
      splitCompounds: z.boolean().optional(),
    })
    .optional(),
  filters: z
    .array(z.string())
    .optional()
    .describe(
      "Filterable fields: 'type', 'tags', 'source', 'language', 'authors', 'metadata.<key>'.",
    ),
  store: z
    .strictObject({
      content: z
        .enum(['excerpt', 'full', 'none'])
        .optional()
        .describe(
          "Published content: 'excerpt' (default), 'full', or 'none'. All of it is public.",
        ),
      excerptChars: z.int().optional(),
      metadata: z
        .array(z.string())
        .optional()
        .describe('Metadata keys published in the document store.'),
    })
    .optional(),
  docStore: z
    .strictObject({ chunkTargetBytes: z.int().optional(), maxChunkBytes: z.int().optional() })
    .optional(),
};

export const configSchema = z
  .strictObject({
    $schema: z.string().optional().describe('JSON Schema reference for editors; ignored.'),
    outDir: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Output directory for the published artifacts, relative to the project root. Default 'public/yoursearch'.",
      ),
    site: z
      .strictObject({
        baseUrl: z
          .string()
          .optional()
          .describe('Canonical site origin, used to compare document URLs.'),
        allowHttp: z
          .boolean()
          .optional()
          .describe('Allow absolute http: document URLs. Off by default; reported as a warning.'),
      })
      .optional(),
    sources: z.array(sourceSchema).min(1).describe('Content sources, in priority order.'),
    includeDrafts: z
      .boolean()
      .optional()
      .describe('Index documents marked `draft: true`. Default false.'),
    onInvalid: z
      .enum(['error', 'skip'])
      .optional()
      .describe(
        "What an invalid document does: 'error' fails the build (default), 'skip' excludes it.",
      ),
    dedupe: z
      .strictObject({
        ids: z.enum(['error', 'first']).optional(),
        urls: z.enum(['first', 'error']).optional(),
        content: z.enum(['warn', 'off']).optional(),
      })
      .optional(),
    limits: z
      .strictObject({
        markdownFileBytes: positiveInt.optional(),
        jsonFileBytes: positiveInt.optional(),
        frontmatterBytes: positiveInt.optional(),
        yamlAliasCount: z.int().min(0).optional(),
        astDepth: positiveInt.optional(),
        jsonRecordsPerFile: positiveInt.optional(),
        documentsPerSource: positiveInt.optional(),
        documentsTotal: positiveInt.optional(),
        contentChars: positiveInt.optional(),
        codeChars: positiveInt.optional(),
      })
      .optional(),
    budgets: z
      .strictObject({
        maxIndexRawBytes: positiveInt.optional(),
        warnIndexRawBytes: positiveInt.optional(),
        maxIndexTransferBytes: positiveInt.optional(),
        warnIndexTransferBytes: positiveInt.optional(),
      })
      .optional(),
    ...indexSettingsShape,
  })
  .describe('YourSearch configuration (yoursearch.config.json).');

/** The configuration as written by the user (JSON or code). */
export type ConfigInput = z.input<typeof configSchema>;
