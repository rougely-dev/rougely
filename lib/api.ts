import { OpportunityResponse, Product } from '@/data/products';

const BASE = '/api/opportunities';

export type LiveState = {
  status: 'idle' | 'loading' | 'success' | 'error';
  products: Product[];
  error: string | null;
  fetchedAt: string | null;
  totalSearchResults: number | null;
  wholesaleOfferCount: number;
  warnings: string[];
  keyword: string;
};

export const IDLE_STATE: LiveState = {
  status: 'idle',
  products: [],
  error: null,
  fetchedAt: null,
  totalSearchResults: null,
  wholesaleOfferCount: 0,
  warnings: [],
  keyword: '',
};

function apiUrl(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  return `${BASE}?${search.toString()}`;
}

export type BoardResponse = OpportunityResponse & {
  /** the seed keywords that have been scraped into the board so far */
  keywords?: string[];
  /** true while more keywords are still being added to the board */
  partial?: boolean;
  refreshing?: boolean;
  /** true when the board is empty because it is still being built */
  building?: boolean;
};

export async function fetchBoard(signal?: AbortSignal): Promise<BoardResponse> {
  const res = await fetch('/api/board', { signal });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(
      data?.error || `Live data request failed with status ${res.status}.`,
    );
  }
  return data as BoardResponse;
}

export async function fetchOpportunities(params: {
  keyword?: string;
  asins?: string[];
  urls?: string[];
  limit?: number;
  signal?: AbortSignal;
}): Promise<OpportunityResponse> {
  const res = await fetch(
    apiUrl({
      keyword: params.keyword,
      asins: params.asins?.join(','),
      urls: params.urls?.join(','),
      limit: params.limit,
    }),
    { signal: params.signal },
  );
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(
      data?.error || `Live data request failed with status ${res.status}.`,
    );
  }
  return data as OpportunityResponse;
}
