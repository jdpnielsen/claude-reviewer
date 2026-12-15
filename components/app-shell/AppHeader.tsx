import { GitPullRequest } from 'lucide-react';
import Link from 'next/link';

import { HeaderNav } from '@/components/app-shell/HeaderNav';

// The bar across the top of every page: the app name, linking to the PR
// list, and the section tabs.
export function AppHeader() {
  return (
    <header>
      <div className="app-header-left">
        <Link href="/" className="app-header-brand">
          <GitPullRequest size={24} />
          Claude Reviewer
        </Link>
        <HeaderNav />
      </div>
      <div className="app-header-tagline">Local Code Review System</div>
    </header>
  );
}
