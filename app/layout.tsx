import type { Metadata } from 'next';

import './globals.css';
import { NuqsAdapter } from 'nuqs/adapters/next/app';

import { AppHeader } from '@/components/app-shell/AppHeader';
import { QueryProvider } from '@/components/app-shell/QueryProvider';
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
    <html lang="en">
      <body>
        <NuqsAdapter>
          <QueryProvider>
            <ConfirmProvider>
              <AppHeader />
              {children}
            </ConfirmProvider>
          </QueryProvider>
        </NuqsAdapter>
      </body>
    </html>
  );
}
