import React, { useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  FlatList,
  useWindowDimensions,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Bookmark, Compass, RefreshCw, Trash2 } from 'lucide-react-native';
import { calculateRoi, compactNumber } from '@/lib/roi';
import { useApp } from '@/lib/store';
import { space } from '@/constants/theme';
import { OpportunityCard } from '@/components/OpportunityCard';
import { Button, Card, EmptyState, SectionTitle } from '@/components/ui';

export default function SavedScreen() {
  const { colors, saved, assumptions, toggleSaved, clearCompare, catalog } =
    useApp();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isWide = width > 900;

  const items = useMemo(
    () =>
      saved
        .map((id) => catalog[id])
        .filter(Boolean)
        .map((p) => ({ product: p!, roi: calculateRoi(p!, assumptions) }))
        .sort((a, b) => b.roi.roiPct - a.roi.roiPct),
    [saved, assumptions, catalog],
  );

  const quoted = items.filter((i) => i.product.wholesaleMatched);
  const totalProfit = quoted.reduce((s, i) => s + i.roi.monthlyProfit, 0);
  const avgRoi = quoted.length
    ? quoted.reduce((s, i) => s + i.roi.roiPct, 0) / quoted.length
    : 0;
  const noQuoteCount = items.length - quoted.length;
  /**
   * Saved products are stored by id on the device. If the live catalogue has
   * moved on since they were saved, the ids no longer resolve to a product,
   * so the shortlist would silently look empty. This makes that visible.
   */
  const missing = saved.length - items.length;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={items}
        keyExtractor={(i) => i.product.id}
        numColumns={isWide ? 2 : 1}
        columnWrapperStyle={isWide ? { gap: space.lg } : undefined}
        contentContainerStyle={{
          padding: space.lg,
          gap: space.lg,
          maxWidth: 1400,
          width: '100%',
          alignSelf: 'center',
        }}
        ListHeaderComponent={
          items.length ? (
            <View style={{ gap: space.lg }}>
              <Card style={{ gap: space.md }}>
                <SectionTitle
                  title="Saved opportunities"
                  subtitle="Your shortlist with live ROI under the current assumptions."
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
                  <Summary
                    label="Products saved"
                    value={`${items.length}`}
                  />
                  <Summary
                    label="Average ROI"
                    value={quoted.length ? `${Math.round(avgRoi)}%` : 'n/a'}
                    tone={colors.accentText}
                  />
                  <Summary
                    label="Est. monthly profit"
                    value={
                      quoted.length
                        ? `$${compactNumber(totalProfit)}${
                            quoted.some((q) => q.product.monthlySalesIsLowerBound)
                              ? '+'
                              : ''
                          }`
                        : 'n/a'
                    }
                    tone={colors.goodText}
                  />
                  <Summary
                    label="Est. monthly revenue"
                    value={`$${compactNumber(
                      items.reduce((s, i) => s + i.roi.monthlyRevenue, 0),
                    )}${
                      items.some((i) => i.product.monthlySalesIsLowerBound) ? '+' : ''
                    }`}
                  />
                </View>
                {missing > 0 ? (
                  <Text style={{ color: colors.warnText, fontSize: 12, lineHeight: 18 }}>
                    {missing} saved{' '}
                    {missing === 1 ? 'product is' : 'products are'} no longer in
                    the current live results, so it is left out of the figures
                    above.
                  </Text>
                ) : null}
                {noQuoteCount > 0 ? (
                  <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18 }}>
                    {noQuoteCount} saved{' '}
                    {noQuoteCount === 1 ? 'product has' : 'products have'} no
                    verified wholesale quote yet, so ROI and profit are excluded
                    from the averages above.
                  </Text>
                ) : null}
                {items.some((i) => i.product.monthlySalesIsLowerBound) ? (
                  <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18 }}>
                    A “+” means Amazon reported a bucket such as 10K+ units
                    bought in the past month, so revenue and profit are lower
                    bounds.
                  </Text>
                ) : null}
              </Card>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button
                  label="Compare shortlist"
                  variant="outline"
                  onPress={() => router.push('/(tabs)/compare')}
                />
                <Button
                  label="Clear all saved"
                  variant="ghost"
                  icon={<Trash2 size={14} color={colors.textMuted} />}
                  onPress={() => saved.forEach((id) => toggleSaved(id))}
                />
              </View>
            </View>
          ) : null
        }
        ListEmptyComponent={
          missing > 0 ? (
            <EmptyState
              title="Your shortlist needs a refresh"
              icon={<RefreshCw size={26} color={colors.accentText} />}
              body={`${missing} saved ${
                missing === 1 ? 'product is' : 'products are'
              } no longer in the current live results, so its figures cannot be shown. Run a fresh search for ${
                missing === 1 ? 'it' : 'them'
              } to bring the shortlist back.`}
              action={
                <Button
                  label="Refresh the board"
                  variant="outline"
                  icon={<RefreshCw size={14} color={colors.text} />}
                  onPress={() => router.push('/(tabs)')}
                />
              }
            />
          ) : (
            <EmptyState
              title="Nothing saved yet"
              icon={<Bookmark size={26} color={colors.accentText} />}
              body="Tap Save on any opportunity card to build a shortlist. Saved products stay on this device, so you can pick up where you left off."
              action={
                <Button
                  label="Browse opportunities"
                  variant="outline"
                  icon={<Compass size={14} color={colors.text} />}
                  onPress={() => router.push('/(tabs)')}
                />
              }
            />
          )
        }
        renderItem={({ item, index }) => (
          <View style={isWide ? { flex: 1 } : undefined}>
            <OpportunityCard product={item.product} roi={item.roi} rank={index + 1} />
          </View>
        )}
      />
    </View>
  );
}

function Summary({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  const { colors } = useApp();
  return (
    <View style={{ gap: 2, minWidth: 120 }}>
      <Text style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.4, color: colors.textMuted }}>
        {label.toUpperCase()}
      </Text>
      <Text style={{ fontSize: 20, fontWeight: '900', color: tone ?? colors.text }}>
        {value}
      </Text>
    </View>
  );
}
