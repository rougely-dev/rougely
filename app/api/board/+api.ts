import { proxyBoard } from '@/server/proxy';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return await proxyBoard();
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : 'Failed to fetch live data.',
        opportunities: [],
        fetchedAt: new Date().toISOString(),
      },
      { status: 502 },
    );
  }
}
