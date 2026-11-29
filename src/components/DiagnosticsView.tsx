import {useCallback, useEffect, useMemo, useState} from 'react';
import {RefreshCw, X} from 'lucide-react';
import {useModalA11y} from '../utils/useModalA11y';
import {THEME_TOKENS} from '../utils/themeTokens';
import type {UIStrings} from '../i18n/translations';
import type {AppLanguage, BookItem, ReadingTheme} from '../types/reader';
import {loadFolderIndex, type FolderIndexEntry} from '../utils/libraryIndex';
import {
  listNativePageDirs,
  loadNativeLibraryFolder,
  nativePagesDirOf,
  type NativeFolderRef,
} from '../utils/libraryFolderNative';
import {loadImportReport, type ImportReport} from '../utils/importReport';

/**
 * Diagnóstico de la carpeta y del índice, escondido detrás de siete toques en la
 * versión (ver `AboutModal`).
 *
 * Existe porque en el teléfono no hay consola: cuando una relectura no trae un
 * libro, o un CBZ queda sin páginas, la pregunta es siempre la misma —qué sabe
 * el índice de esa ruta, qué id por contenido tiene y qué directorios hay en
 * disco—. Todo sale de lo que ya está guardado en el dispositivo; no hay red ni
 * permisos nuevos.
 */

interface DiagnosticsViewProps {
  isOpen: boolean;
  onClose: () => void;
  theme: ReadingTheme;
  ui: UIStrings;
  lang: AppLanguage;
  books: BookItem[];
}

/** Un índice de 2000 entradas no se dibuja entero: alcanza con las primeras. */
const MAX_INDEX_ROWS = 200;

function dirName(path: string): string {
  const clean = path.replace(/\/+$/, '');
  const at = clean.lastIndexOf('/');
  return at >= 0 ? clean.slice(at + 1) : clean;
}

