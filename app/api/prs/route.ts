import { NextRequest, NextResponse } from 'next/server';

import {
  listPRs,
  listRepoPaths,
  createPR,
  getPRByUuid,
  getUnresolvedCommentCounts,
  toPublicPR,
} from '@/lib/database';
import { GitManager } from '@/lib/git';
import { groupRepoPathsByProjectCached, recordProjectRoot } from '@/lib/projects';

// GET /api/prs - List PRs, optionally of one repo path, project or status.
// Reads only the database: each PR's commit count and push status come from
// GET /api/prs/[id]/git-status, which the list requests separately.
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const repoPath = searchParams.get('repo') || undefined;
    const status = searchParams.get('status') || undefined;
    const project = searchParams.get('project') || undefined;
    const openOnly = searchParams.get('openOnly') === 'true';
    const limitStr = searchParams.get('limit');
    const limit = limitStr ? parseInt(limitStr, 10) : 50;

    // A project's PRs are those of every checkout of its repository: the
    // main worktree and each linked worktree.
    const repoPaths = project
      ? (groupRepoPathsByProjectCached(listRepoPaths()).find((p) => p.path === project)
          ?.repoPaths ?? [])
      : undefined;

    const prs = listPRs({ repoPath, repoPaths, status, limit, openOnly });

    const unresolved = getUnresolvedCommentCounts(prs.map((pr) => pr.id));

    return NextResponse.json({
      prs: prs.map((pr) => ({
        ...toPublicPR(pr),
        unresolved_count: unresolved.get(pr.id) ?? 0,
      })),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// POST /api/prs - Create a new PR
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { repoPath, title, description, baseRef, headRef } = body;

    if (!repoPath || !title || !baseRef || !headRef) {
      return NextResponse.json(
        { error: 'Missing required fields: repoPath, title, baseRef, headRef' },
        { status: 400 },
      );
    }

    // Get git info
    const git = new GitManager(repoPath);
    const baseCommit = await git.getCommitSha(baseRef);
    const headCommit = await git.getCommitSha(headRef);
    const diff = await git.getDiff(baseRef, headRef);

    // Create PR in database
    const uuid = createPR(
      repoPath,
      title,
      baseRef,
      headRef,
      baseCommit,
      headCommit,
      diff,
      description || '',
    );
    recordProjectRoot(repoPath);

    const pr = getPRByUuid(uuid);

    return NextResponse.json(
      {
        uuid,
        pr: pr ? toPublicPR(pr) : pr,
        reviewUrl: `/prs/${uuid}`,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
