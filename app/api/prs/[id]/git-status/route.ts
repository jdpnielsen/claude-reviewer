import { NextRequest, NextResponse } from 'next/server';

import { getPRByUuid } from '@/lib/database';
import { getPRGitStatus } from '@/lib/pr-git-status';

type RouteParams = {
  params: Promise<{ id: string }>;
};

// GET /api/prs/[id]/git-status - The PR's commit count and push status, which
// the PR list requests for each row once it is near the visible area, after
// the list itself has loaded.
export async function GET(_req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const pr = getPRByUuid(id);
    if (!pr) {
      return NextResponse.json({ error: 'PR not found' }, { status: 404 });
    }
    return NextResponse.json(await getPRGitStatus(pr));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
