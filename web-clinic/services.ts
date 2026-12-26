import { initializeApp } from 'firebase/app';
import { initializeAuth, browserSessionPersistence, type Auth, type User } from 'firebase/auth';
import { firebaseConfigFromBundle } from '../src/auth/runtimeConfig';
import type { Identity } from './records';

const config = firebaseConfigFromBundle();
export const dbName = 'vsa-clinic-' + (config?.projectId ?? 'unavailable');
export const clockKey = dbName + '-activity';
export function openAccount(): Auth | null {
  if (!config) return null;
  return initializeAuth(initializeApp(config), { persistence: browserSessionPersistence });
}

export function identity(user: User): Identity {
  return { uid: user.uid, email: user.email ?? '', emailVerified: user.emailVerified };
}
export function isCurrent(auth: Auth, who: Identity) {
  return (
    auth.currentUser?.emailVerified === true &&
    who.emailVerified &&
    auth.currentUser.uid === who.uid
  );
}
export function playConfirmation() {
  const audio = new Audio('/confirm.wav');
  audio.volume = 0.4;
  void audio.play().catch(() => undefined);
}

export function setAccountLanguage(auth: Auth, lang: 'vi' | 'en') {
  auth.languageCode = lang;
}
export function newTicket(fingerprint: string) {
  return { fingerprint, id: crypto.randomUUID(), createdAtMs: Date.now() };
}
