// @yoursearch/indexing public API. Modules not exported here are internal.

export { build, BUILD_DIR, readBuildReport, REPORT_FILE, validate } from './build.ts';
export type { BuildOptions, BuildReport, BuildResult } from './build.ts';
export type { BuildIdentity, InputFactors } from './identity.ts';
export { inspectArtifacts } from './inspect.ts';
export type { IndexInspection } from './inspect.ts';
export { ArtifactError, openIndexFromDirectory } from './io/loader.ts';
export type { LoadedIndex } from './io/loader.ts';
export { createAdapterRegistry } from './registry.ts';
export type { AdapterRegistry } from './registry.ts';
export type { Diagnostic, Exclusion, ExclusionReason } from './report/diagnostics.ts';
export type {
  BudgetStatus,
  FileSize,
  PublicationReport,
  PublishedDocument,
} from './report/publication.ts';
export { VERSION } from './version.ts';
