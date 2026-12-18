import React from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  GitCompare,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react-native';
import { Product, momentumLabel } from '@/data/products';
import { RoiResult, money, compactNumber } from '@/lib/roi';
import { useApp } from '@/lib/store';
import { radius, space, palette, type } from '@/constants/theme';
import { Pill } from '@/components/ui';

export function RoiBadge({
  roi,
  size = 'md',
  hasQuote = true,
}: {
  roi: number;
  size?: 'sm' | 'md';
  hasQuote?: boolean;
}) {
  const { colors } = useApp();
  const tone = !hasQuote
    ? {
        bg: colors.isDark ? '#1d3730' : '#e2ece8',
        fg: colors.isDark ? '#8aa8a0' : '#4c6b62',
        label: 'NO QUOTE',
      }
    : roi >= 100
      ? {
          bg: colors.isDark ? '#3a2c0c' : '#fdf3d3',
          fg: colors.isDark ? '#f5c542' : '#8a6708',
          label: 'GOLD',
        }
      : roi >= 60
        ? {
            bg: colors.isDark ? '#1d3730' : '#e4edf2',
            fg: colors.isDark ? '#c3d6d0' : '#3f5b6d',
            label: 'SILVER',
          }
        : roi >= 30
          ? {
              bg: colors.isDark ? '#3a2213' : '#f8ece1',
              fg: colors.bronzeText,
              label: 'BRONZE',
            }
          : {
              bg: colors.isDark ? '#1d3730' : '#e2ece8',
              fg: colors.isDark ? '#8aa8a0' : '#4c6b62',
              label: 'BASIC',
            };
  return (
    <View
      style={[
        styles.roiBadge,
        { backgroundColor: tone.bg },
        size === 'sm' && { paddingHorizontal: 6, paddingVertical: 3 },
      ]}
    >
      <Text
        style={[
          styles.roiText,
          { color: tone.fg },
          size === 'sm' && { fontSize: 11 },
        ]}
      >
        {hasQuote ? `${Math.round(roi)}% ROI` : 'No quote'}
      </Text>
      {size === 'md' ? (
        <Text style={[styles.roiLabel, { color: tone.fg }]}>{tone.label}</Text>
      ) : null}
    </View>
  );
}

export function TrendIndicator({
  growth,
  size = 16,
}: {
  growth: number;
  size?: number;
}) {
  const { colors } = useApp();
  const color =
    growth > 5
      ? colors.goodText
      : growth < -5
        ? colors.badText
        : colors.warnText;
  const Icon = growth > 5 ? TrendingUp : growth < -5 ? TrendingDown : Minus;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      <Icon size={size} color={color} />
      <Text style={{ color, fontSize: size - 2, fontWeight: '700' }}>
        {growth > 0 ? '+' : ''}
        {growth}%
      </Text>
    </View>
  );
}

