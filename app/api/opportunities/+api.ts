import { proxyOpportunities } from '@/server/proxy';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = new URLSearchParams();
  for (const key of ['keyword', 'asins', 'limit']) {
    const value = url.searchParams.get(key);
    if (value) query.set(key, value);
  }
  if (!query.get('keyword') && !query.get('asins')) {
    return Response.json(
      { error: 'Provide a keyword or asins parameter.' },
      { status: 400 },
    );
  }
  try {
    return await proxyOpportunities(query);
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
