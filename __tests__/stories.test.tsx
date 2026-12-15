import { readdirSync } from 'fs';
import path from 'path';
/**
 * Renders every Storybook story, so a story that throws fails the suite, and
 * checks that every component under components/ has a story file.
 */
// The React renderer rather than @storybook/nextjs-vite, whose Next.js
// mocks resolve only inside Storybook's own Vite build.
import { composeStories, composeStory, setProjectAnnotations } from '@storybook/react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import preview from '../.storybook/preview';

setProjectAnnotations(preview);

// Outside Storybook, next/navigation has no app router to read from. The
// mock returns the pathname a story sets in parameters.nextjs.navigation.
let pathname = '/';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({
    push: vi.fn<() => void>(),
    replace: vi.fn<() => void>(),
    back: vi.fn<() => void>(),
    refresh: vi.fn<() => void>(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(cleanup);

type StoryModule = Parameters<typeof composeStories>[0];
type ComposedStory = ReturnType<typeof composeStory>;

const storyModules = import.meta.glob<StoryModule>('../components/**/*.stories.tsx', {
  eager: true,
});

describe.each(Object.entries(storyModules))('%s', (_file, module) => {
  const stories = Object.entries(composeStories(module)) as [string, ComposedStory][];
  it.each(stories)('renders %s', (_name, Story) => {
    pathname = Story.parameters?.nextjs?.navigation?.pathname ?? '/';
    expect(render(<Story />).container.firstChild).not.toBeNull();
  });
});

// Files under components/ that render nothing of their own: contexts and
// helpers.
const NOT_COMPONENTS = new Set([
  'components/pr/CommentThreadContext.tsx',
  'components/pr/TargetedCommentContext.ts',
  'components/pr/firstLineOf.ts',
  'components/QueryProvider.tsx',
  // Not imported anywhere.
  'components/ReviewPage.tsx',
  'components/DiffViewer.tsx',
]);

function listComponentFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) return listComponentFiles(rel);
    if (!/\.tsx?$/.test(entry.name) || entry.name.includes('.stories.')) return [];
    return NOT_COMPONENTS.has(rel) ? [] : [rel];
  });
}

describe('story coverage', () => {
  const root = path.resolve(__dirname, '..');
  const components = listComponentFiles('components').filter(Boolean);
  const storyFiles = new Set(
    Object.keys(storyModules).map((p) => path.relative(root, path.resolve(__dirname, p))),
  );

  it.each(components)('%s has a story file', (file) => {
    expect(storyFiles).toContain(file.replace(/\.tsx?$/, '.stories.tsx'));
  });
});
