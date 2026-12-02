import React, { useMemo, useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ScrollView,
  FlatList,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {
  Search,
  Upload,
  SlidersHorizontal,
  X,
  Sparkles,
  Minus,
  Plus,
} from 'lucide-react-native';
import { PRODUCTS, CATEGORIES } from '@/data/products';
import { calculateRoi, SortKey, SORT_LABELS } from '@/lib/roi';
import { useApp } from '@/lib/store';
import { radius, space, palette } from '@/constants/theme';
import { OpportunityCard } from '@/components/OpportunityCard';
import { Button, Card, EmptyState, SectionTitle } from '@/components/ui';

export default function ScoutScreen() {
  const { colors, assumptions, filters, setFilters, sort, setSort, query, setQuery } =
    useApp();
  const { width } = useWindowDimensions();
  const isWide = width > 900;
  const [showFilters, setShowFilters] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);

  const results = useMemo(() => {
    const scored = PRODUCTS.map((p) => ({
      product: p,
      roi: calculateRoi(p, assumptions),
    }));

    const q = query.text.trim().toLowerCase();
    let filtered = scored;
    if (q) {
      filtered = filtered.filter(({ product }) => {
        if (query.source === 'category') {
          return product.category.toLowerCase() === q;
        }
        return (
          product.asin.toLowerCase().includes(q) ||
          product.title.toLowerCase().includes(q) ||
          product.brand.toLowerCase().includes(q) ||
          product.category.toLowerCase().includes(q) ||
          product.tags.some((t) => t.includes(q))
        );
      });
    }

    filtered = filtered.filter(({ product, roi }) => {
      if (roi.roiPct < filters.minRoi) return false;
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
        sorted.sort((a, b) => b.roi.roiPct - a.roi.roiPct);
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
    return sorted;
  }, [assumptions, filters, query, sort]);

  const handleSearch = useCallback(
    (
      text: string,
      source: 'keyword' | 'category' | 'asin' | 'csv' | 'none',
    ) => {
      setQuery({ text, source });
    },
    [setQuery],
  );

  const detectSource = (text: string) => {
    const t = text.trim();
    if (/^B0[A-Z0-9]{8}$/i.test(t)) return 'asin' as const;
    if (/amazon\.(com|co\.[a-z]{2,4})\/(dp|gp\/product)\//i.test(t))
      return 'asin' as const;
    if (CATEGORIES.some((c) => c.toLowerCase() === t.toLowerCase()))
      return 'category' as const;
    return 'keyword' as const;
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
        .map((l) => l.split(',')[0]?.trim().replace(/"/g, ''))
        .filter((l) => !!l && l.length > 3)
        .slice(0, 50);
      const matched = asins.filter((a) =>
        PRODUCTS.some((p) => p.asin.toLowerCase() === a.toLowerCase()),
      );
      setImportNote(
        `Imported ${asins.length} rows from ${file.name} — ${matched.length} matched live opportunities.`,
      );
      if (matched.length) handleSearch(matched[0], 'csv');
    } catch {
      setImportNote(
        'Could not read that file. Try a plain .csv with ASINs in the first column.',
      );
    }
  };

  const renderHeader = (
    <View style={{ gap: space.lg }}>
      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Sparkles size={18} color={palette.accent} />
          <Text style={[styles.heroTitle, { color: colors.text }]}>
            Find high-ROI products gaining sales momentum
          </Text>
        </View>
        <Text style={[styles.heroBody, { color: colors.textMuted }]}>
          Cross-reference Amazon demand signals with Alibaba / 1688 wholesale
          pricing. Every score recalculates instantly when you tweak your cost
          assumptions.
        </Text>

        <View style={{ gap: space.sm }}>
          <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
            SEARCH KEYWORD, CATEGORY, OR PASTE AN ASIN / AMAZON URL
          </Text>
          <View
            style={[
              styles.searchRow,
              { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
            ]}
          >
            <Search size={16} color={colors.textMuted} />
            <TextInput
              value={query.text}
              onChangeText={(t) => handleSearch(t, detectSource(t))}
              placeholder="led strip lights  ·  B0CT7V8X2K  ·  amazon.com/dp/..."
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.text }]}
              autoCorrect={false}
            />
            {query.text ? (
              <Pressable onPress={() => handleSearch('', 'none')}>
                <X size={16} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {['Home & Kitchen', 'Pet Supplies', 'Kitchen Gadgets', 'Beauty & Health'].map(
              (c) => (
                <Pressable
                  key={c}
                  onPress={() => handleSearch(c, 'category')}
                  style={[
                    styles.chip,
                    {
                      backgroundColor:
                        query.text === c ? palette.accent : colors.surfaceAlt,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: query.text === c ? '#fff' : colors.textMuted,
                    }}
                  >
                    {c}
                  </Text>
                </Pressable>
              ),
            )}
          </View>
        </View>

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
        </View>

        {importNote ? (
          <Text style={{ color: palette.green, fontSize: 12, fontWeight: '600' }}>
            {importNote}
          </Text>
        ) : null}
      </Card>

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
            label="Minimum ROI %"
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
            step={5}
            min={5}
            max={150}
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
                      : palette.accent,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: filters.category ? colors.textMuted : '#fff',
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
                        filters.category === c ? palette.accent : colors.surfaceAlt,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: filters.category === c ? '#fff' : colors.textMuted,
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
                    ? palette.accent
                    : 'transparent',
                },
              ]}
            >
              {filters.onlyRising ? (
                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>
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

      <View style={{ gap: space.sm }}>
        <SectionTitle
          title={`${results.length} opportunit${results.length === 1 ? 'y' : 'ies'} ranked`}
          subtitle="Gold / silver / bronze marks the top three by your current sort."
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
                { backgroundColor: sort === k ? colors.text : colors.surfaceAlt },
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
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={results}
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
          <EmptyState
            title="No products match these filters"
            body="Loosen the minimum ROI or competition threshold, or search for a different keyword. Switching the sort order also reveals more of the sample catalogue."
            action={<Button label="Clear filters" variant="outline" onPress={resetFilters} />}
          />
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
        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.4, color: colors.textMuted }}>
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
            { width: `${Math.max(0, Math.min(1, pct)) * 100}%`, backgroundColor: palette.accent },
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
  heroTitle: { fontSize: 19, fontWeight: '800', flex: 1 },
  heroBody: { fontSize: 13, lineHeight: 19 },
  inputLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
  },
  input: { flex: 1, height: 42, fontSize: 14 },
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
});
