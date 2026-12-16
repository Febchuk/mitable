"use client";

import * as React from "react";

export type DeskFlush = { name: string; flush: () => Promise<boolean> };

export type DeskSaveRegistry = {
  /** Registers a pending-write flusher; returns its deregistration. */
  register(key: string, entry: DeskFlush): () => void;
  /** Writes every pending edit, so a download or publication never ships stale text. */
  flushAll(): Promise<{ ok: boolean; failed: string[] }>;
};

export const DeskSaveRegistryContext = React.createContext<DeskSaveRegistry | null>(null);

export function useDeskSaveRegistry(): DeskSaveRegistry {
  const registry = React.useContext(DeskSaveRegistryContext);
  if (!registry) throw new Error("The review desk must provide a save registry");
  return registry;
}

export function useCreateSaveRegistry(): DeskSaveRegistry {
  const entries = React.useRef(new Map<string, DeskFlush>());
  return React.useMemo<DeskSaveRegistry>(
    () => ({
      register(key, entry) {
        entries.current.set(key, entry);
        return () => {
          entries.current.delete(key);
        };
      },
      async flushAll() {
        const failed: string[] = [];
        for (const entry of [...entries.current.values()]) {
          const ok = await entry.flush().catch(() => false);
          if (!ok) failed.push(entry.name);
        }
        return { ok: failed.length === 0, failed };
      },
    }),
    []
  );
}
