import type { DictionaryCode } from '../types/reader';
import type { RemotePackMeta } from './remoteDictionaryPacks';
import wiktionaryIndex from './wiktionaryPacks.index.json';
import packCaEs from './dictionaries/pack-ca-es.json';
import packDeEs from './dictionaries/pack-de-es.json';
import packEnEs from './dictionaries/pack-en-es.json';
import packEsLiterario from './dictionaries/pack-es-literario.json';
import packFrEs from './dictionaries/pack-fr-es.json';
import packItEs from './dictionaries/pack-it-es.json';
import packJaEs from './dictionaries/pack-ja-es.json';
import packLaEs from './dictionaries/pack-la-es.json';
import packPtEs from './dictionaries/pack-pt-es.json';
import packRuEs from './dictionaries/pack-ru-es.json';

/**
 * Diccionarios de PapelVivo.
 *
 * Los paquetes se importan como módulos, así que viajan dentro del bundle: se
 * instalan solos al abrir la app y la consulta nunca toca la red. El usuario
 * sólo puede añadir o quitar diccionarios propios (JSON/CSV/TXT).
 */

export type PackEntries = Record<
  string,
  {
    pos: string;
    phonetic?: string;
    definitions: string[];
    example?: string;
    sourceLabel: string;
  }
>;

export interface DictionaryPackMeta {
  id: string;
  lang: DictionaryCode;
  targetLang: DictionaryCode;
  title: string;
  subtitle: string;
  entryCountLabel: string;
  entries: PackEntries;
}

export interface DownloadedPackRecord {
  id: string;
  lang: DictionaryCode;
  title: string;
  installedAt: string;
  entries: PackEntries;
}

const entries = (pack: unknown): PackEntries => pack as PackEntries;

const PACKS: DictionaryPackMeta[] = [
  {
    id: 'pack-es-literario',
    lang: 'es',
    targetLang: 'es',
    title: 'Español Literario y Clásico (Ampliado)',
    subtitle: 'Vocabulario literario, arcaísmos, náutica y términos de edición',
    entryCountLabel: 'Ampliación ES',
    entries: entries(packEsLiterario),
  },
  {
    id: 'pack-en-es',
    lang: 'en',
    targetLang: 'es',
    title: 'English ↔ Español (Bilingüe + Definición)',
    subtitle: 'Léxico inglés de lectura, literatura y ciencia con traducción al español',
    entryCountLabel: 'EN → ES',
    entries: entries(packEnEs),
  },
  {
    id: 'pack-de-es',
    lang: 'de',
    targetLang: 'es',
    title: 'Deutsch ↔ Español (Bilingüe)',
    subtitle: 'Vocabulario alemán narrativo, sustantivos y verbos frecuentes',
    entryCountLabel: 'DE → ES',
    entries: entries(packDeEs),
  },
  {
    id: 'pack-fr-es',
    lang: 'fr',
    targetLang: 'es',
    title: 'Français ↔ Español (Bilingüe)',
    subtitle: 'Términos literarios franceses y léxico para bande dessinée',
    entryCountLabel: 'FR → ES',
    entries: entries(packFrEs),
  },
  {
    id: 'pack-it-es',
    lang: 'it',
    targetLang: 'es',
    title: 'Italiano ↔ Español (Bilingüe)',
    subtitle: 'Vocabulario italiano de literatura clásica y ensayo',
    entryCountLabel: 'IT → ES',
    entries: entries(packItEs),
  },
  {
    id: 'pack-pt-es',
    lang: 'pt',
    targetLang: 'es',
    title: 'Português ↔ Español (Bilingüe)',
    subtitle: 'Léxico lusófono contemporáneo y equivalencias en español',
    entryCountLabel: 'PT → ES',
    entries: entries(packPtEs),
  },
  {
    id: 'pack-ca-es',
    lang: 'ca',
    targetLang: 'es',
    title: 'Català ↔ Español',
    subtitle: 'Diccionario catalán-español para narrativa y ensayo',
    entryCountLabel: 'CA → ES',
    entries: entries(packCaEs),
  },
  {
    id: 'pack-la-es',
    lang: 'la',
    targetLang: 'es',
    title: 'Latín Clásico ↔ Español',
    subtitle: 'Locuciones, raíces clásicas y léxico histórico',
    entryCountLabel: 'LA → ES',
    entries: entries(packLaEs),
  },
  {
    id: 'pack-ja-es',
    lang: 'ja',
    targetLang: 'es',
    title: 'Japonés Básico / Manga ↔ Español',
    subtitle: 'Términos japoneses frecuentes en manga, novelas ligeras y cultura',
    entryCountLabel: 'JA → ES',
    entries: entries(packJaEs),
  },
  {
    id: 'pack-ru-es',
    lang: 'ru',
    targetLang: 'es',
    title: 'Русский / Ruso ↔ Español',
    subtitle: 'Léxico ruso básico y términos clásicos de narrativa',
    entryCountLabel: 'RU → ES',
    entries: entries(packRuEs),
  },
];

export const DICTIONARY_PACK_CATALOG: DictionaryPackMeta[] = PACKS;

/**
 * Packs de vocabulario real que se descargan aparte (no viajan en el bundle).
 * El índice lo genera `scripts/build-wiktionary-packs.mjs`.
 */
export const REMOTE_DICTIONARY_PACKS: RemotePackMeta[] = wiktionaryIndex.packs as RemotePackMeta[];

export const WIKTIONARY_ATTRIBUTION = wiktionaryIndex.attribution;

export function isBuiltinDictionaryPack(packId: string): boolean {
  return Boolean(BUILTIN_DICTIONARY_PACKS[packId]);
}

export function countPackEntries(pack: Pick<DictionaryPackMeta, 'entries'>): number {
  return Object.keys(pack.entries).length;
}

/** Paquetes incluidos en la app: siempre disponibles, sin descarga ni red. */
export const BUILTIN_DICTIONARY_PACKS: Record<string, DownloadedPackRecord> = Object.fromEntries(
  PACKS.map((pack) => [
    pack.id,
    {
      id: pack.id,
      lang: pack.lang,
      title: pack.title,
      installedAt: 'incluido',
      entries: pack.entries,
    },
  ])
);

const INSTALLED_PACKS_STORAGE_KEY = 'papelvivo_dict_packs_v1';

/** Sólo guarda los diccionarios que agregó el usuario; los incluidos son fijos. */
export function loadInstalledDictionaryPacks(): Record<string, DownloadedPackRecord> {
  try {
    const raw = localStorage.getItem(INSTALLED_PACKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const packs: Record<string, DownloadedPackRecord> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const record = value as Partial<DownloadedPackRecord>;
      if (typeof record.lang !== 'string') continue;
      if (!record.entries || typeof record.entries !== 'object') continue;
      if (BUILTIN_DICTIONARY_PACKS[id]) continue;
      packs[id] = {
        id,
        lang: record.lang,
        title: typeof record.title === 'string' ? record.title : id,
        installedAt: typeof record.installedAt === 'string' ? record.installedAt : '',
        entries: record.entries,
      };
    }
    return packs;
  } catch {
    return {};
  }
}

export function saveInstalledDictionaryPacks(
  packs: Record<string, DownloadedPackRecord>
): void {
  try {
    const customOnly = Object.fromEntries(
      Object.entries(packs).filter(([id]) => !BUILTIN_DICTIONARY_PACKS[id])
    );
    localStorage.setItem(INSTALLED_PACKS_STORAGE_KEY, JSON.stringify(customOnly));
  } catch {
    // Ignore storage quota issues
  }
}