export function OpportunityCard({
  product,
  roi,
  rank,
}: {
  product: Product;
  roi: RoiResult;
  rank: number;
}) {
  const { colors, saved, toggleSaved, compare, toggleCompare } = useApp();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isWide = width > 720;
  const isSaved = saved.includes(product.id);
  const isCompared = compare.includes(product.id);
  const rankColor =
    rank === 1
      ? palette.gold
      : rank === 2
        ? palette.silver
        : rank === 3
          ? palette.bronze
          : null;

  return (
    <Pressable
      onPress={() => router.push(`/product/${product.id}`)}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          opacity: pressed ? 0.85 : 1,
        },
        isWide ? { flexDirection: 'row', gap: space.lg } : undefined,
      ]}
    >
      <View style={{ flexDirection: 'row', gap: space.md, flex: 1 }}>
        <View
          style={[
            styles.rankBadge,
            {
              backgroundColor: rankColor ?? colors.surfaceAlt,
            },
          ]}
        >
          <Text
            style={[
              styles.rankText,
              { color: rankColor ? '#0f172a' : colors.textMuted },
            ]}
          >
            {rank}
          </Text>
        </View>

        {product.image ? (
          <Image
            source={{ uri: product.image }}
            style={styles.image}
            accessibilityLabel={product.title}
          />
        ) : (
          <View style={[styles.image, styles.imagePlaceholder]} />
        )}

        <View style={{ flex: 1, gap: 6 }}>
          <Text numberOfLines={2} style={[styles.title, { color: colors.text }]}>
            {product.title}
          </Text>

          <View style={styles.metaRow}>
            <Text style={[styles.meta, { color: colors.textMuted }]}>
              {product.brand} · {product.category}
            </Text>
          </View>

          <View style={styles.pillRow}>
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
            {product.tags.slice(0, 2).map((t) => (
              <Pill key={t} label={t} tone="accent" />
            ))}
          </View>

          {/**
           * The supplier line is the second most useful fact on the card
           * after the ROI, so it gets its own label instead of running on
           * as another muted line of text.
           */}
          <View style={{ gap: 3 }}>
            <Text style={[styles.supplierLabel, { color: colors.textMuted }]}>
              SUPPLIER QUOTE
            </Text>
            <Text style={[styles.supplierText, { color: colors.text }]}>
              {product.wholesaleMatched
                ? `${
                    product.supplierCompany || 'Chinese supplier'
                  } · ${money(product.wholesaleLow)}–${money(
                    product.wholesaleHigh,
                  )}${
                    product.wholesaleLengthMetres
                      ? ` for ${product.wholesaleLengthMetres} m`
                      : ''
                  }`
                : 'No matching supplier quote yet — open the listing to source it'}
            </Text>
          </View>
        </View>
      </View>

      <View
        style={[
          styles.metrics,
          isWide
            ? {
                width: 262,
                borderLeftWidth: 1,
                borderLeftColor: colors.border,
                paddingLeft: space.lg,
              }
            : {
                borderTopWidth: 1,
                borderTopColor: colors.border,
                marginTop: space.md,
                paddingTop: space.md,
              },
        ]}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <RoiBadge
            roi={roi.roiPct}
            size={isWide ? 'md' : 'sm'}
            hasQuote={product.wholesaleMatched}
          />
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <TrendIndicator growth={product.salesGrowth} />
            {product.trendBasis === 'peer-relative' ? (
              <Text style={{ fontSize: 9, color: colors.textMuted, fontWeight: '700' }}>
                VS PEERS
              </Text>
            ) : product.trendBasis === 'new' ? (
              <Text style={{ fontSize: 9, color: colors.textMuted, fontWeight: '700' }}>
                FIRST SNAPSHOT
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.grid}>
          <Metric label="Amazon price" value={money(product.amazonPrice)} />
          <Metric
            label="Profit / unit"
            value={product.wholesaleMatched ? money(roi.profitPerUnit) : 'n/a'}
            tone={colors.goodText}
          />
          <Metric
            label="Units / mo"
            value={`${compactNumber(product.monthlySales)}${
              product.monthlySalesEstimated
                ? '~'
                : product.monthlySalesIsLowerBound
                  ? '+'
                  : ''
            }`}
          />
          <Metric
            label="BSR"
            value={product.salesRank ? `#${product.salesRank}` : 'n/a'}
          />
        </View>

        <View style={styles.actionRow}>
          <Pressable
            onPress={() => toggleSaved(product.id)}
            style={[styles.action, { borderColor: colors.border }]}
          >
            {isSaved ? (
              <BookmarkCheck size={14} color={colors.accentText} />
            ) : (
              <Bookmark size={14} color={colors.textMuted} />
            )}
            <Text
              style={{
                color: isSaved ? colors.accentText : colors.textMuted,
                fontSize: 12,
                fontWeight: '700',
              }}
            >
              {isSaved ? 'Saved' : 'Save'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => toggleCompare(product.id)}
            style={[
              styles.action,
              { borderColor: isCompared ? colors.accentText : colors.border },
            ]}
          >
            <GitCompare
              size={14}
              color={isCompared ? colors.accentText : colors.textMuted}
            />
            <Text
              style={{
                color: isCompared ? colors.accentText : colors.textMuted,
                fontSize: 12,
                fontWeight: '700',
              }}
            >
              Compare
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push(`/product/${product.id}`)}
            style={[styles.action, { borderColor: colors.border }]}
          >
            <ExternalLink size={14} color={colors.textMuted} />
            <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700' }}>
              Details
            </Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

function Metric({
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
    <View style={{ gap: 1, flex: 1, minWidth: 80 }}>
      <Text
        style={{
          fontSize: 10,
          color: colors.textMuted,
          fontWeight: '600',
          letterSpacing: 0.3,
        }}
      >
        {label.toUpperCase()}
      </Text>
      <Text style={{ fontSize: 14, fontWeight: '800', color: tone ?? colors.text }}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
  },
  rankBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  rankText: { fontSize: 12, fontWeight: '900', color: '#0f172a' },
  image: { width: 92, height: 92, borderRadius: radius.md, backgroundColor: '#d7e7e0' },
  imagePlaceholder: { backgroundColor: '#cbd5e1' },
  title: { ...type.section, fontWeight: '800' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  meta: { ...type.caption, flexShrink: 1 },
  supplierLabel: { ...type.overline, fontWeight: '800' },
  supplierText: { ...type.small, fontWeight: '600' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  metrics: { gap: space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  actionRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  roiBadge: {
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
  },
  roiText: { ...type.bodyStrong, fontWeight: '900' },
  roiLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
});
