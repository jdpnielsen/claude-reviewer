import { NextRequest, NextResponse } from 'next/server';

import { getPRByUuid } from '@/lib/database';
import { getPRDataVersion } from '@/lib/pr-data-version';

type RouteParams = {
  params: Promise<{ id: string }>;
};

// GET /api/prs/[id]/version - The hash of the database rows GET /api/prs/[id]
// reads (see getPRDataVersion), which the PR page polls.
export async function GET(_req: NextRequest, { params }: RouteParams) {
  const { id } = await params;
  const pr = getPRByUuid(id);
  if (!pr) {
    return NextResponse.json({ error: 'PR not found' }, { status: 404 });
  }
  return NextResponse.json({ version: getPRDataVersion(pr) });
}
