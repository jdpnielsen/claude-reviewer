import { ColorSchemeScript, mantineHtmlProps } from '@mantine/core';
import '@mantine/core/styles.css';

import './globals.css';
import type { Metadata } from 'next';
import { NuqsAdapter } from 'nuqs/adapters/next/app';

import { AppHeader } from '@/components/app-shell/AppHeader';
import { QueryProvider } from '@/components/app-shell/QueryProvider';
import { ThemeProvider } from '@/components/app-shell/ThemeProvider';
import { ConfirmProvider } from '@/components/shared/ui/ConfirmDialog';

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
        <ThemeProvider>
          <NuqsAdapter>
            <QueryProvider>
              <ConfirmProvider>
                <AppHeader />
                {children}
              </ConfirmProvider>
            </QueryProvider>
          </NuqsAdapter>
        </ThemeProvider>
      </body>
    </html>
  );
}
