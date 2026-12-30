import React, { useEffect, useMemo, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import {
  Bold,
  CheckSquare,
  Code,
  Heading1,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Strikethrough,
  Undo2,
} from 'lucide-react';

export interface RichEditorChange {
  contentHtml: string;
  contentText: string;
  yjsUpdateB64: string;
}

export interface RichEditorProps {
  recordId: string;
  initialHtml: string;
  yjsUpdateB64: string | null;
  placeholder?: string;
  readOnly?: boolean;
  minHeight?: number;
  onChange: (next: RichEditorChange) => void;
  onInsertLink?: () => void;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

interface InnerEditorProps {
  recordId: string;
  ydoc: Y.Doc;
  seedHtml: string | null;
  placeholder: string;
  readOnly: boolean;
  minHeight: number;
  lastEmittedB64Ref: React.MutableRefObject<string | null>;
  onChange: (next: RichEditorChange) => void;
  onInsertLink?: () => void;
}

const InnerRichEditor: React.FC<InnerEditorProps> = ({
  ydoc,
  seedHtml,
  placeholder,
  readOnly,
  minHeight,
  lastEmittedB64Ref,
  onChange,
  onInsertLink,
}) => {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const timerRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const seededRef = useRef(false);

  const editor = useEditor(
    {
      editable: !readOnly,
      extensions: [
        StarterKit.configure({
          history: false,
        }),
        Placeholder.configure({
          placeholder,
        }),
        TaskList,
        TaskItem.configure({
          nested: true,
        }),
        Collaboration.configure({
          document: ydoc,
        }),
      ],
      editorProps: {
        attributes: {
          class: 'max-rich-editor-content',
          'aria-label': placeholder,
        },
      },
      onCreate: ({ editor: created }) => {
        if (seedHtml && !seededRef.current) {
          const fragment = ydoc.getXmlFragment('default');
          if (fragment.length === 0) {
            seededRef.current = true;
            created.commands.setContent(seedHtml, false);
          }
        }
      },
      onUpdate: ({ editor: updated }) => {
        dirtyRef.current = true;
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
        }
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          dirtyRef.current = false;
          const b64 = uint8ToBase64(Y.encodeStateAsUpdate(ydoc));
          lastEmittedB64Ref.current = b64;
          onChangeRef.current({
            contentHtml: updated.getHTML(),
            contentText: updated.getText({ blockSeparator: '\n' }),
            yjsUpdateB64: b64,
          });
        }, 250);
      },
    },
    [ydoc],
  );

  useEffect(() => {
    if (editor) {
      editor.setEditable(!readOnly);
    }
  }, [editor, readOnly]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (dirtyRef.current && editor && !editor.isDestroyed) {
        dirtyRef.current = false;
        const b64 = uint8ToBase64(Y.encodeStateAsUpdate(ydoc));
        lastEmittedB64Ref.current = b64;
        onChangeRef.current({
          contentHtml: editor.getHTML(),
          contentText: editor.getText({ blockSeparator: '\n' }),
          yjsUpdateB64: b64,
        });
      }
    };
  }, [editor, ydoc, lastEmittedB64Ref]);

  if (!editor) {
    return (
      <div
        className="max-rich-editor-skeleton"
        style={{ minHeight }}
        aria-busy="true"
      />
    );
  }

  return (
    <div className="tiptap-shell">
      {!readOnly && (
        <div
          className="tiptap-toolbar"
          role="toolbar"
          aria-label="Formatting options"
        >
          <button
            type="button"
            className={`btn-icon btn-sm ${editor.isActive('heading', { level: 1 }) ? 'badge-sage' : ''}`}
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
            title="Heading 1"
            aria-label="Heading 1"
          >
            <Heading1 size={16} />
          </button>
          <button
            type="button"
            className={`btn-icon btn-sm ${editor.isActive('heading', { level: 2 }) ? 'badge-sage' : ''}`}
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            title="Heading 2"
            aria-label="Heading 2"
          >
            <Heading2 size={16} />
          </button>
          <button
            type="button"
            className={`btn-icon btn-sm ${editor.isActive('bold') ? 'badge-sage' : ''}`}
            onClick={() => editor.chain().focus().toggleBold().run()}
            title="Bold"
            aria-label="Bold"
          >
            <Bold size={16} />
          </button>
          <button
            type="button"
            className={`btn-icon btn-sm ${editor.isActive('italic') ? 'badge-sage' : ''}`}
            onClick={() => editor.chain().focus().toggleItalic().run()}
            title="Italic"
            aria-label="Italic"
          >
            <Italic size={16} />
          </button>
          <button
            type="button"
            className={`btn-icon btn-sm ${editor.isActive('strike') ? 'badge-sage' : ''}`}
            onClick={() => editor.chain().focus().toggleStrike().run()}
            title="Strikethrough"
            aria-label="Strikethrough"
          >
            <Strikethrough size={16} />
          </button>
          <button
            type="button"
            className={`btn-icon btn-sm ${editor.isActive('bulletList') ? 'badge-sage' : ''}`}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            title="Bullet list"
            aria-label="Bullet list"
          >
            <List size={16} />
          </button>
          <button
            type="button"
            className={`btn-icon btn-sm ${editor.isActive('orderedList') ? 'badge-sage' : ''}`}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            title="Numbered list"
            aria-label="Numbered list"
          >
            <ListOrdered size={16} />
          </button>
          <button
            type="button"
            className={`btn-icon btn-sm ${editor.isActive('taskList') ? 'badge-sage' : ''}`}
            onClick={() => editor.chain().focus().toggleTaskList().run()}
            title="Checklist"
            aria-label="Checklist"
          >
            <CheckSquare size={16} />
          </button>
          <button
            type="button"
            className={`btn-icon btn-sm ${editor.isActive('blockquote') ? 'badge-sage' : ''}`}
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            title="Quote"
            aria-label="Quote"
          >
            <Quote size={16} />
          </button>
          <button
            type="button"
            className={`btn-icon btn-sm ${editor.isActive('codeBlock') ? 'badge-sage' : ''}`}
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
            title="Code block"
            aria-label="Code block"
          >
            <Code size={16} />
          </button>
          {onInsertLink && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onInsertLink}
              title="Link another record"
              aria-label="Link another record"
              style={{ minHeight: 32, padding: '4px 10px', marginLeft: 4 }}
            >
              <Link2 size={14} />
              <span>[[Link]]</span>
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="btn-icon btn-sm"
            onClick={() => editor.chain().focus().undo().run()}
            disabled={!editor.can().undo()}
            title="Undo"
            aria-label="Undo"
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="btn-icon btn-sm"
            onClick={() => editor.chain().focus().redo().run()}
            disabled={!editor.can().redo()}
            title="Redo"
            aria-label="Redo"
          >
            <Redo2 size={16} />
          </button>
        </div>
      )}
      <div
        className="tiptap-editor"
        style={{ minHeight }}
      >
        <EditorContent editor={editor} />
      </div>
    </div>
  );
};

