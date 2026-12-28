import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { t } from '../../clinic/copy';
import type { ClinicSettings, Lang, VaultData } from '../../clinic/types';

export type Commit = (edit: (data: VaultData) => void) => Promise<VaultData>;
export type Patch = (changes: Partial<ClinicSettings>) => Promise<void>;
export type BackGuard = RefObject<(() => boolean) | null>;

export function useBackGuard(guardRef: BackGuard, handler: () => boolean) {
  useLayoutEffect(() => {
    guardRef.current = handler;
    return () => {
      guardRef.current = null;
    };
  }, [guardRef, handler]);
}

// A page owns its notices. Pending actions may not overwrite a later page's state.
export function useSettingsTask(lang: Lang) {
  const [busy, setBusy] = useState('');
  const pending = useRef(false);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const clear = () => setError(null);
  async function run(key: string, work: () => Promise<void>, failure?: string) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(key);
    clear();
    try {
      await work();
      return true;
    } catch {
      setError({ key, message: failure ?? t(lang, 'failed') });
      return false;
    } finally {
      pending.current = false;
      setBusy('');
    }
  }
  return { run, busy, blocked: !!busy, pending, clear, error };
}
