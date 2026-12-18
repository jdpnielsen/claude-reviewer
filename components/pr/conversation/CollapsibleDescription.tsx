'use client';

import { Group, Spoiler } from '@mantine/core';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';

import MarkdownContent from '../../shared/markdown/MarkdownContent';
import classes from './CollapsibleDescription.module.css';

// Two lines of 16px body text at .markdown-body's 1.6 line-height.
export const CLAMP_HEIGHT = 51;

// A PR's description sits above its unresolved threads on the Conversation
// tab, so a long one pushes them off the screen. Collapsed it shows the
// opening couple of lines - enough for the summary most descriptions lead
// with - behind a toggle for the rest. Spoiler renders the toggle only when the description is taller
// than CLAMP_HEIGHT, and keeps the hidden part in the DOM, so find-in-page and
// screen readers still reach it.
export default function CollapsibleDescription({ description }: { description: string }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <Spoiler
      maxHeight={CLAMP_HEIGHT}
      expanded={expanded}
      onExpandedChange={setExpanded}
      data-expanded={expanded || undefined}
      classNames={classes}
      showLabel={
        <Group gap={4} component="span">
          <ChevronDown size={14} />
          Show more
        </Group>
      }
      hideLabel={
        <Group gap={4} component="span">
          <ChevronUp size={14} />
          Show less
        </Group>
      }
    >
      <MarkdownContent githubRefs>{description}</MarkdownContent>
    </Spoiler>
  );
}
