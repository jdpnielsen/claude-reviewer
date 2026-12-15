import { ColorSchemeScript, mantineHtmlProps } from '@mantine/core';
import '@mantine/core/styles.css';

import './globals.css';
import type { Metadata } from 'next';
import { NuqsAdapter } from 'nuqs/adapters/next/app';

import { AppHeader } from '@/components/app-shell/AppHeader';
import { MantineProviders } from '@/components/app-shell/MantineProviders';
import { QueryProvider } from '@/components/app-shell/QueryProvider';

export const metadata: Metadata = {
  title: 'Claude Reviewer - Local PR Review',
  description: "Review Claude's code changes locally with inline commenting",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <ColorSchemeScript defaultColorScheme="auto" />
      </head>
      <body>
        <MantineProviders>
          <NuqsAdapter>
            <QueryProvider>
              {' '}
              <AppHeader />
              {children}
            </QueryProvider>
          </NuqsAdapter>
        </MantineProviders>
      </body>
    </html>
  );
}
