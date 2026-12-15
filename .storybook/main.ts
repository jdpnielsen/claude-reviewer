import type { StorybookConfig } from '@storybook/nextjs-vite';

import { sections } from './sections';

const config: StorybookConfig = {
  stories: sections.map(([directory, titlePrefix]) => ({
    directory: `../components/${directory}`,
    files: '*.stories.tsx',
    titlePrefix,
  })),
  framework: { name: '@storybook/nextjs-vite', options: {} },
  staticDirs: ['../public'],
  core: { disableTelemetry: true },
};

export default config;
