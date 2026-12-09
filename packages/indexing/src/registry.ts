import type { ContentAdapter } from '@yoursearch/core';

/** Adapters available to a build, by name. Built-in adapters are injected like any plugin. */
export interface AdapterRegistry {
  get(name: string): ContentAdapter | undefined;
  /** Registered names, sorted. */
  names(): string[];
}

export function createAdapterRegistry(adapters: readonly ContentAdapter[]): AdapterRegistry {
  const byName = new Map<string, ContentAdapter>();
  for (const adapter of adapters) {
    if (byName.has(adapter.name)) {
      throw new Error(`two adapters are registered under the name ${JSON.stringify(adapter.name)}`);
    }
    byName.set(adapter.name, adapter);
  }
  return {
    get: (name) => byName.get(name),
    names: () => [...byName.keys()].sort(),
  };
}
