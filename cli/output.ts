import { createInterface } from 'readline';
import { styleText } from 'util';

// Output for the CLI. Text uses the markup the Python CLI used with rich:
// `[red]text[/red]`, `[bold green]...[/bold green]`, `[/]` to close the last
// tag, and `\[` for a literal bracket. A tag is a `[` followed by a letter, `#`
// or `/`, so `[0123456]` or `[1, 2]` print as they are. Styles are applied
// only when stdout is a terminal and NO_COLOR is unset; otherwise tags are
// removed.

type Format = Parameters<typeof styleText>[0];

const NAMED_STYLES = new Set([
  'bold',
  'dim',
  'italic',
  'underline',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'gray',
  'black',
]);

// rich accepted hex colors; styleText doesn't, so the ones the CLI uses map to
// the nearest named color.
const HEX_STYLES: Record<string, string> = {
  '#d29922': 'yellow',
  '#3fb950': 'green',
  '#f85149': 'red',
  '#a371f7': 'magenta',
  '#8b949e': 'gray',
};

function toFormats(tag: string): string[] {
  return tag
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      if (lower === 'grey') return 'gray';
      return HEX_STYLES[lower] ?? lower;
    })
    .filter((word) => NAMED_STYLES.has(word));
}

const TAG = /\\\[|\[(\/?)([a-zA-Z#][\w #-]*)?\]/g;

/** Render markup to plain text, or to ANSI-styled text when `color`. */
export function renderMarkup(text: string, color: boolean): string {
  let out = '';
  const stack: string[][] = [];
  let last = 0;
  for (const match of text.matchAll(TAG)) {
    const [whole, closing, tag] = match;
    const index = match.index ?? 0;
    // `[` followed by something that isn't a tag, e.g. `[]` or `[/x y]`:
    // TAG only matches tags, so anything else stays in the text.
    if (whole !== '\\[' && !closing && tag === undefined) continue;
    out += style(text.slice(last, index), stack, color);
    last = index + whole.length;
    if (whole === '\\[') {
      out += style('[', stack, color);
    } else if (closing) {
      stack.pop();
    } else {
      stack.push(toFormats(tag ?? ''));
    }
  }
  out += style(text.slice(last), stack, color);
  return out;
}

function style(text: string, stack: string[][], color: boolean): string {
  if (!text || !color) return text;
  const formats = stack.flat();
  if (formats.length === 0) return text;
  return styleText(formats as Format, text, { validateStream: false });
}

/** The visible width of markup text, for aligning table columns. */
export function visibleLength(text: string): number {
  return renderMarkup(text, false).length;
}

export interface OutputSink {
  write(text: string): void;
  color: boolean;
}

function defaultSink(): OutputSink {
  return {
    write: (text) => process.stdout.write(text),
    color: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR,
  };
}

let sink: OutputSink = defaultSink();

/** Send output somewhere else (tests). Returns a function that restores it. */
export function setOutputSink(next: OutputSink): () => void {
  const previous = sink;
  sink = next;
  return () => {
    sink = previous;
  };
}

/** Print markup followed by a newline. */
export function print(text = ''): void {
  sink.write(renderMarkup(text, sink.color) + '\n');
}

/** Print markup with no newline. */
export function printInline(text: string): void {
  sink.write(renderMarkup(text, sink.color));
}

/** Print text exactly as given, with no markup handling (JSON, diffs, file content). */
export function printRaw(text: string): void {
  sink.write(text.endsWith('\n') ? text : text + '\n');
}

/** Escape text so print() shows it literally (user content inside markup). */
export function escape(text: string): string {
  return text.replace(/\[/g, '\\[');
}

/** A titled block of lines, in place of rich's Panel. */
export function panel(content: string, title?: string): void {
  const heading = title ? `── ${title} ──` : '──';
  print(`[bold]${heading}[/bold]`);
  for (const line of content.split('\n')) print(line);
  print(`[bold]${'─'.repeat(visibleLength(heading))}[/bold]`);
}

export interface Column {
  header: string;
  align?: 'left' | 'right';
}

/** Aligned columns with a title and a header row, in place of rich's Table.
 * Cells are markup. */
export function table(title: string | undefined, columns: Column[], rows: string[][]): void {
  const widths = columns.map((col, i) =>
    Math.max(visibleLength(col.header), ...rows.map((row) => visibleLength(row[i] ?? ''))),
  );
  const pad = (cell: string, i: number) => {
    const gap = ' '.repeat(widths[i] - visibleLength(cell));
    return columns[i].align === 'right' ? gap + cell : cell + gap;
  };
  const line = (cells: string[]) => cells.map(pad).join('  ').replace(/\s+$/, '');
  if (title) print(`[bold]${title}[/bold]`);
  print(`[bold]${line(columns.map((c) => escape(c.header)))}[/bold]`);
  for (const row of rows) print(line(row));
}

export type InputSource = {
  /** The line typed after `prompt`, or null when stdin ends without one. */
  readLine(prompt: string): Promise<string | null>;
  readAll(): Promise<string>;
};

function defaultInput(): InputSource {
  return {
    async readLine(prompt) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        // Without a terminal, stdin can end before an answer is read, and
        // question() then never calls back. Node would exit with code 13
        // and a warning about an unsettled top-level await.
        return await new Promise<string | null>((resolve) => {
          rl.on('close', () => resolve(null));
          rl.question(prompt, resolve);
        });
      } finally {
        rl.close();
      }
    },
    async readAll() {
      const chunks: Buffer[] = [];
      for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
      return Buffer.concat(chunks).toString('utf-8');
    },
  };
}

let input: InputSource = defaultInput();

/** Read input from somewhere else (tests). Returns a function that restores it. */
export function setInputSource(next: InputSource): () => void {
  const previous = input;
  input = next;
  return () => {
    input = previous;
  };
}

/** Read a line from the user: see InputSource.readLine. `prompt` is markup. */
export function readLine(prompt: string): Promise<string | null> {
  return input.readLine(renderMarkup(prompt, sink.color));
}

/** All of stdin, for commands that read a payload from `-`. */
export function readStdin(): Promise<string> {
  return input.readAll();
}
