import React, { useMemo } from 'react';
import { View, Text, ScrollView, Image, StyleSheet, Pressable } from 'react-native';
import { Compass, GitCompare, X } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { calculateRoi, money, compactNumber } from '@/lib/roi';
import { useApp } from '@/lib/store';
import { radius, space } from '@/constants/theme';
import { RoiBadge, TrendIndicator } from '@/components/OpportunityCard';
import { Button, Card, EmptyState, SectionTitle } from '@/components/ui';

export default function CompareScreen() {
  const { colors, compare, toggleCompare, assumptions, catalog } = useApp();
  const router = useRouter();

  const items = useMemo(
    () =>
      compare
        .map((id) => catalog[id])
        .filter(Boolean)
        .map((p) => ({ product: p!, roi: calculateRoi(p!, assumptions) })),
    [compare, assumptions, catalog],
  );

  /**
   * Compared products are stored by id on the device. If the live catalogue
   * has moved on, an id no longer resolves, so the table would quietly shrink.
   */
  const missing = compare.length - items.length;

  if (!items.length) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}>
        <EmptyState
          title={
            missing > 0
              ? 'Your comparison needs a refresh'
              : 'Nothing to compare yet'
          }
          icon={<GitCompare size={26} color={colors.accentText} />}
          body={
            missing > 0
              ? `${missing} compared ${
                  missing === 1 ? 'product is' : 'products are'
                } no longer in the current live results, so there is nothing left to line up. Run a fresh search to bring it back.`
              : 'Tap Compare on up to four opportunity cards and they will line up side by side here, so you can pick the winner on ROI, momentum and cost.'
          }
          action={
            <Button
              label="Find products"
              variant="outline"
              icon={<Compass size={14} color={colors.text} />}
              onPress={() => router.push('/(tabs)')}
            />
          }
        />
      </View>
    );
  }

  const rows: { label: string; render: (p: (typeof items)[0]) => React.ReactNode }[] = [
    {
      label: 'Amazon price',
      render: (i) => (
        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
          {money(i.product.amazonPrice)}
        </Text>
      ),
    },
    {
      label: 'Wholesale range',
      render: (i) => (
        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
          {i.product.wholesaleMatched
            ? `${money(i.product.wholesaleLow)} – ${money(i.product.wholesaleHigh)}`
            : 'n/a'}
        </Text>
      ),
    },
    {
      label: 'ROI',
      render: (i) => (
        <RoiBadge roi={i.roi.roiPct} size="sm" hasQuote={i.product.wholesaleMatched} />
      ),
    },
    {
      label: 'Profit / unit',
      render: (i) => (
        <Text style={{ fontWeight: '800', color: colors.goodText }}>
          {i.product.wholesaleMatched ? money(i.roi.profitPerUnit) : 'n/a'}
        </Text>
      ),
    },
    {
      label: 'Monthly sales',
      render: (i) => (
        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
          {compactNumber(i.product.monthlySales)}
          {i.product.monthlySalesEstimated
            ? '~'
            : i.product.monthlySalesIsLowerBound
              ? '+'
              : ''}
        </Text>
      ),
    },
    {
      label: 'BSR',
      render: (i) => (
        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
          {i.product.salesRank ? `#${i.product.salesRank}` : 'n/a'}
        </Text>
      ),
    },
    {
      label: 'Rank change',
      render: (i) =>
        i.product.rankChange === 0 ? (
          <Text style={{ fontWeight: '800', color: colors.textMuted }}>No change</Text>
        ) : i.product.rankChange > 0 ? (
          <Text style={{ fontWeight: '800', color: colors.goodText }}>
            ▲ {Math.abs(i.product.rankChange)} places
          </Text>
        ) : (
          <Text style={{ fontWeight: '800', color: colors.badText }}>
            ▼ {Math.abs(i.product.rankChange)} places
          </Text>
        ),
    },
    { label: 'Sales growth', render: (i) => <TrendIndicator growth={i.product.salesGrowth} /> },
    {
      label: 'Competition',
      render: (i) => (
        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
          {i.product.competition} ({i.roi.competitionScore}/100)
        </Text>
      ),
    },
    {
      label: 'Rating',
      render: (i) => (
        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
          {i.product.rating} ★
        </Text>
      ),
    },
    {
      label: 'Est. monthly profit',
      render: (i) => (
        <Text style={{ fontWeight: '800', color: colors.goodText }}>
          {i.product.wholesaleMatched ? `$${compactNumber(i.roi.monthlyProfit)}` : 'n/a'}
        </Text>
      ),
    },
    {
      label: 'Total landed cost',
      render: (i) => (
        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
          {i.product.wholesaleMatched ? money(i.roi.totalCost) : 'n/a'}
        </Text>
      ),
    },
  ];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{
        padding: space.lg,
        gap: space.lg,
        maxWidth: 1400,
        width: '100%',
        alignSelf: 'center',
      }}
    >
      <SectionTitle
        title={`Comparing ${items.length} product${items.length === 1 ? '' : 's'}`}
        subtitle="All figures recompute from your assumptions tab."
      />

      {missing > 0 ? (
        <Text style={{ color: colors.warnText, fontSize: 12, lineHeight: 18 }}>
          {missing} compared{' '}
          {missing === 1 ? 'product is' : 'products are'} no longer in the
          current live results, so it is left out of this table.
        </Text>
      ) : null}

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View>
            <View style={[styles.row, { backgroundColor: colors.surfaceAlt }]}>
              <Text style={[styles.cell, styles.labelCell, { color: colors.textMuted }]}>
                METRIC
              </Text>
              {items.map((i) => (
                <View
                  key={i.product.id}
                  style={[
                    styles.cell,
                    styles.headCell,
                    { borderLeftColor: colors.border },
                  ]}
                >
                  <Pressable
                    onPress={() => toggleCompare(i.product.id)}
                    style={{ position: 'absolute', right: 6, top: 4 }}
                  >
                    <X size={14} color={colors.textMuted} />
                  </Pressable>
                  <Image
                    source={{ uri: i.product.image }}
                    style={styles.headImage}
                  />
                  <Text
                    numberOfLines={2}
                    style={{ fontSize: 12, fontWeight: '700', color: colors.text, width: 170 }}
                  >
                    {i.product.title}
                  </Text>
                </View>
              ))}
            </View>

            {rows.map((row, ri) => (
              <View
                key={row.label}
                style={[
                  styles.row,
                  {
                    backgroundColor: ri % 2 ? colors.surfaceAlt : 'transparent',
                    borderTopColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.cell, styles.labelCell, { color: colors.textMuted }]}>
                  {row.label}
                </Text>
                {items.map((i) => (
                  <View
                    key={i.product.id}
                    style={[
                      styles.cell,
                      styles.headCell,
                      { borderLeftColor: colors.border },
                    ]}
                  >
                    {row.render(i)}
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', borderTopWidth: 1 },
  cell: { paddingVertical: 12, paddingHorizontal: 12, justifyContent: 'center' },
  labelCell: { width: 150 },
  headCell: {
    width: 190,
    borderLeftWidth: 1,
    gap: 6,
    alignItems: 'flex-start',
  },
  headImage: { width: 110, height: 110, borderRadius: radius.md, backgroundColor: '#d7e7e0' },
});
