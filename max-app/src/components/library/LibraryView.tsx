import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  FolderTree,
  Link2,
  Paperclip,
  Pin,
  PinOff,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../../state/AppContext';
import { bytesToBase64, base64ToBytes } from '../../crypto/vaultCrypto';
import {
  addMonthsPlain,
  currentPlainMonth,
  getMonthGridDates,
  todayPlainDate,
} from '../../services/dates';
import { exportWritingBundleMarkdown } from '../../services/exporters';
import type {
  AnyMaxRecord,
  AttachmentRecord,
  JournalRecord,
  NoteRecord,
} from '../../types/domain';
import { RichEditor, type RichEditorChange } from './RichEditor';
import './LibraryView.css';

type LibraryTab = 'notes' | 'journal' | 'attachments';

const JOURNAL_PROMPTS = [
  'What deserves your calm attention today?',
  'What is one small thing that went well today?',
  'What felt heavy, and what can wait until tomorrow?',
  'What are you grateful for right now?',
  'What did you learn or notice today?',
  'If today had a quiet headline, what would it be?',
];

const MOOD_OPTIONS: Array<{ id: NonNullable<JournalRecord['mood']>; label: string }> = [
  { id: 'calm', label: 'Calm' },
  { id: 'focused', label: 'Focused' },
  { id: 'grateful', label: 'Grateful' },
  { id: 'tired', label: 'Tired' },
  { id: 'heavy', label: 'Heavy' },
];

