import { NextResponse } from 'next/server';

import { listRepoPaths } from '@/lib/database';
import { groupRepoPathsByProjectCached } from '@/lib/projects';

// GET /api/projects - The projects the PRs belong to, for the PR list's
// project filter.
export async function GET() {
  try {
    const projects = groupRepoPathsByProjectCached(listRepoPaths()).map(({ path, name }) => ({
      path,
      name,
    }));
    return NextResponse.json({ projects });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
