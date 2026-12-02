import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useCallback,
} from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Assumptions,
  DEFAULT_ASSUMPTIONS,
  Filters,
  DEFAULT_FILTERS,
  SortKey,
} from '@/lib/roi';
import { ThemeMode, ThemeColors, lightColors, darkColors } from '@/constants/theme';
import { Product } from '@/data/products';

const STORAGE_KEY = 'rougely.state.v1';
const CATALOG_KEY = 'rougely.catalog.v1';
const MAX_CATALOG = 250;

export type Query = {
  text: string;
  source: 'none' | 'keyword' | 'category' | 'asin' | 'csv';
};

type AppState = {
  ready: boolean;
  mode: ThemeMode;
  toggleTheme: () => void;
  colors: ThemeColors;
  assumptions: Assumptions;
  setAssumptions: (patch: Partial<Assumptions>) => void;
  resetAssumptions: () => void;
  filters: Filters;
  setFilters: (patch: Partial<Filters>) => void;
  resetFilters: () => void;
  sort: SortKey;
  setSort: (s: SortKey) => void;
  saved: string[];
  toggleSaved: (id: string) => void;
  compare: string[];
  toggleCompare: (id: string) => void;
  clearCompare: () => void;
  query: Query;
  setQuery: (q: Query) => void;
  onboardingSeen: boolean;
  completeOnboarding: () => void;
  /** live product catalogue keyed by id, populated from live scrapes */
  catalog: Record<string, Product>;
  mergeProducts: (products: Product[]) => void;
  getProduct: (id: string) => Product | undefined;
};

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<ThemeMode>('dark');
  const [assumptions, setAssumptionsState] = useState<Assumptions>(
    DEFAULT_ASSUMPTIONS,
  );
  const [filters, setFiltersState] = useState<Filters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<SortKey>('roi');
  const [saved, setSaved] = useState<string[]>([]);
  const [compare, setCompare] = useState<string[]>([]);
  const [query, setQuery] = useState<Query>({ text: '', source: 'none' });
  const [onboardingSeen, setOnboardingSeen] = useState(false);
  const [catalog, setCatalog] = useState<Record<string, Product>>({});

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(CATALOG_KEY)
      .then((raw) => {
        if (cancelled || !raw) return;
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            setCatalog(parsed as Record<string, Product>);
          }
        } catch {
          // ignore malformed cache
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready || !Object.keys(catalog).length) return;
    AsyncStorage.setItem(CATALOG_KEY, JSON.stringify(catalog)).catch(
      () => undefined,
    );
  }, [ready, catalog]);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (cancelled) return;
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed.mode) setMode(parsed.mode);
            if (parsed.assumptions)
              setAssumptionsState({ ...DEFAULT_ASSUMPTIONS, ...parsed.assumptions });
            if (parsed.filters) setFiltersState({ ...DEFAULT_FILTERS, ...parsed.filters });
            if (parsed.sort) setSort(parsed.sort);
            if (Array.isArray(parsed.saved)) setSaved(parsed.saved);
            if (Array.isArray(parsed.compare)) setCompare(parsed.compare);
            if (parsed.onboardingSeen) setOnboardingSeen(true);
          } catch {
            // ignore malformed cache
          }
        } else {
          setMode(system === 'light' ? 'light' : 'dark');
        }
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [system]);

  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        mode,
        assumptions,
        filters,
        sort,
        saved,
        compare,
        onboardingSeen,
      }),
    ).catch(() => undefined);
  }, [
    ready,
    mode,
    assumptions,
    filters,
    sort,
    saved,
    compare,
    onboardingSeen,
  ]);

  const colors = useMemo(
    () => (mode === 'dark' ? darkColors : lightColors),
    [mode],
  );

  const setAssumptions = useCallback((patch: Partial<Assumptions>) => {
    setAssumptionsState((prev) => ({ ...prev, ...patch }));
  }, []);

  const setFilters = useCallback((patch: Partial<Filters>) => {
    setFiltersState((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleSaved = useCallback((id: string) => {
    setSaved((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }, []);

  const toggleCompare = useCallback((id: string) => {
    setCompare((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= 4
          ? prev
          : [...prev, id],
    );
  }, []);

  const mergeProducts = useCallback((products: Product[]) => {
    if (!products.length) return;
    setCatalog((prev) => {
      const next = { ...prev };
      for (const product of products) next[product.id] = product;
      const entries = Object.entries(next);
      if (entries.length > MAX_CATALOG) {
        entries.sort((a, b) =>
          b[1].sources.fetchedAt.localeCompare(a[1].sources.fetchedAt),
        );
        return Object.fromEntries(entries.slice(0, MAX_CATALOG));
      }
      return next;
    });
  }, []);

  const getProduct = useCallback(
    (id: string) => catalog[id],
    [catalog],
  );

  const value: AppState = {
    ready,
    mode,
    toggleTheme: () => setMode((m) => (m === 'dark' ? 'light' : 'dark')),
    colors,
    assumptions,
    setAssumptions,
    resetAssumptions: () => setAssumptionsState(DEFAULT_ASSUMPTIONS),
    filters,
    setFilters,
    resetFilters: () => setFiltersState(DEFAULT_FILTERS),
    sort,
    setSort,
    saved,
    toggleSaved,
    compare,
    toggleCompare,
    clearCompare: () => setCompare([]),
    query,
    setQuery,
    onboardingSeen,
    completeOnboarding: () => setOnboardingSeen(true),
    catalog,
    mergeProducts,
    getProduct,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
