import type enMessages from '../../messages/en-IN.json';
import { type AppLocale } from './config';

/** The English catalog is the schema: every other locale must have exactly its keys. */
export type Messages = typeof enMessages;

const loaders: Record<AppLocale, () => Promise<Messages>> = {
  'en-IN': () => import('../../messages/en-IN.json').then((loaded) => loaded.default),
  'hi-IN': () => import('../../messages/hi-IN.json').then((loaded) => loaded.default),
};

/** Loads one catalog on the server; only the active locale is ever imported for a request. */
export function loadMessages(locale: AppLocale): Promise<Messages> {
  return loaders[locale]();
}
