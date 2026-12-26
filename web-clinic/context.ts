import { createContext, useContext } from 'react';
import type { Lang } from '../src/clinic/types';
import type { Change, ChartView, Identity } from './records';

export type Session = {
  who: Identity;
  view: ChartView;
  lang: Lang;
  busy: boolean;
  commit: (change: Change, confirm?: boolean) => Promise<boolean>;
  logout: () => Promise<void>;
  lock: () => void;
  notify: (message: string, error?: boolean) => void;
};
export const SessionContext = createContext<Session | null>(null);
export function useClinic() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('Verified session required.');
  return value;
}
