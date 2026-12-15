'use client';

import { Button, Group, Popover, Radio, Stack, Text, Textarea, Title } from '@mantine/core';
import { CheckCircle, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import classes from './ReviewPanel.module.css';
import { PullRequestStatus, ReviewAction } from '@/lib/enum';
import { submitOnModEnter } from '@/lib/keyboard';

type ReviewChoice = typeof ReviewAction.Approve | typeof ReviewAction.RequestChanges;

interface ReviewPanelProps {
  status: PullRequestStatus;
  reviewSummary: string;
  setReviewSummary: Dispatch<SetStateAction<string>>;
  submitting: boolean;
  submitReview: (action: ReviewChoice) => void;
}

const OPTIONS = [
  {
    value: ReviewAction.Approve,
    label: 'Approve',
    description: 'Submit feedback and approve merging these changes.',
  },
  {
    value: ReviewAction.RequestChanges,
    label: 'Request changes',
    description: 'Submit feedback suggesting changes.',
  },
] as const;

export default function ReviewPanel({
  status,
  reviewSummary,
  setReviewSummary,
  submitting,
  submitReview,
}: ReviewPanelProps) {
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<ReviewChoice>(ReviewAction.Approve);

  // A merged or closed PR is not an open review target - reopen it first.
  if (status === PullRequestStatus.Merged || status === PullRequestStatus.Closed) return null;

  const handleSubmit = () => {
    submitReview(action);
    setOpen(false);
  };

  return (
    <Group gap="sm" wrap="nowrap">
      {status === PullRequestStatus.Approved && (
        <Group
          component="span"
          className="toolbar-compact-2"
          gap={6}
          wrap="nowrap"
          c="var(--gh-success-fg)"
          fz="xs"
          title="Approved"
        >
          <CheckCircle size={14} />
          <span className="toolbar-label">Approved</span>
        </Group>
      )}
      <Popover
        opened={open}
        onChange={setOpen}
        position="bottom-end"
        width={420}
        shadow="md"
        trapFocus
      >
        <Popover.Target>
          <Button
            size="xs"
            color="green"
            rightSection={<ChevronDown size={14} />}
            onClick={() => setOpen((o) => !o)}
          >
            Submit Review
          </Button>
        </Popover.Target>
        <Popover.Dropdown className={classes.dropdown}>
          <Title order={4} fz="md" mb="sm">
            Finish your review
          </Title>
          <Textarea
            placeholder="Leave a comment"
            aria-label="Review comment"
            value={reviewSummary}
            onChange={(e) => setReviewSummary(e.currentTarget.value)}
            onKeyDown={submitOnModEnter(handleSubmit)}
            autosize
            minRows={4}
            data-autofocus
            mb="sm"
          />
          <Radio.Group
            value={action}
            onChange={(value) => setAction(value as ReviewChoice)}
            className={classes.options}
          >
            <Stack gap="xs">
              {OPTIONS.map((o) => (
                <Radio.Card key={o.value} value={o.value} className={classes.option}>
                  <Group gap="sm" wrap="nowrap" align="flex-start">
                    <Radio.Indicator size="sm" mt={2} />
                    <div>
                      <Text fz="sm" fw={600}>
                        {o.label}
                      </Text>
                      <Text fz="xs" c="dimmed">
                        {o.description}
                      </Text>
                    </div>
                  </Group>
                </Radio.Card>
              ))}
            </Stack>
          </Radio.Group>
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              size="xs"
              color={action === ReviewAction.Approve ? 'green' : 'red'}
              variant={action === ReviewAction.Approve ? 'filled' : 'default'}
              c={action === ReviewAction.Approve ? undefined : 'var(--gh-danger-fg)'}
              onClick={handleSubmit}
              loading={submitting}
            >
              Submit review
            </Button>
          </Group>
        </Popover.Dropdown>
      </Popover>
    </Group>
  );
}