export const DiagnosticsView: React.FC<DiagnosticsViewProps> = ({
  isOpen,
  onClose,
  theme,
  ui,
  lang,
  books,
}) => {
  const dialogRef = useModalA11y(isOpen, onClose);
  const t = THEME_TOKENS[theme];
  const [folder, setFolder] = useState<NativeFolderRef | null>(null);
  const [entries, setEntries] = useState<Array<FolderIndexEntry>>([]);
  const [pageDirs, setPageDirs] = useState<string[] | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setBusy(true);
    setFolder(loadNativeLibraryFolder());
    setEntries(Object.values(loadFolderIndex()));
    setReport(loadImportReport());
    // El listado de disco es lo único que puede tardar: viene del plugin.
    setPageDirs(await listNativePageDirs());
    setBusy(false);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void refresh();
  }, [isOpen, refresh]);

  /** Qué libro reclama cada directorio de páginas, por nombre. */
  const bookByDir = useMemo(() => {
    const map = new Map<string, string>();
    for (const book of books) {
      const dir = nativePagesDirOf(book);
      if (dir) map.set(dirName(dir).toLowerCase(), book.title);
    }
    return map;
  }, [books]);

  const sortedEntries = useMemo(
    () =>
      [...entries].sort((a, b) =>
        `${a.folder}/${a.path}`.localeCompare(`${b.folder}/${b.path}`)
      ),
    [entries]
  );

  if (!isOpen) return null;

  const shown = sortedEntries.slice(0, MAX_INDEX_ROWS);
  const hidden = sortedEntries.length - shown.length;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="diagnostics-title"
      className={`fixed inset-0 z-50 flex flex-col ${t.bgClass} ${t.inkClass} focus:outline-none`}
    >
      <div className={`flex items-center justify-between gap-3 px-4 py-3 border-b ${t.borderClass}`}>
        <h2 id="diagnostics-title" className="text-base font-semibold tracking-tight">
          {ui.diagnosticsTitle}
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void refresh()}
            aria-label={ui.diagnosticsRefresh}
            aria-busy={busy}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer"
          >
            <RefreshCw className={`w-5 h-5 ${busy ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={ui.diagnosticsClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
        <section className="space-y-2">
          <h3 className={`text-xs font-semibold uppercase tracking-wide ${t.mutedClass}`}>
            {ui.diagnosticsFolderTitle}
          </h3>
          {folder ? (
            <div className={`rounded-xl border ${t.borderClass} ${t.surfaceClass} px-3 py-2 space-y-1`}>
              <p className="text-sm font-semibold break-all">{folder.name}</p>
              <p className="font-mono text-[11px] break-all">{folder.uri}</p>
            </div>
          ) : (
            <p className={`text-sm ${t.mutedClass}`}>{ui.diagnosticsFolderNone}</p>
          )}
        </section>

        <section className="space-y-2">
          <h3 className={`text-xs font-semibold uppercase tracking-wide ${t.mutedClass}`}>
            {ui.diagnosticsIndexTitle} · {sortedEntries.length}
          </h3>
          {shown.length === 0 ? (
            <p className={`text-sm ${t.mutedClass}`}>{ui.diagnosticsIndexEmpty}</p>
          ) : (
            <ul className="space-y-2">
              {shown.map((entry) => (
                <li
                  key={`${entry.folder}/${entry.path}`}
                  className={`rounded-xl border ${t.borderClass} ${t.surfaceClass} px-3 py-2 space-y-1`}
                >
                  <p className="text-xs font-semibold break-all">
                    {entry.folder}/{entry.path}
                  </p>
                  <p className="font-mono text-[11px] break-all">
                    contentId: {entry.contentId ?? '—'}
                  </p>
                  <p className="font-mono text-[11px] break-all">id: {entry.bookId}</p>
                  <p className={`text-[11px] break-all ${t.mutedClass}`}>
                    {entry.size} B ·{' '}
                    {entry.modified > 0 ? new Date(entry.modified).toLocaleString(lang) : '—'}
                    {entry.duplicateOf ? ` · duplicateOf: ${entry.duplicateOf}` : ''}
                  </p>
                  {entry.failure ? (
                    <p className="font-mono text-[11px] break-all">
                      {entry.failure.reason} · {ui.diagnosticsAttempts}: {entry.failure.attempts}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {hidden > 0 ? (
            <p className={`text-[11px] ${t.mutedClass}`}>+{hidden}</p>
          ) : null}
        </section>

        <section className="space-y-2">
          <h3 className={`text-xs font-semibold uppercase tracking-wide ${t.mutedClass}`}>
            {ui.diagnosticsPagesTitle} · {pageDirs?.length ?? 0}
          </h3>
          {pageDirs === null ? (
            <p className={`text-sm ${t.mutedClass}`}>{ui.diagnosticsPagesNativeOnly}</p>
          ) : pageDirs.length === 0 ? (
            <p className={`text-sm ${t.mutedClass}`}>{ui.diagnosticsPagesEmpty}</p>
          ) : (
            <ul className="space-y-1">
              {pageDirs.map((dir) => {
                const owner = bookByDir.get(dirName(dir).toLowerCase());
                return (
                  <li
                    key={dir}
                    className={`rounded-xl border ${t.borderClass} ${t.surfaceClass} px-3 py-2`}
                  >
                    <p className="font-mono text-[11px] break-all">{dir}</p>
                    <p className={`text-[11px] break-all ${t.mutedClass}`}>
                      {owner ?? ui.diagnosticsPagesOrphan}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="space-y-2">
          <h3 className={`text-xs font-semibold uppercase tracking-wide ${t.mutedClass}`}>
            {ui.diagnosticsLastImportTitle}
          </h3>
          {report === null ? (
            <p className={`text-sm ${t.mutedClass}`}>{ui.diagnosticsNoImport}</p>
          ) : (
            <div className={`rounded-xl border ${t.borderClass} ${t.surfaceClass} px-3 py-2 space-y-1`}>
              <p className="text-xs break-all">{new Date(report.at).toLocaleString(lang)}</p>
              <p className="font-mono text-[11px] break-all">
                {report.kind} · {report.source}
              </p>
              <p className="text-[11px] break-all">
                {ui.diagnosticsImported}: {report.imported} · {ui.diagnosticsUnchanged}:{' '}
                {report.unchanged} · {ui.diagnosticsFailures}: {report.failures.length}
              </p>
              {report.failures.length > 0 ? (
                <ul className="space-y-0.5">
                  {report.failures.map((failure) => (
                    <li key={failure.path} className="font-mono text-[11px] break-all">
                      {failure.name} — {failure.reason}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
