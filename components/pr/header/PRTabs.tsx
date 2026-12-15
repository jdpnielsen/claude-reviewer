'use client';

import { AlertTriangle } from 'lucide-react';

import NavTab, { NavTabList } from '@/components/shared/ui/NavTab';

export type PRViewTab = 'files' | 'conversation' | 'stack';

interface PRTabsProps {
  activeTab: PRViewTab;
  filesHref: string;
  conversationHref: string;
  filesCount: number;
  unresolvedCount: number;
  // Only for a stacked PR: its Stack tab, how many PRs the stack holds and
  // whether any of them needs restacking.
  stackTab?: { href: string; size: number; stale: boolean } | null;
}

export default function PRTabs({
  activeTab,
  filesHref,
  conversationHref,
  filesCount,
  unresolvedCount,
  stackTab,
}: PRTabsProps) {
  return (
    <NavTabList aria-label="PR views">
      <NavTab href={filesHref} active={activeTab === 'files'} count={filesCount}>
        Files changed
      </NavTab>
      <NavTab
        href={conversationHref}
        active={activeTab === 'conversation'}
        count={unresolvedCount > 0 ? unresolvedCount : undefined}
      >
        Conversation
      </NavTab>
      {stackTab && (
        <NavTab
          href={stackTab.href}
          active={activeTab === 'stack'}
          count={stackTab.size}
          title={stackTab.stale ? 'A PR in this stack needs restacking' : undefined}
          extra={
            stackTab.stale && (
              <AlertTriangle size={14} color="var(--gh-attention-fg)" aria-label="Needs restack" />
            )
          }
        >
          Stack
        </NavTab>
      )}
    </NavTabList>
  );
}
