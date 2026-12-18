/**
 * Service worker: the server's label bundle (`web/i18n?lang=…`, the texts of
 * BMP's localisation keys) kept per environment and language in
 * storage.local, so property labels and categories read like Configuration
 * Studio's without a read each time.
 *
 * A stored bundle is a dated snapshot: it is read from the server on the
 * first need and again only when the user asks (Refresh), never by itself. A
 * failed read never replaces a good copy, and after one the next need waits
 * FAILED_READ_PAUSE_MS before reading again (an explicit Refresh does not
 * wait). Remove drops it. One key per environment and language
 * (`crev_label_bundle_v1:<environment>|<lang>`), its value names the
 * environment, so a profile purge removes it (local-data.ts).
 *
 * Only the keys the property mask can use are kept (`isMaskLabelKey`): field
 * texts (`<Class>.<field>.displayName`, `.category`, `.description`, hints)
 * and two-part keys (`<Enum>.<constant>` enum labels, `defaultTypes.misc`).
 * The whole English bundle is about 640 KB; storage.local is shared with
 * everything else the extension keeps.
 */

import { log } from './logger';

export const LABEL_BUNDLE_PREFIX = 'crev_label_bundle_v1:';
const VERSION = 1;

/** After a failed read, a load that is not a Refresh waits this long. */
export const FAILED_READ_PAUSE_MS = 30_000;

interface Entry { version: typeof VERSION; environment: string; lang: string; fetchedAt: number; labels: Record<string, string> }

export interface LabelBundle { labels: Readonly<Record<string, string>>; fetchedAt: number }
export interface LabelBundleLoad extends LabelBundle { source: 'cache' | 'network' | 'stale-fallback'; error?: string }

const mem = new Map<string, Entry | null>();
const pending = new Map<string, Promise<LabelBundleLoad>>();
/** Per key: bumped when that key is removed or its profile forgotten. A read
 *  started under an older value is not kept. */
const generations = new Map<string, number>();
/** Bumped when every profile is forgotten (Reset all). */
let epoch = 0;
const failures = new Map<string, { at: number; error: string }>();

const keyOf = (environment: string, lang: string) => `${LABEL_BUNDLE_PREFIX}${environment}|${lang}`;
const generationOf = (key: string) => `${epoch}:${generations.get(key) ?? 0}`;
const bump = (key: string) => generations.set(key, (generations.get(key) ?? 0) + 1);

/** Field text endings the mask resolves (property-labels.ts schemaLabels). */
const FIELD_TEXT = /^(displayName|category|description|hint|hintText|help|helpText|tooltip)$/;

/** Whether the property mask can use the text of `key`: a field's display
 *  name, category, description or hint, or a two-part key (an enum
 *  constant's label `<Enum>.<constant>`, under its own or another prefix,
 *  and `defaultTypes.misc`). */
export function isMaskLabelKey(key: string): boolean {
  const parts = key.split('.');
  if (parts.length === 2) return !!parts[0] && !!parts[1];
  return parts.length > 2 && FIELD_TEXT.test(parts[parts.length - 1]);
}

/** The keys of a bundle the mask can use. */
export function maskLabels(labels: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(labels)) if (typeof v === 'string' && isMaskLabelKey(k)) out[k] = v;
  return out;
}

function valid(v: unknown, environment: string, lang: string): v is Entry {
  const e = v as Entry | undefined;
  return !!e && e.version === VERSION && e.environment === environment && e.lang === lang
    && Number.isFinite(e.fetchedAt) && !!e.labels && typeof e.labels === 'object';
}

/** The stored bundle of `environment` and `lang`, or null. A copy stored
 *  whole by an earlier version is cut to the mask's keys and stored again. */
export async function getLabelBundle(environment: string, lang: string): Promise<LabelBundle | null> {
  const key = keyOf(environment, lang);
  if (!mem.has(key)) {
    const started = generationOf(key);
    try {
      const v = (await chrome.storage.local.get(key))[key];
      if (generationOf(key) !== started) return null;
      if (valid(v, environment, lang)) {
        const labels = maskLabels(v.labels);
        const entry: Entry = { ...v, labels };
        mem.set(key, entry);
        if (Object.keys(labels).length !== Object.keys(v.labels).length) {
          chrome.storage.local.set({ [key]: entry }).catch(e => log.swallow('labelBundle:shrink', e));
        }
      } else mem.set(key, null);
    } catch (e) {
      log.swallow('labelBundle:load', e);
      return null;
    }
  }
  const entry = mem.get(key);
  return entry ? { labels: entry.labels, fetchedAt: entry.fetchedAt } : null;
}

/** The stored bundle; a read only on the first miss or when `force`.
 *  Callers of one environment and language share one read. */
export async function loadLabelBundle(
  environment: string, lang: string, fetcher: () => Promise<Record<string, string>>, force = false, now: () => number = Date.now,
): Promise<LabelBundleLoad> {
  const cached = await getLabelBundle(environment, lang);
  if (!force && cached) return { ...cached, source: 'cache' };
  const key = keyOf(environment, lang);
  const existing = pending.get(key);
  if (existing) return existing;
  // A read failed a moment ago: no new read for an ordinary need.
  const failed = failures.get(key);
  if (!force && failed && now() - failed.at < FAILED_READ_PAUSE_MS) throw new Error(failed.error);
  const requested = generationOf(key);
  const request = (async (): Promise<LabelBundleLoad> => {
    try {
      const labels = maskLabels(await fetcher());
      if (generationOf(key) !== requested) throw new Error('The label read was dropped by a reset');
      failures.delete(key);
      const entry: Entry = { version: VERSION, environment, lang, fetchedAt: Date.now(), labels };
      mem.set(key, entry);
      try { await chrome.storage.local.set({ [key]: entry }); } catch (e) { log.swallow('labelBundle:persist', e); }
      return { labels, fetchedAt: entry.fetchedAt, source: 'network' };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      if (generationOf(key) === requested) failures.set(key, { at: now(), error });
      if (cached) return { ...cached, source: 'stale-fallback', error };
      throw e;
    }
  })();
  pending.set(key, request);
  try { return await request; } finally { if (pending.get(key) === request) pending.delete(key); }
}

/** Remove the stored bundle of one environment and language. Other
 *  environments' reads and copies are not touched. */
export async function removeLabelBundle(environment: string, lang: string): Promise<void> {
  const key = keyOf(environment, lang);
  bump(key);
  failures.delete(key);
  mem.set(key, null);
  try { await chrome.storage.local.remove(key); } catch (e) { log.swallow('labelBundle:remove', e); }
}

/** Drop the memory copies of one profile, or all (the storage keys go with
 *  the local-data purge). Reads of other profiles go on. */
export function forgetProfileLabelBundles(profileId?: string): void {
  if (profileId === undefined) {
    epoch += 1;
    mem.clear();
    failures.clear();
    return;
  }
  const prefix = `${LABEL_BUNDLE_PREFIX}${profileId}@`;
  for (const key of new Set([...mem.keys(), ...pending.keys(), ...failures.keys()])) {
    if (!key.startsWith(prefix)) continue;
    bump(key);
    mem.delete(key);
    failures.delete(key);
  }
}
