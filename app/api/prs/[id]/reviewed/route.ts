import { NextRequest, NextResponse } from 'next/server';

import { getPRByUuid, unsetReviewedFile } from '@/lib/database';
import { isPRCommit } from '@/lib/git';
import { cascadeGroups, commitFilePaths, unmarkFileCascade } from '@/lib/reviewed-cascade';
import { scopeChangeKeys, unmarkChangesReviewed } from '@/lib/reviewed-changes';
import { markFileReviewed } from '@/lib/reviewed-marks';

type RouteParams = {
  params: Promise<{ id: string }>;
};

// POST /api/prs/[id]/reviewed - Mark a file reviewed, either for the
// cumulative/PR-wide diff (commitSha omitted/null) or scoped to one specific
// commit's own diff.
export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const body = await req.json();
    const { filePath, commitSha } = body;

    if (!filePath || typeof filePath !== 'string') {
      return NextResponse.json({ error: 'Missing required field: filePath' }, { status: 400 });
    }

    const pr = getPRByUuid(id);
    if (!pr) {
      return NextResponse.json({ error: 'PR not found' }, { status: 404 });
    }

    const resolvedCommitSha = typeof commitSha === 'string' && commitSha ? commitSha : null;
    if (resolvedCommitSha) {
      // One of the PR's commits, or one its autosquash preview built.
      if (!isPRCommit(pr.repo_path, pr.base_commit, pr.head_commit, resolvedCommitSha)) {
        return NextResponse.json({ error: 'Unknown commit for this PR' }, { status: 400 });
      }
    }

    markFileReviewed(pr, filePath, resolvedCommitSha);
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// DELETE /api/prs/[id]/reviewed?file=<path>&commit=<sha> - Unmark a file.
// `commit` omitted means the cumulative/PR-wide mark. A commit-scoped mark
// may be one derived from the autosquash preview or the commits it folds
// (see lib/reviewed-cascade.ts) - its sources go too, so it stays unmarked.
// The marks of the file's changes there go as well (see
// lib/reviewed-changes.ts), so a file reviewed by marking each change unmarks.
export async function DELETE(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const filePath = searchParams.get('file');
    const commitSha = searchParams.get('commit');

    if (!filePath) {
      return NextResponse.json({ error: 'Missing file' }, { status: 400 });
    }

    const pr = getPRByUuid(id);
    if (!pr) {
      return NextResponse.json({ error: 'PR not found' }, { status: 404 });
    }

    let removed = unsetReviewedFile(id, filePath, commitSha || null) ? 1 : 0;
    if (commitSha) {
      const groups = cascadeGroups(pr.repo_path, pr.base_commit, pr.head_commit);
      removed += unmarkFileCascade(id, groups, filePath, commitSha, (sha) =>
        commitFilePaths(pr.repo_path, sha),
      );
    }
    removed += unmarkChangesReviewed(
      pr,
      filePath,
      commitSha || null,
      scopeChangeKeys(pr, filePath, commitSha || null),
    );
    if (removed === 0) {
      return NextResponse.json({ error: 'Not marked reviewed' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
