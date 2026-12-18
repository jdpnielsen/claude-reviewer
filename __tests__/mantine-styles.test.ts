import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';
/**
 * Checks that lib/mantine-styles.ts imports the styles of every Mantine
 * component the app and its stories import, and of each component those
 * render, by following imports through @mantine/core's ESM build, and that
 * it imports them in the order of @mantine/core/styles.css.
 */
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const CORE = path.join(ROOT, 'node_modules/@mantine/core');
const COMPONENTS = path.join(CORE, 'esm/components');
// Components that the others build on, such as InlineInput (Checkbox, Switch).
const UTILS = path.join(CORE, 'esm/utils');

function filesUnder(dir: string, test: (file: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

// Names imported from '@mantine/core' in the app's source and stories, plus
// Modal, which @mantine/modals renders, and Progress, which @mantine/nprogress
// renders.
function importedComponents(): Set<string> {
  const names = new Set(['Modal', 'Progress']);
  const sources = ['app', 'components', 'lib', '.storybook'].flatMap((dir) =>
    filesUnder(path.join(ROOT, dir), (file) => /\.tsx?$/.test(file)),
  );
  for (const file of sources) {
    for (const [, list] of readFileSync(file, 'utf8').matchAll(
      /import\s*\{([^}]*)\}\s*from\s*'@mantine\/core'/g,
    )) {
      for (const name of list.split(',').map((part) => part.replace(/^\s*type\s+/, '').trim())) {
        if (/^[A-Z]/.test(name)) names.add(name);
      }
    }
  }
  return names;
}

// The components a component's ESM files import, as ../<Component>/ or
// ../../utils/<Component>/ paths.
function componentImports(component: string): string[] {
  const dir = [COMPONENTS, UTILS]
    .map((parent) => path.join(parent, component))
    .find((candidate) => existsSync(candidate));
  if (!dir) return [];
  return filesUnder(dir, (file) => file.endsWith('.mjs')).flatMap((file) =>
    [
      ...readFileSync(file, 'utf8').matchAll(/from "(?:\.\.\/)+(?:utils\/)?([A-Z][A-Za-z]+)\//g),
    ].map(([, name]) => name),
  );
}

const imported = [
  ...readFileSync(path.join(ROOT, 'lib/mantine-styles.ts'), 'utf8').matchAll(
    /import '@mantine\/core\/styles\/([A-Za-z-]+)\.css';/g,
  ),
].map(([, name]) => name);

describe('lib/mantine-styles.ts', () => {
  it('imports the styles of every Mantine component the app renders', () => {
    const stylesheets = new Set(
      readdirSync(path.join(CORE, 'styles'))
        .filter((file) => file.endsWith('.css') && !file.endsWith('.layer.css'))
        .map((file) => file.slice(0, -'.css'.length)),
    );
    const rendered = new Set<string>();
    const pending = [...importedComponents()];
    while (pending.length > 0) {
      const component = pending.pop()!;
      if (rendered.has(component)) continue;
      rendered.add(component);
      pending.push(...componentImports(component));
    }
    const needed = [...rendered].filter((component) => stylesheets.has(component)).sort();

    expect(imported.slice(0, 3)).toEqual(['baseline', 'default-css-variables', 'global']);
    expect(needed.filter((component) => !imported.includes(component))).toEqual([]);
  });

  // Each component's file comes after the files of the components it builds
  // on, as in styles.css; the position of a file's first class there gives
  // the order.
  it('imports component styles in the order of styles.css', () => {
    const full = readFileSync(path.join(CORE, 'styles.css'), 'utf8');
    const position = (component: string) => {
      const css = readFileSync(path.join(CORE, 'styles', `${component}.css`), 'utf8');
      return full.indexOf(`.${css.match(/\.(m_[0-9a-f]+)/)![1]}`);
    };
    const components = imported.slice(3);
    expect(components).toEqual([...components].sort((a, b) => position(a) - position(b)));
  });
});
