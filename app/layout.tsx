import { ColorSchemeScript, mantineHtmlProps } from '@mantine/core';

import '@/lib/mantine-styles';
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
    // With data-scroll-behavior, Next.js turns off globals.css's smooth
    // scrolling during route transitions, so a new page opens at its top
    // instead of scrolling there.
    <html lang="en" data-scroll-behavior="smooth" {...mantineHtmlProps}>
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
