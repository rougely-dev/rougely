import React, { useMemo } from 'react';
import {
  View,
  Text,
  Image,
  ScrollView,
  StyleSheet,
  Linking,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  GitCompare,
  TrendingUp,
  TrendingDown,
  Minus,
  PackageSearch,
} from 'lucide-react-native';
import { calculateRoi, money, compactNumber } from '@/lib/roi';
import { momentumLabel } from '@/data/products';
import { useApp } from '@/lib/store';
import { radius, space, type } from '@/constants/theme';
import { RoiBadge } from '@/components/OpportunityCard';
import { Card, Pill, SectionTitle, Button, EmptyState } from '@/components/ui';

export default function ProductDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors, assumptions, saved, toggleSaved, compare, toggleCompare, catalog } =
    useApp();
  const { width } = useWindowDimensions();
  const isWide = width > 800;

  const product = catalog[id];
  const roi = useMemo(
    () => (product ? calculateRoi(product, assumptions) : null),
    [product, assumptions],
  );

  if (!product || !roi) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <EmptyState
          title="Product not in your live results"
          icon={<PackageSearch size={26} color={colors.accentText} />}
          body="This listing is not in the current result set. Run a live search for it first, or go back and pick a product from the results."
          action={
            <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button
                label="Go back"
                variant="outline"
                onPress={() => router.back()}
              />
              <Button
                label="Browse opportunities"
                onPress={() => router.push('/(tabs)')}
              />
            </View>
          }
        />
      </View>
    );
  }

  const isSaved = saved.includes(product.id);
  const isCompared = compare.includes(product.id);
  const hasQuote = product.wholesaleMatched && product.wholesaleLow > 0;
  const thinMargin = hasQuote && roi.marginPct < assumptions.targetMarginPct;

  const breakdown = [
    { label: 'Amazon selling price', value: money(product.amazonPrice), tone: colors.text },
    {
      label: 'Wholesale cost (mid)',
      value: hasQuote ? `-${money(roi.wholesaleCost)}` : 'n/a',
      tone: colors.textMuted,
    },
    {
      label: `Referral fee (${assumptions.referralFeePct}%)`,
      value: `-${money(roi.referralFee)}`,
      tone: colors.textMuted,
    },
    {
      label: 'FBA fulfilment',
      value: `-${money(roi.fbaFee)}`,
      tone: colors.textMuted,
    },
    {
      label: 'Shipping (incl. weight)',
      value: `-${money(roi.shipping)}`,
      tone: colors.textMuted,
    },
    {
      label: 'Prep & packaging',
      value: `-${money(roi.prep)}`,
      tone: colors.textMuted,
    },
    {
      label: 'Total cost',
      value: hasQuote ? money(roi.totalCost) : 'n/a',
      tone: colors.text,
    },
    {
      label: 'Profit per unit',
      value: hasQuote ? money(roi.profitPerUnit) : 'n/a',
      tone:
        !hasQuote
          ? colors.textMuted
          : roi.profitPerUnit >= 0
            ? colors.goodText
            : colors.badText,
    },
  ];

  const stats = [
    {
      label: 'Monthly units',
      value: `${compactNumber(product.monthlySales)}${
        product.monthlySalesEstimated
          ? '~'
          : product.monthlySalesIsLowerBound
            ? '+'
            : ''
      }`,
    },
    { label: 'Best sellers rank', value: product.salesRank ? `#${product.salesRank}` : 'n/a' },
    { label: 'Monthly revenue', value: `$${compactNumber(roi.monthlyRevenue)}` },
    {
      label: 'Monthly profit',
      value: hasQuote ? `$${compactNumber(roi.monthlyProfit)}` : 'n/a',
    },
    { label: 'Rating', value: product.rating ? `${product.rating} ★` : 'n/a' },
    { label: 'Reviews', value: compactNumber(product.reviewCount) },
    { label: 'Competitors', value: `${product.competitorCount}` },
    { label: 'Demand stability', value: `${product.demandStability}/100` },
  ];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{
        padding: space.lg,
        gap: space.lg,
        maxWidth: 1100,
        width: '100%',
        alignSelf: 'center',
      }}
    >
      <Pressable
        onPress={() => router.back()}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <ArrowLeft size={16} color={colors.textMuted} />
        <Text style={{ color: colors.textMuted, ...type.caption, fontWeight: '700' }}>
          Back to results
        </Text>
      </Pressable>

      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.lg }}>
          <Image
            source={{ uri: product.image }}
            style={[
              styles.hero,
              isWide ? { width: 240, height: 240 } : { width: '100%', height: 220 },
            ]}
          />
          <View style={{ flex: 1, gap: space.sm }}>
            <Text
              style={{
                color: colors.textMuted,
                ...type.overline,
                fontWeight: '700',
                letterSpacing: 0.4,
              }}
            >
              {product.brand} · {product.category} · ASIN {product.asin}
            </Text>
            <Text style={{ color: colors.text, ...type.title, fontWeight: '800' }}>
              {product.title}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Pill
                label={momentumLabel(product.momentum, product.trendBasis)}
                tone={
                  product.momentum === 'Rising'
                    ? 'good'
                    : product.momentum === 'Falling'
                      ? 'bad'
                      : 'warn'
                }
              />
              <Pill
                label={`${product.competition} competition`}
                tone={
                  product.competition === 'Low'
                    ? 'good'
                    : product.competition === 'High'
                      ? 'bad'
                      : 'warn'
                }
              />
              <Pill
                label={
                  product.supplierOfferUrl
                    ? `${product.supplier} quote`
                    : 'Alibaba / 1688 sourcing'
                }
                tone={product.supplierOfferUrl ? 'accent' : 'neutral'}
              />
              {product.tags.map((t) => (
                <Pill key={t} label={t} tone="accent" />
              ))}
            </View>
            <Text style={{ color: colors.textMuted, ...type.small }}>
              {product.notes}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <Button
            label={isSaved ? 'Saved' : 'Save product'}
            variant={isSaved ? 'primary' : 'outline'}
            icon={
              isSaved ? (
                <BookmarkCheck size={14} color={isSaved ? '#fff' : colors.text} />
              ) : (
                <Bookmark size={14} color={colors.text} />
              )
            }
            onPress={() => toggleSaved(product.id)}
          />
          <Button
            label={isCompared ? 'In comparison' : 'Compare'}
            variant="outline"
            icon={<GitCompare size={14} color={colors.text} />}
            onPress={() => toggleCompare(product.id)}
          />
          <Button
            label="View on Amazon"
            variant="outline"
            icon={<ExternalLink size={14} color={colors.text} />}
            onPress={() => Linking.openURL(product.amazonUrl)}
          />
          <Button
            label="Find on Alibaba / 1688"
            variant="primary"
            icon={<ExternalLink size={14} color="#fff" />}
            onPress={() => Linking.openURL(product.supplierSearchUrl)}
          />
        </View>
      </Card>

      <View style={{ flexDirection: isWide ? 'row' : 'column', gap: space.lg }}>
        <Card style={{ flex: 1, gap: space.md }}>
          <SectionTitle title="Amazon demand signals" subtitle="Last 30 days" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
            {stats.map((s) => (
              <View key={s.label} style={{ minWidth: 110, gap: 2 }}>
                <Text
                  style={{
                    ...type.overline,
                    color: colors.textMuted,
                  }}
                >
                  {s.label.toUpperCase()}
                </Text>
                <Text style={{ ...type.section, fontWeight: '800', color: colors.text }}>
                  {s.value}
                </Text>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {product.salesGrowth > 5 ? (
              <TrendingUp size={18} color={colors.goodText} />
            ) : product.salesGrowth < -5 ? (
              <TrendingDown size={18} color={colors.badText} />
            ) : (
              <Minus size={18} color={colors.warnText} />
            )}
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', flex: 1 }}>
              {product.trendBasis === 'peer-relative'
                ? `Compared against other listings in this result set: ${
                    product.salesGrowth > 0 ? '+' : ''
                  }${product.salesGrowth}% versus the peer median`
                : product.trendBasis === 'new'
                  ? 'First snapshot for this listing, so no trend yet. Run the search again later to compare.'
                  : `${product.rankChange > 0
                      ? `Ranked up ${product.rankChange} places since the last snapshot`
                      : product.rankChange < 0
                        ? `Rank dropped ${Math.abs(product.rankChange)} places since the last snapshot`
                        : 'Rank unchanged since the last snapshot'} · ${
                      product.salesGrowth > 0 ? '+' : ''
                    }${product.salesGrowth}% unit growth`}
              {' · '}
              {product.monthlySalesEstimated
                ? 'monthly volume estimated from Best Sellers Rank'
                : product.monthlySalesIsLowerBound
                  ? 'Amazon-reported bucket (10K+), a lower bound'
                  : 'Amazon-reported monthly volume'}
            </Text>
          </View>
        </Card>

        <Card style={{ flex: 1, gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <SectionTitle title="Unit economics" subtitle="Per unit, at current assumptions" />
            <RoiBadge roi={roi.roiPct} hasQuote={hasQuote} />
          </View>
          {breakdown.map((b, i) => (
            <View
              key={b.label}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                paddingTop: i === 0 ? 0 : 8,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: colors.border,
              }}
            >
              <Text style={{ color: colors.textMuted, ...type.small }}>
                {b.label}
              </Text>
              <Text style={{ color: b.tone, ...type.small, fontWeight: '700' }}>
                {b.value}
              </Text>
            </View>
          ))}
          {thinMargin ? (
            <Text style={{ color: colors.warnText, ...type.caption, fontWeight: '700' }}>
              Net margin {Math.round(roi.marginPct)}% is below your target of{' '}
              {assumptions.targetMarginPct}%.
            </Text>
          ) : null}
          {!product.weightKnown ? (
            <Text style={{ color: colors.textMuted, ...type.caption }}>
              Weight is not listed on this Amazon page, so shipping and FBA
              fees use a 0.5 kg assumption. Adjust the defaults in Assumptions.
            </Text>
          ) : null}
        </Card>
      </View>

      <Card style={{ gap: space.sm }}>
        <SectionTitle title="Sourcing" subtitle="Where to buy it cheap" />
        {hasQuote ? (
          <>
            <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
              <View style={{ gap: 2 }}>
                <Text style={{ ...type.overline, color: colors.textMuted }}>
                  QUOTE RANGE
                </Text>
                <Text style={{ ...type.section, fontWeight: '800', color: colors.text }}>
                  {money(product.wholesaleLow)} – {money(product.wholesaleHigh)}
                </Text>
              </View>
              <View style={{ gap: 2 }}>
                <Text style={{ ...type.overline, color: colors.textMuted }}>
                  SUPPLIER
                </Text>
                <Text style={{ ...type.section, fontWeight: '800', color: colors.text }}>
                  {product.supplierCompany || 'Chinese supplier'}
                </Text>
              </View>
              <View style={{ gap: 2 }}>
                <Text style={{ ...type.overline, color: colors.textMuted }}>
                  MIN. ORDER
                </Text>
                <Text style={{ ...type.section, fontWeight: '800', color: colors.text }}>
                  {product.supplierMoq || 'n/a'}
                </Text>
              </View>
              <View style={{ gap: 2 }}>
                <Text style={{ ...type.overline, color: colors.textMuted }}>
                  UNIT WEIGHT
                </Text>
                <Text style={{ ...type.section, fontWeight: '800', color: colors.text }}>
                  {product.weightKnown ? `${product.weightKg} kg` : 'n/a'}
                </Text>
              </View>
              {product.wholesaleLengthMetres ? (
                <View style={{ gap: 2 }}>
                  <Text style={{ ...type.overline, color: colors.textMuted }}>
                    LENGTH PRICED
                  </Text>
                  <Text style={{ ...type.section, fontWeight: '800', color: colors.text }}>
                    {product.wholesaleLengthMetres} m
                  </Text>
                </View>
              ) : null}
            </View>
            {product.wholesaleLengthMetres &&
            product.wholesaleQuoteMetres != null &&
            product.wholesaleBasis !== 'same-length' ? (
              <Text style={{ color: colors.textMuted, ...type.small }}>
                The supplier sells {product.wholesaleQuoteMetres} m at a time, so
                the price was put on this listing's {product.wholesaleLengthMetres}{' '}
                m before the ROI was worked out.
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
              <Button
                label="Open matched supplier quote"
                variant="primary"
                icon={<ExternalLink size={14} color="#fff" />}
                onPress={() =>
                  Linking.openURL(
                    product.supplierOfferUrl ?? product.supplierSearchUrl,
                  )
                }
              />
              <Button
                label="Search Alibaba / 1688"
                variant="outline"
                icon={<ExternalLink size={14} color={colors.text} />}
                onPress={() => Linking.openURL(product.supplierSearchUrl)}
              />
            </View>
          </>
        ) : (
          <>
            <Text style={{ color: colors.textMuted, ...type.small }}>
              No verified wholesale quote matched this listing yet, so ROI and
              profit are hidden rather than guessed. Use the supplier link below
              to price it yourself, then enter the landed cost in Assumptions.
            </Text>
            <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
              <Button
                label="Search Alibaba / 1688"
                variant="primary"
                icon={<ExternalLink size={14} color="#fff" />}
                onPress={() => Linking.openURL(product.supplierSearchUrl)}
              />
              <Button
                label="View on Amazon"
                variant="outline"
                icon={<ExternalLink size={14} color={colors.text} />}
                onPress={() => Linking.openURL(product.amazonUrl)}
              />
            </View>
          </>
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.lg, backgroundColor: '#d7e7e0' },
});
