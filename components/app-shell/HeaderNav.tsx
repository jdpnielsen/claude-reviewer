'use client';

import { GitPullRequest, FolderTree, MessageSquare, Settings } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { usePathname } from 'next/navigation';

import NavTab, { NavTabList } from '@/components/shared/ui/NavTab';

// The app's sections. The command palette lists them too.
export const SECTIONS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/', label: 'PRs', icon: GitPullRequest },
  { href: '/browse', label: 'Browse', icon: FolderTree },
  { href: '/browse/conversations', label: 'Conversations', icon: MessageSquare },
  { href: '/settings', label: 'Settings', icon: Settings },
];

function isActive(pathname: string, href: string) {
  if (href === '/') return pathname === '/' || pathname.startsWith('/prs');
  if (href === '/browse') return pathname === '/browse';
  return pathname.startsWith(href);
}

// The section tabs in the AppHeader.
export function HeaderNav() {
  const pathname = usePathname();

  return (
    <NavTabList>
      {SECTIONS.map(({ href, label, icon: Icon }) => (
        <NavTab
          key={href}
          href={href}
          active={isActive(pathname, href)}
          icon={<Icon size={16} />}
          iconOnlyBelow="sm"
        >
          {label}
        </NavTab>
      ))}
    </NavTabList>
  );
}