export const RichEditor: React.FC<RichEditorProps> = ({
  recordId,
  initialHtml,
  yjsUpdateB64,
  placeholder = 'Write freely…',
  readOnly = false,
  minHeight = 240,
  onChange,
  onInsertLink,
}) => {
  const lastEmittedB64Ref = useRef<string | null>(yjsUpdateB64);

  const ydoc = useMemo(() => {
    const doc = new Y.Doc();
    if (yjsUpdateB64) {
      try {
        Y.applyUpdate(doc, base64ToUint8(yjsUpdateB64));
      } catch {
        // Ignore malformed CRDT state and fall back to HTML seed if available
      }
    }
    lastEmittedB64Ref.current = yjsUpdateB64;
    return doc;
    // Intentionally recreate Y.Doc only when switching records
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordId]);

  useEffect(() => {
    return () => {
      ydoc.destroy();
    };
  }, [ydoc]);

  // Apply remote CRDT updates arriving while the same record is open
  useEffect(() => {
    if (!yjsUpdateB64 || yjsUpdateB64 === lastEmittedB64Ref.current) {
      return;
    }
    try {
      Y.applyUpdate(ydoc, base64ToUint8(yjsUpdateB64));
      lastEmittedB64Ref.current = yjsUpdateB64;
    } catch {
      // Ignore malformed remote update
    }
  }, [ydoc, yjsUpdateB64]);

  const seedHtml = yjsUpdateB64 ? null : initialHtml || null;

  return (
    <InnerRichEditor
      key={recordId}
      recordId={recordId}
      ydoc={ydoc}
      seedHtml={seedHtml}
      placeholder={placeholder}
      readOnly={readOnly}
      minHeight={minHeight}
      lastEmittedB64Ref={lastEmittedB64Ref}
      onChange={onChange}
      onInsertLink={onInsertLink}
    />
  );
};
