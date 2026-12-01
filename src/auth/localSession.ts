import * as SecureStore from 'expo-secure-store';

const KEY = 'clinician-session-v1';

export type LocalSession = {
  uid: string;
  startedAtMs?: number;
  lastActivityMs: number;
  biometricEnabled: boolean;
  biometricPromptDismissed: boolean;
};

function parseSession(raw: string): LocalSession | null {
  try {
    const parsed = JSON.parse(raw) as Partial<LocalSession>;
    const lastActivityMs = parsed.lastActivityMs;
    if (typeof parsed.uid !== 'string' || typeof lastActivityMs !== 'number') return null;
    return {
      uid: parsed.uid,
      lastActivityMs,
      startedAtMs: typeof parsed.startedAtMs === 'number' ? parsed.startedAtMs : lastActivityMs,
      biometricEnabled: parsed.biometricEnabled === true,
      biometricPromptDismissed: parsed.biometricPromptDismissed === true,
    };
  } catch {
    return null;
  }
}

export async function loadLocalSession(): Promise<LocalSession | null> {
  const raw = await SecureStore.getItemAsync(KEY);
  return raw ? parseSession(raw) : null;
}

let pending: Promise<void> = Promise.resolve();

function updateSession(operation: () => Promise<void>) {
  const next = pending.then(operation);
  pending = next.catch(() => undefined);
  return next;
}

export function saveLocalSession(session: LocalSession): Promise<void> {
  return updateSession(() => SecureStore.setItemAsync(KEY, JSON.stringify(session)));
}

export function clearLocalSession(): Promise<void> {
  return updateSession(() => SecureStore.deleteItemAsync(KEY));
}
