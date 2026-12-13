import { useEffect, useState } from 'preact/hooks';

/**
 * A module that is fetched on first use (a separate chunk), so the main bundle does not carry the
 * room card or the colony charts until a player asks for them. `use()` is a hook: it returns the
 * module once it has arrived, null before (callers render nothing meanwhile). The fetch starts
 * the first time a caller passes `want` true.
 */
export function lazyModule<T>(load: () => Promise<T>): { use(want?: boolean): T | null } {
  let mod: T | null = null;
  let started = false;
  const waiting = new Set<() => void>();
  const start = (): void => {
    if (started) return;
    started = true;
    load().then(
      (m) => {
        mod = m;
        for (const w of [...waiting]) w();
      },
      () => {
        started = false; // a failed fetch may be retried the next time something asks
      },
    );
  };
  return {
    use(want = true): T | null {
      const [, bump] = useState(0);
      useEffect(() => {
        if (!want || mod !== null) return undefined;
        const wake = (): void => bump((n) => n + 1);
        waiting.add(wake);
        start();
        return () => {
          waiting.delete(wake);
        };
      }, [want]);
      return mod;
    },
  };
}