function describeRecordLabel(rec: AnyMaxRecord): string {
  switch (rec.kind) {
    case 'task':
      return rec.title || 'Untitled task';
    case 'event':
      return rec.title || 'Untitled event';
    case 'account':
      return `${rec.name} (${rec.currency})`;
    case 'transaction':
      return `${rec.merchantOrNote || rec.category} (${rec.date})`;
    case 'budget':
      return `${rec.category} budget (${rec.month})`;
    case 'note':
      return rec.title || 'Untitled note';
    case 'journal':
      return `Journal · ${rec.date}`;
    case 'project':
      return rec.title || 'Untitled project';
    case 'habit':
      return rec.title || 'Untitled habit';
    case 'goal':
      return rec.title || 'Untitled goal';
    case 'attachment':
      return rec.fileName;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMonthTitle(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const LibraryView: React.FC = () => {
  const {
    records,
    notes,
    journals,
    attachments,
    focusedRecordId,
    clearFocusedRecord,
    createRecord,
    updateRecord,
    deleteRecord,
    linkRecords,
    unlinkRecords,
    navigateToRecord,
    pushToast,
  } = useApp();

  const today = todayPlainDate();
  const [tab, setTab] = useState<LibraryTab>('notes');

  // Notes state
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [noteFilter, setNoteFilter] = useState('');
  const [tagDraft, setTagDraft] = useState('');

  // Cross-record [[link]] modal state
  const [linkPickerForId, setLinkPickerForId] = useState<string | null>(null);
  const [linkQuery, setLinkQuery] = useState('');

  // Journal state
  const [journalMonth, setJournalMonth] = useState<string>(currentPlainMonth());
  const [selectedJournalDate, setSelectedJournalDate] = useState<string>(today);
  const [journalPromptDraft, setJournalPromptDraft] = useState<string>(JOURNAL_PROMPTS[0]);

  // Attachments state
  const [previewAttachment, setPreviewAttachment] = useState<AttachmentRecord | null>(null);

  // Select first note by default if none selected
  useEffect(() => {
    if (!selectedNoteId && notes.length > 0) {
      const pinnedFirst = [...notes].sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt),
      );
      setSelectedNoteId(pinnedFirst[0].id);
    } else if (selectedNoteId && !notes.some((n) => n.id === selectedNoteId)) {
      setSelectedNoteId(notes[0]?.id ?? null);
    }
  }, [notes, selectedNoteId]);

  // Handle deep-link focus from Search / Today / Backlinks
  useEffect(() => {
    if (!focusedRecordId) return;
    const n = notes.find((x) => x.id === focusedRecordId);
    if (n) {
      setTab('notes');
      setSelectedNoteId(n.id);
      clearFocusedRecord();
      return;
    }
    const j = journals.find((x) => x.id === focusedRecordId);
    if (j) {
      setTab('journal');
      setSelectedJournalDate(j.date);
      setJournalMonth(j.date.slice(0, 7));
      clearFocusedRecord();
      return;
    }
    const att = attachments.find((x) => x.id === focusedRecordId);
    if (att) {
      setTab('attachments');
      setPreviewAttachment(att);
      clearFocusedRecord();
    }
  }, [focusedRecordId, notes, journals, attachments, clearFocusedRecord]);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) ?? null,
    [notes, selectedNoteId],
  );

  // Build parent -> children map for nested page tree
  const childrenByParent = useMemo(() => {
    const noteIdSet = new Set(notes.map((n) => n.id));
    const map = new Map<string | null, NoteRecord[]>();
    for (const note of notes) {
      const pKey = note.parentId && noteIdSet.has(note.parentId) && note.parentId !== note.id
        ? note.parentId
        : null;
      const list = map.get(pKey) ?? [];
      list.push(note);
      map.set(pKey, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title));
    }
    return map;
  }, [notes]);

  const filteredNotesFlat = useMemo(() => {
    const q = noteFilter.trim().toLowerCase();
    if (!q) return null;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.contentText.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [notes, noteFilter]);

  const recordMap = useMemo(
    () => new Map(records.map((r) => [r.id, r])),
    [records],
  );

  const selectedNoteBacklinks = useMemo(() => {
    if (!selectedNote) return [];
    const linkedSet = new Set(selectedNote.links);
    return records.filter((r) => {
      if (r.id === selectedNote.id) return false;
      if (r.links.includes(selectedNote.id)) return true;
      if (linkedSet.has(r.id)) return false;
      if (r.kind === 'note' || r.kind === 'journal') {
        return selectedNote.title.length > 1 && r.contentText.includes(`[[${selectedNote.title}]]`);
      }
      return false;
    });
  }, [selectedNote, records]);

  const selectedNoteAttachments = useMemo(() => {
    if (!selectedNote) return [];
    return attachments.filter((a) => a.parentRecordId === selectedNote.id);
  }, [attachments, selectedNote]);

  // Journal helpers
  const journalByDate = useMemo(() => {
    const map = new Map<string, JournalRecord>();
    for (const j of journals) {
      map.set(j.date, j);
    }
    return map;
  }, [journals]);

  const selectedJournal = journalByDate.get(selectedJournalDate) ?? null;
  const monthGridDays = useMemo(() => getMonthGridDates(journalMonth), [journalMonth]);

  const handleCreateNote = async (parentId: string | null = null) => {
    const created = await createRecord('note', {
      title: parentId ? 'Untitled subpage' : 'Untitled note',
      parentId,
      contentHtml: '',
      contentText: '',
      yjsUpdateB64: null,
      pinned: false,
    });
    setTab('notes');
    setSelectedNoteId(created.id);
  };

  const handleNoteEditorChange = (noteId: string, change: RichEditorChange) => {
    void updateRecord<NoteRecord>(noteId, {
      contentHtml: change.contentHtml,
      contentText: change.contentText,
      yjsUpdateB64: change.yjsUpdateB64,
    });
  };

  const handleAddTagToNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNote) return;
    const clean = tagDraft.trim().replace(/^#/, '').toLowerCase();
    if (!clean) return;
    if (!selectedNote.tags.includes(clean)) {
      await updateRecord<NoteRecord>(selectedNote.id, {
        tags: [...selectedNote.tags, clean],
      });
    }
    setTagDraft('');
  };

  const handleRemoveTagFromNote = async (tag: string) => {
    if (!selectedNote) return;
    await updateRecord<NoteRecord>(selectedNote.id, {
      tags: selectedNote.tags.filter((t) => t !== tag),
    });
  };

  const handleCreateOrUpdateJournal = async (change: RichEditorChange) => {
    const existing = journalByDate.get(selectedJournalDate);
    if (existing) {
      await updateRecord<JournalRecord>(existing.id, {
        contentHtml: change.contentHtml,
        contentText: change.contentText,
        yjsUpdateB64: change.yjsUpdateB64,
      });
      return;
    }
    await createRecord('journal', {
      date: selectedJournalDate,
      prompt: journalPromptDraft,
      mood: null,
      contentHtml: change.contentHtml,
      contentText: change.contentText,
      yjsUpdateB64: change.yjsUpdateB64,
    });
  };

  const handleJournalMood = async (mood: NonNullable<JournalRecord['mood']>) => {
    const existing = journalByDate.get(selectedJournalDate);
    if (existing) {
      const nextMood = existing.mood === mood ? null : mood;
      await updateRecord<JournalRecord>(existing.id, { mood: nextMood });
    } else {
      await createRecord('journal', {
        date: selectedJournalDate,
        prompt: journalPromptDraft,
        mood,
        contentHtml: '',
        contentText: '',
        yjsUpdateB64: null,
      });
    }
  };

  const handleAttachmentUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    parentRecordId: string | null,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      pushToast('Keep attachments under 10 MB so encrypted local storage stays fast.', 'warning');
      return;
    }
    const buf = await file.arrayBuffer();
    const b64 = bytesToBase64(new Uint8Array(buf));
    await createRecord('attachment', {
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      dataB64: b64,
      parentRecordId,
    });
    pushToast(`Encrypted & saved "${file.name}".`, 'success');
  };

  const handleDownloadAttachment = (att: AttachmentRecord) => {
    const bytes = base64ToBytes(att.dataB64);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: att.mimeType || 'application/octet-stream' });
    triggerBlobDownload(att.fileName, blob);
  };

  const handleExportMarkdown = () => {
    const md = exportWritingBundleMarkdown(notes, journals);
    triggerBlobDownload(
      `max-writing-${today}.md`,
      new Blob([md], { type: 'text/markdown;charset=utf-8' }),
    );
    pushToast('Exported unencrypted Markdown bundle.', 'default');
  };

  const linkCandidates = useMemo(() => {
    if (!linkPickerForId) return [];
    const q = linkQuery.trim().toLowerCase();
    return records
      .filter((r) => {
        if (r.id === linkPickerForId) return false;
        if (!q) return true;
        return (
          describeRecordLabel(r).toLowerCase().includes(q) ||
          r.kind.toLowerCase().includes(q) ||
          r.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .slice(0, 40);
  }, [linkPickerForId, linkQuery, records]);

  const renderNoteTree = (parentId: string | null, depth = 0, visited = new Set<string>()): React.ReactNode => {
    const children = childrenByParent.get(parentId) ?? [];
    return children.map((note) => {
      if (visited.has(note.id)) return null;
      const nextVisited = new Set(visited);
      nextVisited.add(note.id);
      const isSelected = selectedNote?.id === note.id;

      return (
        <div key={note.id}>
          <button
            type="button"
            className={`nav-item ${isSelected ? 'active' : ''}`}
            style={{
              width: '100%',
              textAlign: 'left',
              paddingLeft: 10 + depth * 16,
              justifyContent: 'space-between',
            }}
            onClick={() => setSelectedNoteId(note.id)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <FileText size={15} style={{ flexShrink: 0, color: isSelected ? 'var(--terracotta)' : 'var(--text-muted)' }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {note.title || 'Untitled'}
              </span>
            </span>
            {note.pinned && <Pin size={12} style={{ color: 'var(--sage)', flexShrink: 0 }} />}
          </button>
          {renderNoteTree(note.id, depth + 1, nextVisited)}
        </div>
      );
    });
  };

  return (
    <div className="ref-page-container">
      {/* Direction B Page Header */}
      <header className="arch-page-header">
        <div className="arch-page-header-left">
          <span className="arch-eyebrow">MAX · LIBRARY</span>
          <h1 className="arch-page-title">
            {tab === 'notes' ? 'Notes' : tab === 'journal' ? 'Journal' : 'Files'}
          </h1>
        </div>
      </header>
      {/* Top Tabs & Markdown Export */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div className="pill-tabs" role="tablist" aria-label="Library sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'notes'}
            className={`pill-tab ${tab === 'notes' ? 'active' : ''}`}
            onClick={() => setTab('notes')}
          >
            Notes ({notes.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'journal'}
            className={`pill-tab ${tab === 'journal' ? 'active' : ''}`}
            onClick={() => setTab('journal')}
          >
            Journal ({journals.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'attachments'}
            className={`pill-tab ${tab === 'attachments' ? 'active' : ''}`}
            onClick={() => setTab('attachments')}
          >
            Attachments ({attachments.length})
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleExportMarkdown}
            disabled={notes.length === 0 && journals.length === 0}
          >
            <Download size={15} />
            <span>Export Markdown</span>
          </button>
          {tab === 'notes' && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void handleCreateNote(null)}
            >
              <Plus size={15} />
              <span>New page</span>
            </button>
          )}
        </div>
      </div>

      {/* NOTES & NESTED PAGES */}
      {tab === 'notes' && (
        <div className="library-split">
          {/* Sidebar tree */}
          <aside className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignSelf: 'start' }}>
            <input
              type="search"
              className="input"
              placeholder="Filter pages…"
              value={noteFilter}
              onChange={(e) => setNoteFilter(e.target.value)}
            />

            {notes.length === 0 ? (
              <div className="empty-state" style={{ padding: '18px 10px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                <span>No notes yet.</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ minHeight: 40 }}
                  onClick={() => void handleCreateNote(null)}
                >
                  <Plus size={14} />
                  <span>New page</span>
                </button>
              </div>
            ) : filteredNotesFlat ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {filteredNotesFlat.length === 0 ? (
                  <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', padding: 6 }}>No matches.</p>
                ) : (
                  filteredNotesFlat.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      className={`nav-item ${selectedNote?.id === n.id ? 'active' : ''}`}
                      onClick={() => setSelectedNoteId(n.id)}
                    >
                      <FileText size={15} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {n.title || 'Untitled'}
                      </span>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {renderNoteTree(null)}
              </div>
            )}
          </aside>

          {/* Note editor + metadata + [[links]] + backlinks */}
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {!selectedNote ? (
              <div className="empty-state">
                <BookOpen size={24} style={{ marginBottom: 8, opacity: 0.6 }} />
                <div>Select a note or create a new page to start writing.</div>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    aria-label="Note title"
                    className="input serif-heading"
                    style={{ fontSize: '1.35rem', fontWeight: 500, flex: '1 1 220px' }}
                    value={selectedNote.title}
                    onChange={(e) =>
                      void updateRecord<NoteRecord>(selectedNote.id, { title: e.target.value })
                    }
                    placeholder="Page title…"
                  />
                  <button
                    type="button"
                    className={`btn btn-secondary btn-sm ${selectedNote.pinned ? 'badge-sage' : ''}`}
                    onClick={() =>
                      void updateRecord<NoteRecord>(selectedNote.id, { pinned: !selectedNote.pinned })
                    }
                    title={selectedNote.pinned ? 'Unpin note' : 'Pin note'}
                  >
                    {selectedNote.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                    <span>{selectedNote.pinned ? 'Pinned' : 'Pin'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleCreateNote(selectedNote.id)}
                    title="Create nested subpage"
                  >
                    <FolderTree size={14} />
                    <span>Subpage</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => void deleteRecord(selectedNote.id)}
                    aria-label="Delete note"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                {/* Parent selector + Tags */}
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                    <span>Parent:</span>
                    <select
                      aria-label="Parent page"
                      className="select"
                      style={{ width: 'auto', padding: '4px 10px', fontSize: '0.8125rem' }}
                      value={selectedNote.parentId ?? ''}
                      onChange={(e) =>
                        void updateRecord<NoteRecord>(selectedNote.id, {
                          parentId: e.target.value || null,
                        })
                      }
                    >
                      <option value="">Top-level page</option>
                      {notes
                        .filter((n) => n.id !== selectedNote.id)
                        .map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.title || 'Untitled'}
                          </option>
                        ))}
                    </select>
                  </label>

                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    {selectedNote.tags.map((tag) => (
                      <span key={tag} className="badge badge-sage">
                        #{tag}
                        <button
                          type="button"
                          aria-label={`Remove tag ${tag}`}
                          onClick={() => void handleRemoveTagFromNote(tag)}
                          style={{ marginLeft: 3 }}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                    <form onSubmit={handleAddTagToNote} style={{ display: 'inline-flex', gap: 4 }}>
                      <input
                        type="text"
                        className="input"
                        style={{ width: 112, padding: '4px 8px', fontSize: '0.8125rem' }}
                        placeholder="+ tag"
                        value={tagDraft}
                        onChange={(e) => setTagDraft(e.target.value)}
                      />
                      <button type="submit" className="btn btn-secondary btn-sm" style={{ minHeight: 28, padding: '2px 8px' }}>
                        <Tag size={12} />
                      </button>
                    </form>
                  </div>
                </div>

                {/* Tiptap + Yjs Rich Editor */}
                <RichEditor
                  recordId={selectedNote.id}
                  initialHtml={selectedNote.contentHtml}
                  yjsUpdateB64={selectedNote.yjsUpdateB64}
                  placeholder="Write notes, checklists, or ideas… CRDT edits merge cleanly across devices."
                  onChange={(change) => handleNoteEditorChange(selectedNote.id, change)}
                  onInsertLink={() => {
                    setLinkPickerForId(selectedNote.id);
                    setLinkQuery('');
                  }}
                />

                {/* Cross-Record Links & Backlinks Panel */}
                <div className="grid-2">
                  <div className="card-subtle">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                      <strong style={{ fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Link2 size={14} />
                        Linked records ({selectedNote.links.length})
                      </strong>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.78rem' }}
                        onClick={() => {
                          setLinkPickerForId(selectedNote.id);
                          setLinkQuery('');
                        }}
                      >
                        <Plus size={13} />
                        <span>Add [[link]]</span>
                      </button>
                    </div>
                    {selectedNote.links.length === 0 ? (
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        Link any task, event, transaction, project, or note.
                      </p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {selectedNote.links.map((targetId) => {
                          const target = recordMap.get(targetId);
                          if (!target) return null;
                          return (
                            <div key={targetId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                              <button
                                type="button"
                                className="btn-ghost btn-sm"
                                style={{ padding: '2px 4px', justifyContent: 'flex-start', textAlign: 'left', fontSize: '0.8125rem' }}
                                onClick={() => navigateToRecord(target)}
                              >
                                <span className="badge" style={{ marginRight: 6 }}>{target.kind}</span>
                                <span>{describeRecordLabel(target)}</span>
                                <ArrowUpRight size={12} style={{ marginLeft: 4 }} />
                              </button>
                              <button
                                type="button"
                                className="btn-icon"
                                style={{ minWidth: 24, minHeight: 24 }}
                                aria-label="Unlink record"
                                onClick={() => void unlinkRecords(selectedNote.id, targetId)}
                              >
                                <X size={13} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="card-subtle">
                    <strong style={{ fontSize: '0.84rem', display: 'block', marginBottom: 8 }}>
                      Backlinks &amp; Page Attachments
                    </strong>
                    {selectedNoteBacklinks.length === 0 && selectedNoteAttachments.length === 0 ? (
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        No incoming backlinks or attached files yet.
                      </p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {selectedNoteBacklinks.map((src) => (
                          <button
                            key={src.id}
                            type="button"
                            className="btn-ghost btn-sm"
                            style={{ padding: '2px 4px', justifyContent: 'flex-start', fontSize: '0.8125rem' }}
                            onClick={() => navigateToRecord(src)}
                          >
                            <span className="badge badge-sage" style={{ marginRight: 6 }}>{src.kind}</span>
                            <span>{describeRecordLabel(src)}</span>
                          </button>
                        ))}
                        {selectedNoteAttachments.map((att) => (
                          <div key={att.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.8125rem' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                              <Paperclip size={13} />
                              {att.fileName}
                            </span>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ minHeight: 26, padding: '2px 8px', fontSize: '0.75rem' }}
                              onClick={() => handleDownloadAttachment(att)}
                            >
                              Download
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <label
                      className="btn btn-secondary btn-sm"
                      style={{ marginTop: 10, cursor: 'pointer', minHeight: 30, fontSize: '0.78rem' }}
                    >
                      <Paperclip size={13} />
                      <span>Attach encrypted file</span>
                      <input
                        type="file"
                        style={{ display: 'none' }}
                        onChange={(e) => void handleAttachmentUpload(e, selectedNote.id)}
                      />
                    </label>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* JOURNAL WITH CALENDAR ARCHIVE */}
      {tab === 'journal' && (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <section className="card" aria-label="Journal archive calendar">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <h2 className="serif-heading" style={{ fontSize: '1.15rem', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <CalendarIcon size={17} style={{ color: 'var(--terracotta)' }} />
                {formatMonthTitle(journalMonth)}
              </h2>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label="Previous month"
                  onClick={() => setJournalMonth((m) => addMonthsPlain(`${m}-01`, -1).slice(0, 7))}
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setJournalMonth(currentPlainMonth());
                    setSelectedJournalDate(today);
                  }}
                >
                  Today
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label="Next month"
                  onClick={() => setJournalMonth((m) => addMonthsPlain(`${m}-01`, 1).slice(0, 7))}
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>

            <div className="calendar-month-grid" style={{ marginBottom: 6 }}>
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                <div key={d} style={{ textAlign: 'center', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-muted)', padding: '2px 0' }}>
                  {d}
                </div>
              ))}
            </div>

            <div className="calendar-month-grid">
              {monthGridDays.map((dateStr) => {
                const entry = journalByDate.get(dateStr);
                const isOther = !dateStr.startsWith(journalMonth);
                const isToday = dateStr === today;
                const isSelected = dateStr === selectedJournalDate;
                return (
                  <button
                    key={dateStr}
                    type="button"
                    className={`calendar-cell ${isOther ? 'other-month' : ''} ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}`}
                    onClick={() => setSelectedJournalDate(dateStr)}
                  >
                    <span className="tabular-nums" style={{ fontWeight: isToday ? 700 : 500 }}>
                      {Number(dateStr.slice(8, 10))}
                    </span>
                    {entry && (
                      <span
                        className="badge badge-sage"
                        style={{ fontSize: '0.65rem', padding: '1px 5px', marginTop: 'auto' }}
                      >
                        {entry.mood ?? 'Entry'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <h2 className="serif-heading" style={{ fontSize: '1.35rem' }}>
                Journal · {selectedJournalDate}
              </h2>
              {selectedJournal && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => void deleteRecord(selectedJournal.id)}
                  aria-label="Delete journal entry"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>

            {/* Optional prompt */}
            <div className="card-subtle" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: '0.875rem' }}>
                <Sparkles size={15} style={{ color: 'var(--terracotta)', marginTop: 2, flexShrink: 0 }} />
                <span>
                  {selectedJournal ? (selectedJournal.prompt || 'Free writing (no prompt)') : journalPromptDraft}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const current = selectedJournal ? selectedJournal.prompt : journalPromptDraft;
                  const idx = JOURNAL_PROMPTS.indexOf(current);
                  const next = JOURNAL_PROMPTS[(idx + 1) % JOURNAL_PROMPTS.length];
                  if (selectedJournal) {
                    void updateRecord<JournalRecord>(selectedJournal.id, { prompt: next });
                  } else {
                    setJournalPromptDraft(next);
                  }
                }}
              >
                Next prompt
              </button>
            </div>

            {/* Optional calm mood selector */}
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginRight: 4 }}>
                Mood (optional):
              </span>
              {MOOD_OPTIONS.map((m) => {
                const active = selectedJournal?.mood === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    className={`chip ${active ? 'active' : ''}`}
                    onClick={() => void handleJournalMood(m.id)}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            <RichEditor
              recordId={`journal-${selectedJournalDate}`}
              initialHtml={selectedJournal?.contentHtml ?? ''}
              yjsUpdateB64={selectedJournal?.yjsUpdateB64 ?? null}
              placeholder="Write a few lines about today…"
              minHeight={220}
              onChange={(change) => void handleCreateOrUpdateJournal(change)}
            />
          </section>
        </div>
      )}

      {/* ATTACHMENTS SECTION */}
      {tab === 'attachments' && (
        <section className="card" aria-label="Encrypted attachments">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h2 className="serif-heading" style={{ fontSize: '1.2rem' }}>Encrypted Attachments</h2>
              <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                Encrypted with your vault key in IndexedDB and synced cleanly.
              </p>
            </div>
            <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={15} />
              <span>Upload file</span>
              <input
                type="file"
                style={{ display: 'none' }}
                onChange={(e) => void handleAttachmentUpload(e, null)}
              />
            </label>
          </div>

          {attachments.length === 0 ? (
            <div className="empty-state">No files yet. Use Upload above to add one.</div>
          ) : (
            <div className="row-list">
              {attachments.map((att) => {
                const parent = att.parentRecordId ? recordMap.get(att.parentRecordId) : undefined;
                return (
                  <div key={att.id} className="row-item">
                    <div className="row-item-main">
                      <Paperclip size={17} style={{ color: 'var(--sage)', marginTop: 2 }} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{att.fileName}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          {att.mimeType} · {formatBytes(att.sizeBytes)}
                          {parent ? ` · Linked to ${describeRecordLabel(parent)}` : ''}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setPreviewAttachment(att)}
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleDownloadAttachment(att)}
                      >
                        <Download size={14} />
                        <span>Download</span>
                      </button>
                      <button
                        type="button"
                        className="btn-icon"
                        aria-label={`Delete ${att.fileName}`}
                        onClick={() => {
                          if (previewAttachment?.id === att.id) setPreviewAttachment(null);
                          void deleteRecord(att.id);
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {previewAttachment && (
            <div className="card-subtle" style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <strong>Preview · {previewAttachment.fileName}</strong>
                <button type="button" className="btn-icon" onClick={() => setPreviewAttachment(null)} aria-label="Close preview">
                  <X size={16} />
                </button>
              </div>
              {previewAttachment.mimeType.startsWith('image/') ? (
                <img
                  src={`data:${previewAttachment.mimeType};base64,${previewAttachment.dataB64}`}
                  alt={previewAttachment.fileName}
                  style={{ maxWidth: '100%', maxHeight: 360, borderRadius: 'var(--radius-sm)' }}
                />
              ) : previewAttachment.mimeType.startsWith('text/') || previewAttachment.mimeType === 'application/json' ? (
                <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: '0.84rem', maxHeight: 280, overflow: 'auto' }}>
                  {new TextDecoder().decode(base64ToBytes(previewAttachment.dataB64))}
                </pre>
              ) : (
                <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                  Inline preview is available for images and text files. Use Download to open this {previewAttachment.mimeType} file.
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Cross-record [[link]] Picker Modal */}
      {linkPickerForId && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="link-picker-title">
          <div className="modal-dialog">
            <div className="modal-header">
              <h2 id="link-picker-title" className="serif-heading" style={{ fontSize: '1.15rem' }}>
                Link a record [[…]]
              </h2>
              <button type="button" className="btn-icon" onClick={() => setLinkPickerForId(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <input
                type="search"
                className="input"
                placeholder="Search any task, event, transaction, project, or note…"
                value={linkQuery}
                onChange={(e) => setLinkQuery(e.target.value)}
                autoFocus
              />
              <div className="row-list" style={{ maxHeight: 320, overflowY: 'auto' }}>
                {linkCandidates.length === 0 ? (
                  <div className="empty-state">No matching records to link.</div>
                ) : (
                  linkCandidates.map((cand) => (
                    <button
                      key={cand.id}
                      type="button"
                      className="row-item"
                      style={{ textAlign: 'left', width: '100%' }}
                      onClick={() => {
                        void linkRecords(linkPickerForId, cand.id);
                        setLinkPickerForId(null);
                        pushToast(`Linked "${describeRecordLabel(cand)}".`, 'success');
                      }}
                    >
                      <div className="row-item-main">
                        <span className="badge">{cand.kind}</span>
                        <span style={{ fontWeight: 500 }}>{describeRecordLabel(cand)}</span>
                      </div>
                      <Link2 size={15} style={{ color: 'var(--sage)' }} />
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
