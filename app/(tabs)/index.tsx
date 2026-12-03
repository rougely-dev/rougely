import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  Pressable,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {
  Upload,
  SlidersHorizontal,
  X,
  Minus,
  Plus,
  RefreshCw,
  Radio,
} from 'lucide-react-native';
import { CATEGORIES, Product } from '@/data/products';
import { calculateRoi, SortKey, SORT_LABELS, compactNumber } from '@/lib/roi';
import { useApp } from '@/lib/store';
import type { Query } from '@/lib/store';
import { fetchOpportunities, fetchBoard } from '@/lib/api';
import { radius, space } from '@/constants/theme';
import { OpportunityCard } from '@/components/OpportunityCard';
import { Button, Card, EmptyState, SectionTitle } from '@/components/ui';
import { Hero } from '@/components/Hero';

const SUGGESTIONS = [
  'led strip lights',
  'pet slow feeder bowl',
  'self cleaning mop',
  'under sink mat',
  'dash cam 4k',
];

/** The keyword used to populate the dashboard on first load. */
const DEFAULT_KEYWORD = 'led strip lights';

/** How many opportunities the daily board shows. */
const BOARD_LIMIT = 30;

type Scored = { product: Product; roi: ReturnType<typeof calculateRoi> };

export default function DiscoverScreen() {
  const {
    colors,
    assumptions,
    filters,
    setFilters,
    sort,
    setSort,
    query,
    setQuery,
    mergeProducts,
  } = useApp();
  const { width } = useWindowDimensions();
  const isWide = width > 900;
  const [input, setInput] = useState(query.text);
  const [showFilters, setShowFilters] = useState(false);
  const [showWarnings, setShowWarnings] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [scored, setScored] = useState<Scored[]>([]);
  /** true when the landing page shows the daily board rather than a search */
  const [isBoard, setIsBoard] = useState(true);
  const [boardKeywords, setBoardKeywords] = useState<string[]>([]);
  /**
   * True while the server is putting the daily board together and there is
   * nothing to show yet. Without it the page looks broken, because an empty
   * list and a page that has not loaded look exactly the same.
   */
  const [boardBuilding, setBoardBuilding] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [totalResults, setTotalResults] = useState<number | null>(null);
  const [wholesaleCount, setWholesaleCount] = useState(0);
  /**
   * Set when a search finished without any results. The empty state then
   * explains what happened instead of showing the generic start screen,
   * which would look like the search had never been run.
   */
  const [emptySearch, setEmptySearch] = useState<string | null>(null);
  const requestId = useRef(0);
  const lastRequested = useRef('');

  /**
   * Amazon rate-limiting produces one message per failed request. The user
   * only needs the short summary up front, with the technical detail hidden
   * behind the "Details" toggle.
   */
  const summaryText = useMemo(() => {
    if (!warnings.length) return '';
    /**
     * While the board is still being built there is nothing to warn about
     * yet, because the list is empty rather than incomplete.
     */
    if (boardBuilding) return '';
    const throttled = warnings.filter((w) =>
      /rate-limit|Blocked by Amazon|temporarily rate-limited|rate limiting|is rate-limiting/i.test(
        w,
      ),
    ).length;
    if (throttled) {
      return `Amazon is rate-limiting some requests right now. The ${scored.length} opportunities below still use real live data, and the list refreshes automatically.`;
    }
    if (isBoard) {
      return `Some of the tracked niches could not be refreshed on this pass. The ${scored.length} picks below still use real live data, and the board refreshes again shortly.`;
    }
    return `${warnings.length} live field${warnings.length === 1 ? '' : 's'} could not be refreshed. The opportunities below still use real data.`;
  }, [warnings, scored.length, isBoard, boardBuilding]);

  const runSearch = useCallback(
    async (text: string, source: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const requestKey = `${source}:${trimmed}`;
      if (lastRequested.current === requestKey) return;
      lastRequested.current = requestKey;
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      setIsBoard(false);
      try {
        const asins =
          source === 'asin' || source === 'csv'
            ? extractAsins(trimmed)
            : undefined;
        /**
         * A pasted Amazon link may be a short link, which does not contain
         * the product ID. Those links are sent as links, so the server can
         * open them and find out which product they point at.
         */
        const urls =
          source === 'asin' && !asins?.length && isAmazonLink(trimmed)
            ? [trimmed]
            : undefined;
        if (source === 'asin' && !asins?.length && !urls?.length) {
          setError(
            'That does not look like an Amazon link or a product ID. Paste a full Amazon product link, or type the 10 character ASIN.',
          );
          setScored([]);
          return;
        }
        const response = await fetchOpportunities({
          keyword: asins?.length || urls?.length ? '' : trimmed,
          asins,
          urls,
          limit: 12,
        });
        if (id !== requestId.current) return;
        const next: Scored[] = response.opportunities.map((product) => ({
          product,
          roi: calculateRoi(product, assumptions),
        }));
        setScored(next);
        mergeProducts(response.opportunities);
        /**
         * A search that found nothing needs to say so. Without this the
         * empty state would look like the search never ran.
         */
        setEmptySearch(
          next.length
            ? null
            : source === 'asin' || source === 'csv'
              ? 'No live data came back for that product. Check the ASIN or link, and try again in a moment.'
              : 'No live listings came back for that search. Try a different keyword, or try again in a moment.',
        );
        /**
         * Amazon rate-limiting produces one message per failed request, which
         * floods the screen. Only the summary lines are shown, and the
         * technical detail stays behind a "Details" toggle.
         */
        const all = response.errors ?? [];
        setWarnings(all);
        setRefreshing(Boolean(response.refreshing));
        setFetchedAt(response.fetchedAt ?? null);
        setTotalResults(response.totalSearchResults ?? null);
        setWholesaleCount(response.wholesaleOfferCount ?? 0);
        /**
         * The service serves the previous successful scrape instantly and
         * refreshes in the background. Fetch again shortly afterwards to
         * pick up the fresher data.
         */
        if (response.refreshing) {
          setTimeout(() => {
            lastRequested.current = '';
            runSearch(trimmed, source);
          }, 25000);
        }
      } catch (e) {
        if (id !== requestId.current) return;
        setError(
          e instanceof Error
            ? e.message
            : 'Could not reach the live data service.',
        );
        setScored([]);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [assumptions, mergeProducts],
  );

  /**
   * Loads the daily board.
   *
   * The board is the canonical list of what is hot right now, built on the
   * server from several seed keywords and cached there, so every visitor
   * sees the same snapshot instead of running their own scrape.
   */
  const loadBoard = useCallback(
    async () => {
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      try {
        const response = await fetchBoard();
        if (id !== requestId.current) return;
        const next: Scored[] = response.opportunities.map((product) => ({
          product,
          roi: calculateRoi(product, assumptions),
        }));
        setScored(next);
        mergeProducts(response.opportunities);
        setEmptySearch(null);
        setWarnings(response.errors ?? []);
        setRefreshing(Boolean(response.refreshing) || Boolean(response.partial));
        setFetchedAt(response.fetchedAt ?? null);
        setTotalResults(response.totalSearchResults ?? null);
        setWholesaleCount(response.wholesaleOfferCount ?? 0);
        setBoardKeywords(response.keywords ?? []);
        setIsBoard(true);
        /**
         * When the server has nothing to show yet, the board is still being
         * built from live scrapes. The page says so instead of showing an
         * empty list, and keeps checking until the first niche lands.
         */
        const empty = next.length === 0;
        setBoardBuilding(empty && Boolean(response.building ?? response.partial));
        if (empty && (response.building ?? response.partial)) {
          setTimeout(() => {
            lastRequested.current = '';
            void loadBoard();
          }, 8000);
        }
        /**
         * The board publishes itself keyword by keyword, so a later request
         * picks up the niches that were still being scraped.
         */
        if (response.partial) {
          setTimeout(() => {
            lastRequested.current = '';
            void loadBoard();
          }, 15000);
        }
      } catch (e) {
        if (id !== requestId.current) return;
        setError(
          e instanceof Error
            ? e.message
            : 'Could not reach the live data service.',
        );
        setScored([]);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [assumptions, mergeProducts],
  );

  const handleSearch = useCallback(
    (text: string, source: Query['source']) => {
      setInput(text);
      setQuery({ text, source });
      if (text.trim()) {
        lastRequested.current = '';
        setEmptySearch(null);
        runSearch(text, source);
      } else {
        requestId.current += 1;
        setScored([]);
        setError(null);
        setWarnings([]);
        setEmptySearch(null);
        /** Clearing the search returns the landing page to the daily board. */
        void loadBoard();
      }
    },
    [runSearch, setQuery, loadBoard],
  );

  useEffect(() => {
    if (!query.text.trim()) return;
    if (lastRequested.current === `${query.source}:${query.text.trim()}`) return;
    runSearch(query.text, query.source);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.text]);

  /**
   * Load the daily board straight away so the landing page is never empty on
   * arrival. The board is cached on the server, so a repeat visit is instant.
   */
  useEffect(() => {
    if (lastRequested.current) return;
    void loadBoard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = useMemo(() => {
    const filtered = scored.filter(({ product, roi }) => {
      /**
       * A minimum ROI of zero means "no minimum". Listings that lose money
       * are still shown, because hiding them by default would quietly shrink
       * the results and hide the truth about what is not worth selling.
       */
      if (filters.minRoi > 0 && roi.roiPct < filters.minRoi) return false;
      if (roi.competitionScore > filters.maxCompetitionScore) return false;
      if (filters.category && product.category !== filters.category) return false;
      if (product.amazonPrice < filters.minPrice) return false;
      if (product.amazonPrice > filters.maxPrice) return false;
      if (filters.onlyRising && product.momentum !== 'Rising') return false;
      return true;
    });

    const sorted = [...filtered];
    switch (sort) {
      case 'roi':
        /** Highest ROI first, with products that have no supplier quote last. */
        sorted.sort((a, b) => {
          const aQuote = a.product.wholesaleMatched ? 1 : 0;
          const bQuote = b.product.wholesaleMatched ? 1 : 0;
          if (aQuote !== bQuote) return bQuote - aQuote;
          return b.roi.roiPct - a.roi.roiPct;
        });
        break;
      case 'volume':
        sorted.sort((a, b) => b.product.monthlySales - a.product.monthlySales);
        break;
      case 'competition':
        sorted.sort((a, b) => a.roi.competitionScore - b.roi.competitionScore);
        break;
      case 'growth':
        sorted.sort((a, b) => b.product.salesGrowth - a.product.salesGrowth);
        break;
      case 'profit':
        sorted.sort((a, b) => b.roi.monthlyProfit - a.roi.monthlyProfit);
        break;
    }
    /**
     * The daily board shows the best thirty opportunities. The board itself
     * holds more than that, so the cut is made here, where the ROI is
     * already known and the user's cost assumptions are applied.
     */
    return isBoard ? sorted.slice(0, BOARD_LIMIT) : sorted;
  }, [scored, filters, sort, isBoard]);

  /**
   * Live numbers for the hero.
   *
   * Every value here comes from the real data that is already on screen, so
   * the hero never claims anything the list cannot back up.
   */
  const heroStats = useMemo(() => {
    const quoted = scored.filter((s) => s.product.wholesaleMatched);
    const best = quoted.length
      ? Math.max(...quoted.map((s) => s.roi.roiPct))
      : 0;
    const units = scored.reduce((sum, s) => sum + s.product.monthlySales, 0);
    return [
      {
        label: isBoard ? 'HOT ITEMS' : 'OPPORTUNITIES',
        value: String(visible.length),
      },
      {
        label: 'WITH A QUOTE',
        value: `${quoted.length}/${scored.length}`,
        tone: colors.accentText,
      },
      {
        label: 'BEST ROI',
        value: quoted.length ? `${Math.round(best)}%` : 'n/a',
        tone: colors.warnText,
      },      {
        label: 'UNITS / MONTH',
        value: compactNumber(units),
      },
    ];
  }, [scored, visible.length, isBoard, colors]);

  const detectSource = (text: string): Query['source'] => {
    const t = text.trim();
    if (isAsinToken(t)) return 'asin';
    /** Any pasted Amazon link or list of ASINs is an ASIN search. */
    if (extractAsins(t).length) return 'asin';
    /** A short Amazon link does not contain the product ID. */
    if (isAmazonLink(t)) return 'asin';
    if (CATEGORIES.some((c) => c.toLowerCase() === t.toLowerCase()))
      return 'category';
    return 'keyword';
  };

  const resetFilters = () =>
    setFilters({
      minRoi: 0,
      maxCompetitionScore: 100,
      category: null,
      minPrice: 0,
      maxPrice: 1000,
      onlyRising: false,
    });

  const importCsv = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['text/csv', 'text/comma-separated-values', '*/*'],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.length) return;
    try {
      const file = res.assets[0];
      const text = await fetch(file.uri).then((r) => r.text());
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      const asins = lines
        .flatMap((l) => l.split(/[,\t;]/))
        .map((l) => l.trim().replace(/"/g, '').toUpperCase())
        .filter((l) => /^[A-Z0-9]{10}$/.test(l))
        .slice(0, 20);
      if (!asins.length) {
        setImportNote(
          'No ASINs found in that file. Put one ASIN per row in the first column.',
        );
        return;
      }
      setImportNote(`Scanning ${asins.length} ASINs from ${file.name}…`);
      await runSearch(asins.join(','), 'csv');
      setImportNote(
        `Analysed ${asins.length} ASINs from ${file.name} against live Amazon data.`,
      );
    } catch {
      setImportNote(
        'Could not read that file. Try a plain .csv with ASINs in the first column.',
      );
    }
  };

  const renderHeader = (
    <View style={{ gap: space.lg }}>
      <Hero
        title={
          isBoard
            ? 'Roguely Picks'
            : 'Find high-ROI products gaining sales momentum'
        }
        body={
          isBoard
            ? 'Live Amazon demand signals from every tracked niche, matched against real Chinese wholesale quotes and ranked by true landed-cost ROI. The same list for everyone, refreshed throughout the day.'
            : 'Live Amazon demand signals matched against real Chinese wholesale quotes. Every score recalculates instantly when you tweak your cost assumptions.'
        }
        input={input}
        onInputChange={setInput}
        onSubmit={() => handleSearch(input, detectSource(input))}
        suggestions={SUGGESTIONS}
        onSuggestion={(s) => handleSearch(s, 'keyword')}
        badge={isBoard ? 'LIVE BOARD' : undefined}
        stats={heroStats}
      />

      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        <Button
          label="Upload product list (CSV)"
          variant="outline"
          icon={<Upload size={14} color={colors.text} />}
          onPress={importCsv}
        />
        <Button
          label="Show filters"
          variant="outline"
          icon={<SlidersHorizontal size={14} color={colors.text} />}
          onPress={() => setShowFilters((s) => !s)}
        />
        <Button label="Reset filters" variant="ghost" onPress={resetFilters} />
        {isBoard ? (
          <Button
            label="Refresh board"
            variant="outline"
            icon={<RefreshCw size={14} color={colors.text} />}
            onPress={() => {
              lastRequested.current = '';
              void loadBoard();
            }}
          />
        ) : null}
        {query.text ? (
          <Button
            label="Refresh"
            variant="outline"
            icon={<RefreshCw size={14} color={colors.text} />}
            onPress={() => {
              lastRequested.current = '';
              runSearch(query.text, query.source);
            }}
          />
        ) : null}
        {!isBoard ? (
          <Button
            label="Back to Roguely Picks"
            variant="ghost"
            onPress={() => {
              setInput('');
              setQuery({ text: '', source: 'none' });
              lastRequested.current = '';
              void loadBoard();
            }}
          />
        ) : null}
      </View>

      {importNote ? (
        <Text style={{ color: colors.goodText, fontSize: 12, fontWeight: '600' }}>
          {importNote}
        </Text>
      ) : null}

      {showFilters ? (
        <Card style={{ gap: space.md }}>
          <SectionTitle
            title="Filters & assumptions"
            subtitle="These values feed the ROI maths on every card."
            right={
              <Pressable onPress={() => setShowFilters(false)}>
                <X size={18} color={colors.textMuted} />
              </Pressable>
            }
          />
          <Stepper
            label="Minimum ROI % (0 = show all)"
            value={filters.minRoi}
            step={10}
            min={0}
            max={300}
            suffix="%"
            onChange={(v) => setFilters({ minRoi: v })}
          />
          <Stepper
            label="Max competition score"
            value={filters.maxCompetitionScore}
            step={5}
            min={0}
            max={100}
            onChange={(v) => setFilters({ maxCompetitionScore: v })}
          />
          <Stepper
            label="Max Amazon price"
            value={filters.maxPrice}
            step={25}
            min={5}
            max={1000}
            prefix="$"
            onChange={(v) => setFilters({ maxPrice: v })}
          />
          <View style={{ gap: 6 }}>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
              CATEGORY
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
            >
              <Pressable
                onPress={() => setFilters({ category: null })}
                style={[
                  styles.chip,
                  {
                    backgroundColor: filters.category
                      ? colors.surfaceAlt
                      : colors.accentFill,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: filters.category ? colors.textMuted : colors.onAccent,
                  }}
                >
                  All
                </Text>
              </Pressable>
              {CATEGORIES.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setFilters({ category: c })}
                  style={[
                    styles.chip,
                    {
                      backgroundColor:
                        filters.category === c
                          ? colors.accentFill
                          : colors.surfaceAlt,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: filters.category === c ? colors.onAccent : colors.textMuted,
                    }}
                  >
                    {c}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
          <Pressable
            onPress={() => setFilters({ onlyRising: !filters.onlyRising })}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
          >
            <View
              style={[
                styles.checkbox,
                {
                  borderColor: colors.border,
                  backgroundColor: filters.onlyRising
                    ? colors.accentFill
                    : 'transparent',
                },
              ]}
            >
              {filters.onlyRising ? (
                <Text style={{ color: colors.onAccent, fontSize: 11, fontWeight: '900' }}>
                  ✓
                </Text>
              ) : null}
            </View>
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>
              Only show products with rising momentum
            </Text>
          </Pressable>
        </Card>
      ) : null}

      {loading ? (
        <Card style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <ActivityIndicator color={colors.accentText} />
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>
              Pulling live Amazon and supplier data…
            </Text>
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>
            Scraping search results, product pages and wholesale quotes. This
            usually takes a few seconds.
          </Text>
          <View style={{ gap: space.sm }}>
            {[0, 1, 2].map((i) => (
              <View
                key={i}
                style={[
                  styles.skeleton,
                  { backgroundColor: colors.surfaceAlt },
                ]}
              />
            ))}
          </View>
        </Card>
      ) : null}

      {error ? (
        <Card style={{ gap: space.md, borderColor: colors.badText }}>
          <Text style={{ color: colors.badText, fontWeight: '800', fontSize: 15 }}>
            Live data request failed
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 19 }}>
            {error}
          </Text>
          <Button
            label="Try again"
            variant="outline"
            onPress={() => {
              lastRequested.current = '';
              runSearch(query.text, query.source);
            }}
          />
        </Card>
      ) : null}

      {warnings.length && !boardBuilding ? (
        <Card style={{ gap: 8, borderColor: colors.warnText }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <Text
              style={{
                color: colors.warnText,
                fontWeight: '700',
                fontSize: 13,
                lineHeight: 19,
                flex: 1,
              }}
            >
              {summaryText}
            </Text>
            <Pressable
              onPress={() => setShowWarnings((v) => !v)}
              hitSlop={8}
              accessibilityRole="button"
            >
              <Text
                style={{
                  color: colors.accentText,
                  fontWeight: '600',
                  fontSize: 12,
                }}
              >
                {showWarnings ? 'Hide' : 'Details'}
              </Text>
            </Pressable>
          </View>
          {showWarnings
            ? warnings.map((w) => (
                <Text
                  key={w}
                  style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18 }}
                >
                  {w}
                </Text>
              ))
            : null}
        </Card>
      ) : null}

      {scored.length ? (
        <View style={{ gap: space.sm }}>
          <SectionTitle
            title={
              isBoard
                ? `Roguely Picks · ${visible.length} hot items`
                : `${visible.length} opportunit${
                    visible.length === 1 ? 'y' : 'ies'
                  } ranked`
            }
            subtitle={
              isBoard
                ? boardKeywords.length
                  ? `Live data across ${boardKeywords.length} niche${
                      boardKeywords.length === 1 ? '' : 's'
                    }: ${boardKeywords.join(', ')}. Ranked by ${
                      SORT_LABELS[sort].toLowerCase()
                    }.`
                  : 'Live Amazon results with matched wholesale quotes, ranked by '
                    + SORT_LABELS[sort].toLowerCase() +
                    '.'
                : totalResults
                  ? `From ${totalResults.toLocaleString()} live Amazon results${
                      wholesaleCount
                        ? ` and ${wholesaleCount} wholesale quotes`
                        : ''
                    }. Ranked by ${SORT_LABELS[sort].toLowerCase()}.`
                  : 'Live Amazon results with matched wholesale quotes, ranked by '
                      + SORT_LABELS[sort].toLowerCase() +
                      '.'
            }
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Radio size={13} color={colors.goodText} />
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    color: colors.goodText,
                  }}
                >
                  {refreshing ? 'UPDATING' : 'LIVE'}
                </Text>
              </View>
            }
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}
          >
            {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
              <Pressable
                key={k}
                onPress={() => setSort(k)}
                style={[
                  styles.chip,
                  {
                    backgroundColor:
                      sort === k ? colors.text : colors.surfaceAlt,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: sort === k ? colors.surface : colors.textMuted,
                  }}
                >
                  {SORT_LABELS[k]}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={visible}
        keyExtractor={(item) => item.product.id}
        numColumns={isWide ? 2 : 1}
        columnWrapperStyle={isWide ? { gap: space.lg } : undefined}
        contentContainerStyle={{
          padding: space.lg,
          gap: space.lg,
          maxWidth: 1400,
          width: '100%',
          alignSelf: 'center',
        }}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={
          loading || error ? null : boardBuilding ? (
            /**
             * The board is being built from live scrapes. Showing an empty
             * list here would look like the site had nothing, so it says what
             * is happening instead.
             */
            <Card style={{ gap: space.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <ActivityIndicator color={colors.accentText} />
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>
                  Building today&rsquo;s board…
                </Text>
              </View>
              <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 19 }}>
                The list is built from live Amazon pages and live supplier
                quotes, which takes a minute or two. It appears as soon as the
                first niche has been scraped, and keeps filling up after that.
              </Text>
              <View style={{ gap: space.sm }}>
                {[0, 1, 2].map((i) => (
                  <View
                    key={i}
                    style={[
                      styles.skeleton,
                      { backgroundColor: colors.surfaceAlt },
                    ]}
                  />
                ))}
              </View>
            </Card>
          ) : scored.length ? (
            <EmptyState
              title="No products match these filters"
              body="Loosen the minimum ROI or competition threshold, or try a different keyword."
              action={
                <Button
                  label="Clear filters"
                  variant="outline"
                  onPress={resetFilters}
                />
              }
            />
          ) : emptySearch ? (
            /**
             * The search ran and came back with nothing. Saying so is much
             * clearer than showing the start screen, which would look like
             * the search never happened.
             */
            <EmptyState
              title="No live data came back"
              body={emptySearch}
              action={
                <Button
                  label="Try again"
                  variant="primary"
                  onPress={() => {
                    lastRequested.current = '';
                    runSearch(query.text, query.source);
                  }}
                />
              }
            />
          ) : (
            <EmptyState
              title="Start with a live search"
              body="Enter a product keyword like “led strip lights”, paste an Amazon ASIN, or upload a CSV of ASINs. Rougely pulls the live Amazon ranking and real supplier quotes for you."
              action={
                <Button
                  label="Search led strip lights"
                  variant="primary"
                  onPress={() => handleSearch('led strip lights', 'keyword')}
                />
              }
            />
          )
        }
        renderItem={({ item, index }) => (
          <View style={isWide ? { flex: 1 } : undefined}>
            <OpportunityCard
              product={item.product}
              roi={item.roi}
              rank={index + 1}
            />
          </View>
        )}
      />
    </View>
  );
}

/**
 * True when a token looks like an Amazon product ID.
 *
 * A real product ID is ten letters and digits and always contains at least
 * one digit. That check keeps ordinary ten letter words such as
 * "waterproof" and "blackberry" from being mistaken for a product ID.
 */
function isAsinToken(token: string) {
  const value = token.trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(value)) return false;
  return /\d/.test(value);
}

/**
 * Pulls Amazon product IDs out of pasted text.
 *
 * The text can be a plain ASIN, an Amazon link in any of the URL shapes
 * Amazon uses, a short list of ASINs, or a line from a CSV. The ID is read
 * from the link path rather than from one fixed URL pattern, because
 * Amazon serves the same product under several different paths.
 */
function extractAsins(text: string): string[] {
  const found: string[] = [];
  const add = (value?: string | null) => {
    if (!value) return;
    const asin = value.trim().toUpperCase();
    if (!isAsinToken(asin)) return;
    if (!found.includes(asin)) found.push(asin);
  };

  /** Amazon product links, in every URL shape they use. */
  const urlPattern =
    /(?:amazon\.[a-z.]{2,10}|amzn\.[a-z.]{2,10})\/[^?\s]*?\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})/gi;
  for (const match of text.matchAll(urlPattern)) add(match[1]);

  /** Links where the product ID sits in a query parameter instead. */
  const queryPattern = /[?&](?:asin|ref|item)=([A-Z0-9]{10})/gi;
  for (const match of text.matchAll(queryPattern)) add(match[1]);

  /**
   * Plain product IDs, separated by commas, spaces or newlines.
   *
   * A product ID is read in either case, because people type them in
   * lowercase too. Words that happen to be ten characters long are filtered
   * out by the digit check, so "waterproof" stays a keyword.
   */
  for (const match of text.matchAll(/[A-Za-z0-9]{10}/g)) {
    const start = match.index ?? 0;
    const before = text[start - 1] ?? '';
    const after = text[start + match[0].length] ?? '';
    if (/[A-Za-z0-9]/.test(before) || /[A-Za-z0-9]/.test(after)) continue;
    add(match[0]);
  }

  return found;
}

/**
 * True when the text is an Amazon link, even when no product ID could be
 * read from it. A short link needs to be opened on Amazon first.
 */
function isAmazonLink(text: string) {
  return /(?:amazon\.[a-z.]{2,10}|amzn\.[a-z.]{2,10})\//i.test(text);
}

function Stepper({
  label,
  value,
  step,
  min,
  max,
  onChange,
  prefix,
  suffix,
}: {
  label: string;
  value: number;
  step: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  prefix?: string;
  suffix?: string;
}) {
  const { colors } = useApp();
  const pct = (value - min) / (max - min || 1);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <Text
          style={{
            fontSize: 11,
            fontWeight: '700',
            letterSpacing: 0.4,
            color: colors.textMuted,
          }}
        >
          {label.toUpperCase()}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
            {prefix ?? ''}
            {value}
            {suffix ?? ''}
          </Text>
          <Pressable
            onPress={() => onChange(clamp(value - step))}
            style={[styles.stepBtn, { borderColor: colors.border }]}
          >
            <Minus size={14} color={colors.textMuted} />
          </Pressable>
          <Pressable
            onPress={() => onChange(clamp(value + step))}
            style={[styles.stepBtn, { borderColor: colors.border }]}
          >
            <Plus size={14} color={colors.textMuted} />
          </Pressable>
        </View>
      </View>
      <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
        <View
          style={[
            styles.fill,
            {
              width: `${Math.max(0, Math.min(1, pct)) * 100}%`,
              backgroundColor: colors.accentFill,
            },
          ]}
        />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 10, color: colors.textMuted }}>
          {prefix ?? ''}
          {min}
          {suffix ?? ''}
        </Text>
        <Text style={{ fontSize: 10, color: colors.textMuted }}>
          {prefix ?? ''}
          {max}
          {suffix ?? ''}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  inputLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%' },
  skeleton: { height: 76, borderRadius: radius.md },
});
