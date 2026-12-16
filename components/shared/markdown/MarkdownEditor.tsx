'use client';

import { ActionIcon, Box, Button, Group, Tabs, Text, Textarea } from '@mantine/core';
import {
  Bold,
  Code,
  Heading,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  Quote,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import classes from './MarkdownEditor.module.css';
import MarkdownContent from '@/components/shared/markdown/MarkdownContent';
import { confirm } from '@/lib/confirm';
import { FORMAT_SHORTCUTS, modKey } from '@/lib/keyboard';
import {
  applyEdit,
  insertLink,
  toggleLinePrefix,
  wrapSelection,
  type Selection,
  type TextEdit,
} from '@/lib/markdown-format';

interface Tool {
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  run: (sel: Selection) => TextEdit;
}

const TOOLS: Tool[] = [
  { label: 'Heading', icon: Heading, run: (s) => toggleLinePrefix(s, '### ') },
  {
    label: 'Bold',
    icon: Bold,
    shortcut: FORMAT_SHORTCUTS.bold,
    run: (s) => wrapSelection(s, '**', '**', 'bold'),
  },
  {
    label: 'Italic',
    icon: Italic,
    shortcut: FORMAT_SHORTCUTS.italic,
    run: (s) => wrapSelection(s, '_', '_', 'italic'),
  },
  {
    label: 'Code',
    icon: Code,
    shortcut: FORMAT_SHORTCUTS.code,
    run: (s) => wrapSelection(s, '`', '`', 'code'),
  },
  { label: 'Link', icon: LinkIcon, shortcut: FORMAT_SHORTCUTS.link, run: insertLink },
  { label: 'Quote', icon: Quote, run: (s) => toggleLinePrefix(s, '> ') },
  { label: 'Bulleted list', icon: List, run: (s) => toggleLinePrefix(s, '- ') },
  { label: 'Numbered list', icon: ListOrdered, run: (s) => toggleLinePrefix(s, 'ordered') },
  { label: 'Task list', icon: ListChecks, run: (s) => toggleLinePrefix(s, '- [ ] ') },
];

const MOD = modKey();

interface MarkdownEditorProps {
  initialValue: string;
  // Rejecting keeps the editor open with the draft intact and shows the error.
  onSave: (value: string) => Promise<unknown>;
  onCancel: () => void;
  placeholder?: string;
  // What "Discard your changes to ...?" names when cancelling a dirty draft.
  subject?: string;
}

// A GitHub-style Write/Preview markdown editor: a plain textarea with a
// formatting toolbar and shortcuts, and a preview that goes through the same
// MarkdownContent renderer as the saved text, so what you preview is exactly
// what gets displayed.
export default function MarkdownEditor({
  initialValue,
  onSave,
  onCancel,
  placeholder = 'Add a description…',
  subject = 'this text',
}: MarkdownEditorProps) {
  const [value, setValue] = useState(initialValue);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dirty = value !== initialValue;

  // Focus with the caret at the end when the editor opens.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  // Don't lose an unsaved draft to a stray reload or tab close.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const runTool = (tool: Tool) => {
    const el = textareaRef.current;
    if (!el) return;
    const edit = tool.run({ value: el.value, start: el.selectionStart, end: el.selectionEnd });
    el.focus();
    el.setSelectionRange(edit.from, edit.to);
    // insertText goes through the browser's editing pipeline, so the change
    // lands on the undo stack and fires a normal input event (React's
    // onChange picks it up). Where it's unsupported (jsdom, very old
    // browsers) fall back to setting the value directly - undo is lost but
    // the edit still applies.
    const inserted =
      typeof document.execCommand === 'function' &&
      document.execCommand('insertText', false, edit.insert);
    if (!inserted) {
      el.value = applyEdit(el.value, edit);
      setValue(el.value);
    }
    el.setSelectionRange(edit.selectionStart, edit.selectionEnd);
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(value);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save');
      setSaving(false);
    }
  };

  // Set while the discard prompt is up, so the Esc that dismisses it (handled
  // by ConfirmProvider) doesn't also reach onKeyDown and ask a second time.
  const confirmingRef = useRef(false);
  const cancel = async () => {
    if (confirmingRef.current) return;
    if (dirty) {
      confirmingRef.current = true;
      const discard = await confirm(`Discard your changes to ${subject}?`, { danger: true });
      confirmingRef.current = false;
      if (!discard) return;
    }
    onCancel();
  };

  const onKeyDown = (e: globalThis.KeyboardEvent) => {
    if (e.isComposing) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      void save();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      void cancel();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && tab === 'write') {
      const tool = TOOLS.find((t) => t.shortcut === e.key.toLowerCase());
      if (tool) {
        e.preventDefault();
        runTool(tool);
      }
    }
  };

  // Shortcuts are caught on the whole editor, not just the textarea, so
  // Cmd+Enter and Esc also work from the tabs, toolbar and preview. Attached
  // natively (through a ref holding the latest handler, which closes over the
  // current draft) because a plain wrapper div can't take onKeyDown without
  // claiming an interactive role it doesn't have.
  const keyHandlerRef = useRef(onKeyDown);
  keyHandlerRef.current = onKeyDown;
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const listener = (e: globalThis.KeyboardEvent) => keyHandlerRef.current(e);
    el.addEventListener('keydown', listener);
    return () => el.removeEventListener('keydown', listener);
  }, []);

  return (
    <Box className={classes.root} ref={rootRef}>
      <Tabs
        value={tab}
        onChange={(next) => setTab(next === 'preview' ? 'preview' : 'write')}
        variant="outline"
        keepMounted={false}
      >
        <Tabs.List className={classes.header}>
          <Tabs.Tab value="write" fz="xs">
            Write
          </Tabs.Tab>
          <Tabs.Tab value="preview" fz="xs">
            Preview
          </Tabs.Tab>
          {tab === 'write' && (
            <Group gap={2} ml="auto" pb={6} role="toolbar" aria-label="Formatting">
              {TOOLS.map((tool) => {
                const Icon = tool.icon;
                const title = tool.shortcut
                  ? `${tool.label} (${MOD}${tool.shortcut.toUpperCase()})`
                  : tool.label;
                return (
                  <ActionIcon
                    key={tool.label}
                    variant="subtle"
                    color="gray"
                    title={title}
                    aria-label={tool.label}
                    // Keep focus (and so the selection) in the textarea.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => runTool(tool)}
                  >
                    <Icon size={14} />
                  </ActionIcon>
                );
              })}
            </Group>
          )}
        </Tabs.List>

        <Tabs.Panel value="write" p="xs">
          {/* Grows with the content, as the comment forms do, up to maxRows,
              so a long description scrolls inside the box instead of
              pushing the diff a screen away. */}
          <Textarea
            ref={textareaRef}
            classNames={{ input: classes.input }}
            aria-label="Markdown"
            placeholder={placeholder}
            autosize
            minRows={6}
            maxRows={24}
            value={value}
            onChange={(e) => setValue(e.currentTarget.value)}
          />
        </Tabs.Panel>
        <Tabs.Panel value="preview" p="sm" mih="8rem">
          {value.trim() ? (
            <MarkdownContent>{value}</MarkdownContent>
          ) : (
            <Text span c="dimmed" fs="italic">
              Nothing to preview
            </Text>
          )}
        </Tabs.Panel>
      </Tabs>

      {error && (
        <Text mx="xs" mb="xs" fz="xs" c="var(--gh-danger-fg)" role="alert">
          {error}
        </Text>
      )}

      <Group justify="space-between" gap="xs" px="xs" pb="xs">
        <Text span fz="xs" c="dimmed">
          Markdown supported · {MOD}Enter to save · Esc to cancel
        </Text>
        <Group gap="xs">
          <Button size="xs" color="green" onClick={() => void save()} loading={saving}>
            Save
          </Button>
          <Button size="xs" variant="default" onClick={() => void cancel()} disabled={saving}>
            Cancel
          </Button>
        </Group>
      </Group>
    </Box>
  );
}
