import React, { useMemo, useState } from 'react';
import {
  Bookmark as BookmarkIcon,
  Check,
  Download,
  Highlighter,
  List,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BookHighlight,
  BookItem,
  Bookmark,
  HighlightColor,
  PaginatedPage,
  ReadingTheme,
} from '../types/reader';
import { THEME_TOKENS } from '../utils/themeTokens';
import { fill, type UIStrings } from '../i18n/translations';

interface TableOfContentsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  book: BookItem;
  pages: PaginatedPage[];
  currentPageIndex: number;
  bookmarks: Bookmark[];
  highlights: BookHighlight[];
  onJumpToPage: (pageIndex: number, searchQuery?: string) => void;
  onRemoveBookmark: (bookmarkId: string) => void;
  onUpdateHighlight: (highlightId: string, patch: { note?: string; color?: HighlightColor }) => void;
  onRemoveHighlight: (highlightId: string) => void;
  theme: ReadingTheme;
  ui: UIStrings;
}

const HIGHLIGHT_DOT_CLASSES: Record<HighlightColor, string> = {
  amber: 'bg-amber-500',
  sage: 'bg-emerald-500',
  sky: 'bg-sky-500',
  rose: 'bg-rose-500',
};

export const TableOfContentsDrawer: React.FC<TableOfContentsDrawerProps> = ({
  isOpen,
  onClose,
  book,
  pages,
  currentPageIndex,
  bookmarks,
  highlights,
  onJumpToPage,
  onRemoveBookmark,
  onUpdateHighlight,
  onRemoveHighlight,
  theme,
  ui,
}) => {
  const [activeTab, setActiveTab] = useState<'chapters' | 'bookmarks' | 'notes' | 'search'>('chapters');
  const [query, setQuery] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');

  const chapterStartPages = useMemo(() => {
    if (book.comicPages) {
      return book.comicPages.map((cp, idx) => ({
        title: cp.title,
        pageIndex: idx,
      }));
    }
    const seen = new Set<number>();
    const list: { title: string; pageIndex: number }[] = [];
    pages.forEach((p, idx) => {
      if (!seen.has(p.chapterIndex)) {
        seen.add(p.chapterIndex);
        list.push({ title: p.chapterTitle, pageIndex: idx });
      }
    });
    return list;
  }, [book, pages]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || q.length < 2) return [];
    const results: { pageIndex: number; snippet: string; chapterTitle: string }[] = [];

    if (book.comicPages) {
      book.comicPages.forEach((cp, idx) => {
        const text = `${cp.title} ${cp.caption ?? ''}`.toLowerCase();
        if (text.includes(q)) {
          results.push({
            pageIndex: idx,
            chapterTitle: cp.title,
            snippet: cp.caption ?? cp.title,
          });
        }
      });
      return results;
    }

    pages.forEach((p, idx) => {
      for (const b of p.blocks) {
        if (!b.text) continue;
        const pos = b.text.toLowerCase().indexOf(q);
        if (pos !== -1) {
          const start = Math.max(0, pos - 36);
          const end = Math.min(b.text.length, pos + q.length + 64);
          results.push({
            pageIndex: idx,
            chapterTitle: p.chapterTitle,
            snippet: `${start > 0 ? '…' : ''}${b.text.slice(start, end)}${end < b.text.length ? '…' : ''}`,
          });
          break;
        }
      }
    });
    return results.slice(0, 40);
  }, [query, book, pages]);

  const handleExportNotes = () => {
    if (highlights.length === 0) return;
    const lines: string[] = [
      `# ${book.title}`,
      fill(ui.tocExportAuthor, { author: book.author }),
      '',
      fill(ui.tocExportHighlights, { count: highlights.length }),
      '',
    ];
    highlights.forEach((hl) => {
      lines.push(
        `- **${hl.chapterTitle} ${fill(ui.tocExportPage, { page: hl.pageIndex + 1 })} · ${hl.createdAt}**`
      );
      lines.push(`  > "${hl.selectedText}"`);
      if (hl.note) {
        lines.push(`  ${fill(ui.tocExportNote, { note: hl.note })}`);
      }
      lines.push('');
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = book.title
      .toLowerCase()
      .replace(/[^a-z0-9áéíóúñü]+/gi, '-')
      .replace(/^-|-$/g, '') || 'papelvivo';
    a.href = url;
    a.download = `${safeName}-${ui.tocExportFileSuffix}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  const t = THEME_TOKENS[theme];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={ui.tocAriaLabel}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-sm h-full pt-safe pb-safe safe-l ${t.bgClass} ${t.inkClass} border-r ${t.borderClass} flex flex-col shadow-2xl`}
      >
        <div className={`px-5 py-4 border-b ${t.borderClass} flex items-center justify-between gap-3`}>
          <div className="min-w-0">
            <h2 className="text-base font-semibold truncate">{book.title}</h2>
            <p className={`text-xs truncate ${t.mutedClass}`}>{book.author}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={ui.tocClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-current/5 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className={`px-3 py-2 border-b ${t.borderClass} grid grid-cols-4 gap-1`}>
          <button
            type="button"
            onClick={() => setActiveTab('chapters')}
            className={`min-h-[40px] px-1.5 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
              activeTab === 'chapters' ? t.accentBgClass : 'opacity-70 hover:opacity-100'
            }`}
          >
            <List className="w-3.5 h-3.5 shrink-0" />
            <span>{ui.tocTabChapters}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bookmarks')}
            className={`min-h-[40px] px-1.5 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
              activeTab === 'bookmarks' ? t.accentBgClass : 'opacity-70 hover:opacity-100'
            }`}
          >
            <BookmarkIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{ui.tocTabBookmarks}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('notes')}
            className={`min-h-[40px] px-1.5 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
              activeTab === 'notes' ? t.accentBgClass : 'opacity-70 hover:opacity-100'
            }`}
          >
            <Highlighter className="w-3.5 h-3.5 shrink-0" />
            <span>
              {ui.tocTabNotes}
              {highlights.length > 0 ? ` (${highlights.length})` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('search')}
            className={`min-h-[40px] px-1.5 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
              activeTab === 'search' ? t.accentBgClass : 'opacity-70 hover:opacity-100'
            }`}
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span>{ui.tocTabSearch}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {activeTab === 'chapters' && (
            <ul className="divide-y divide-current/10">
              {chapterStartPages.map((ch, i) => {
                const isCurrent =
                  ch.pageIndex <= currentPageIndex &&
                  (i === chapterStartPages.length - 1 ||
                    chapterStartPages[i + 1].pageIndex > currentPageIndex);
                return (
                  <li key={`${ch.title}-${i}`}>
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToPage(ch.pageIndex);
                        onClose();
                      }}
                      className={`w-full min-h-[52px] py-3 px-2 flex items-center justify-between gap-3 text-left hover:bg-current/5 rounded-lg transition-colors cursor-pointer ${
                        isCurrent ? 'font-semibold' : ''
                      }`}
                    >
                      <span className="text-sm leading-snug">{ch.title}</span>
                      <span className={`text-xs tabular-nums shrink-0 ${t.mutedClass}`}>
                        {ui.tocPageShort} {ch.pageIndex + 1}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {activeTab === 'bookmarks' && (
            <>
              {bookmarks.length === 0 ? (
                <div className={`py-12 text-center text-sm ${t.mutedClass}`}>
                  {ui.tocNoBookmarks}
                </div>
              ) : (
                <ul className="divide-y divide-current/10">
                  {bookmarks.map((bm) => (
                    <li key={bm.id} className="flex items-center justify-between gap-2 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToPage(bm.pageIndex);
                          onClose();
                        }}
                        className="flex-1 min-h-[48px] text-left px-2 py-1.5 rounded-lg hover:bg-current/5 cursor-pointer"
                      >
                        <span className="block text-sm font-medium">{bm.label}</span>
                        <span className={`block text-xs tabular-nums ${t.mutedClass}`}>
                          {fill(ui.tocBookmarkMeta, { page: bm.pageIndex + 1, date: bm.createdAt })}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveBookmark(bm.id)}
                        aria-label={ui.tocRemoveBookmark}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg opacity-60 hover:opacity-100 hover:bg-current/5 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {activeTab === 'notes' && (
            <div className="space-y-4">
              {highlights.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs ${t.mutedClass}`}>
                    {highlights.length}{' '}
                    {highlights.length === 1 ? ui.tocAnnotationOne : ui.tocAnnotationMany}
                  </span>
                  <button
                    type="button"
                    onClick={handleExportNotes}
                    className={`min-h-[36px] px-3 rounded-lg border ${t.borderClass} text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{ui.tocExport}</span>
                  </button>
                </div>
              )}

              {highlights.length === 0 ? (
                <div className={`py-10 text-center text-sm space-y-2 ${t.mutedClass}`}>
                  <p>{ui.tocNoHighlights}</p>
                  <p className="text-xs">
                    {ui.tocNoHighlightsHint}
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {highlights.map((hl) => {
                    const isEditing = editingNoteId === hl.id;
                    return (
                      <li
                        key={hl.id}
                        className={`p-3.5 rounded-xl border ${t.borderClass} ${t.surfaceClass} space-y-2`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToPage(hl.pageIndex);
                              onClose();
                            }}
                            className="flex items-center gap-2 min-w-0 text-left cursor-pointer hover:underline"
                          >
                            <span
                              aria-hidden="true"
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${HIGHLIGHT_DOT_CLASSES[hl.color]}`}
                            />
                            <span className={`text-xs truncate tabular-nums ${t.mutedClass}`}>
                              {hl.chapterTitle} · {ui.tocPageShort} {hl.pageIndex + 1}
                            </span>
                          </button>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingNoteId(null);
                                } else {
                                  setEditingNoteId(hl.id);
                                  setEditingNoteText(hl.note ?? '');
                                }
                              }}
                              aria-label={ui.tocEditNote}
                              className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-current/5 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveHighlight(hl.id)}
                              aria-label={ui.tocRemoveHighlight}
                              className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-current/5 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            onJumpToPage(hl.pageIndex);
                            onClose();
                          }}
                          className="block w-full text-left text-sm italic leading-relaxed cursor-pointer"
                        >
                          «{hl.selectedText}»
                        </button>

                        {isEditing ? (
                          <div className="space-y-2 pt-1">
                            <textarea
                              rows={2}
                              value={editingNoteText}
                              onChange={(e) => setEditingNoteText(e.target.value)}
                              placeholder={ui.tocNotePlaceholder}
                              className={`w-full p-2 rounded-lg border ${t.borderClass} ${t.bgClass} text-xs focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
                            />
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className={`min-h-[32px] px-2.5 rounded-lg border ${t.borderClass} text-xs cursor-pointer`}
                              >
                                {ui.cancel}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateHighlight(hl.id, { note: editingNoteText });
                                  setEditingNoteId(null);
                                }}
                                className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${t.accentBgClass}`}
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{ui.save}</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          hl.note && (
                            <p className={`text-xs leading-relaxed pt-1 border-t ${t.borderClass}`}>
                              {hl.note}
                            </p>
                          )
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {activeTab === 'search' && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-55" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={ui.tocSearchPlaceholder}
                  className={`w-full min-h-[44px] pl-9 pr-3 rounded-xl border ${t.borderClass} ${t.surfaceClass} text-sm focus:outline-none focus:ring-2 focus:ring-[#B45309]`}
                />
              </div>

              {query.trim().length >= 2 && searchResults.length === 0 && (
                <p className={`text-sm text-center py-6 ${t.mutedClass}`}>
                  {fill(ui.tocNoMatches, { query })}
                </p>
              )}

              <ul className="divide-y divide-current/10">
                {searchResults.map((res, idx) => (
                  <li key={`${res.pageIndex}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToPage(res.pageIndex, query.trim());
                        onClose();
                      }}
                      className="w-full py-3 px-2 text-left rounded-lg hover:bg-current/5 cursor-pointer space-y-1"
                    >
                      <div className={`flex items-center justify-between text-xs ${t.mutedClass}`}>
                        <span className="truncate">{res.chapterTitle}</span>
                        <span className="tabular-nums shrink-0">{ui.tocPageShort} {res.pageIndex + 1}</span>
                      </div>
                      <p className="text-sm leading-relaxed">{res.snippet}</p>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
