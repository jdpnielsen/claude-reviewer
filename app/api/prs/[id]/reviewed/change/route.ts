import { NextRequest, NextResponse } from 'next/server';

import { getPRByUuid, type PullRequest } from '@/lib/database';
import { changeKey } from '@/lib/diff-changes';
import { isPRCommit } from '@/lib/git';
import { markChangeReviewed, unmarkChangesReviewed } from '@/lib/reviewed-changes';

type RouteParams = {
  params: Promise<{ id: string }>;
};

type ChangeTarget = { pr: PullRequest; filePath: string; scope: string | null; change: string };

// Reads and checks the body both methods take: `filePath`, `change` (the
// change's text, as DiffChange.text has it) and `commitSha`, the commit whose
// diff shows the change (the whole PR when omitted or null).
async function readTarget(
  req: NextRequest,
  params: RouteParams['params'],
): Promise<ChangeTarget | NextResponse> {
  const { id } = await params;
  const { filePath, commitSha, change } = await req.json();
  if (!filePath || typeof filePath !== 'string' || !change || typeof change !== 'string') {
    return NextResponse.json(
      { error: 'Missing required fields: filePath, change' },
      { status: 400 },
    );
  }
  const pr = getPRByUuid(id);
  if (!pr) {
    return NextResponse.json({ error: 'PR not found' }, { status: 404 });
  }
  const scope = typeof commitSha === 'string' && commitSha ? commitSha : null;
  if (scope && !isPRCommit(pr.repo_path, pr.base_commit, pr.head_commit, scope)) {
    return NextResponse.json({ error: 'Unknown commit for this PR' }, { status: 400 });
  }
  return { pr, filePath, scope, change };
}

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : 'Unknown error';
  return NextResponse.json({ error: message }, { status: 500 });
}

// POST /api/prs/[id]/reviewed/change - Mark one change in a file reviewed.
export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const target = await readTarget(req, params);
    if (target instanceof NextResponse) return target;
    const { pr, filePath, scope, change } = target;
    if (!markChangeReviewed(pr, filePath, scope, change)) {
      return NextResponse.json({ error: 'No such change in this file' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

// DELETE /api/prs/[id]/reviewed/change - Unmark one change in a file, along
// with a file mark that includes it (see unmarkChangesReviewed).
export async function DELETE(req: NextRequest, { params }: RouteParams) {
  try {
    const target = await readTarget(req, params);
    if (target instanceof NextResponse) return target;
    const { pr, filePath, scope, change } = target;
    unmarkChangesReviewed(pr, filePath, scope, new Set([changeKey(change)]));
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}
