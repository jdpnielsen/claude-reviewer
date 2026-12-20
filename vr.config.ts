// Vireo's visual tests: Storybook runs at the repository root. A change to
// these files or packages can change every story, so it captures them all.
export default {
  storybook: { root: '.', configDir: '.storybook' },

  selection: {
    global: [
      '.storybook/**',
      'app/globals.css',
      'lib/mantine-styles.ts',
      'lib/theme.ts',
      'postcss.config.cjs',
      'next.config.ts',
      'tsconfig.json',
    ],
    globalPackages: [
      'storybook',
      '@storybook/*',
      'vite',
      'vitest',
      '@vitest/*',
      'playwright',
      'next',
      'react',
      'react-dom',
      '@mantine/*',
      'postcss',
      'postcss-*',
    ],
  },
};
