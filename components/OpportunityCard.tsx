import React from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Pressable,
  ScrollView,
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
import { Product } from '@/data/products';
import { RoiResult, money, compactNumber } from '@/lib/roi';
import { useApp } from '@/lib/store';
import { radius, space, palette } from '@/constants/theme';
import { Pill } from '@/components/ui';

export function RoiBadge({ roi, size = 'md' }: { roi: number; size?: 'sm' | 'md' }) {
  const tone =
    roi >= 120
      ? { bg: '#3a2c0c', fg: '#f5c542', label: 'GOLD' }
      : roi >= 80
        ? { bg: colorsFallback.silverBg, fg: colorsFallback.silverFg, label: 'SILVER' }
        : roi >= 50
          ? { bg: '#3a2213', fg: '#e0a172', label: 'BRONZE' }
          : { bg: '#26314a', fg: '#94a3b8', label: 'BASIC' };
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
        {Math.round(roi)}% ROI
      </Text>
      {size === 'md' ? (
        <Text style={[styles.roiLabel, { color: tone.fg }]}>{tone.label}</Text>
      ) : null}
    </View>
  );
}

const colorsFallback = {
  silverBg: '#242c3d',
  silverFg: '#c3ccd8',
};

export function TrendIndicator({
  growth,
  size = 16,
}: {
  growth: number;
  size?: number;
}) {
  const color = growth > 5 ? palette.green : growth < -5 ? palette.red : palette.amber;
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
    rank === 1 ? palette.gold : rank === 2 ? palette.silver : rank === 3 ? palette.bronze : null;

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
        {rankColor ? (
          <View style={[styles.rankBadge, { backgroundColor: rankColor }]}>
            <Text style={styles.rankText}>{rank}</Text>
          </View>
        ) : (
          <View style={[styles.rankBadge, { backgroundColor: colors.surfaceAlt }]}>
            <Text style={[styles.rankText, { color: colors.textMuted }]}>{rank}</Text>
          </View>
        )}

        <Image
          source={{ uri: product.image }}
          style={styles.image}
          accessibilityLabel={product.title}
        />

        <View style={{ flex: 1, gap: 6 }}>
          <Text numberOfLines={2} style={[styles.title, { color: colors.text }]}>
            {product.title}
          </Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}
          >
            <Pill label={product.category} />
            <Pill
              label={product.momentum}
              tone={product.momentum === 'Rising' ? 'good' : product.momentum === 'Falling' ? 'bad' : 'warn'}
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
            {product.tags.map((t) => (
              <Pill key={t} label={t} tone="accent" />
            ))}
          </ScrollView>

          <View style={styles.metaRow}>
            <Text style={[styles.meta, { color: colors.textMuted }]}>
              {product.supplier} · cost {money(product.wholesaleLow)}–
              {money(product.wholesaleHigh)}
            </Text>
          </View>
        </View>
      </View>

      <View
        style={[
          styles.metrics,
          isWide ? { width: 230, borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: space.lg } : { borderTopWidth: 1, borderTopColor: colors.border, marginTop: space.md, paddingTop: space.md },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <RoiBadge roi={roi.roiPct} size={isWide ? 'md' : 'sm'} />
          <TrendIndicator growth={product.salesGrowth} />
        </View>

        <View style={styles.grid}>
          <Metric label="Amazon price" value={money(product.amazonPrice)} />
          <Metric label="Profit / unit" value={money(roi.profitPerUnit)} tone={palette.green} />
          <Metric label="Units / mo" value={compactNumber(product.monthlySales)} />
          <Metric label="BSR" value={`#${product.salesRank}`} />
        </View>

        <View style={styles.actionRow}>
          <Pressable
            onPress={() => toggleSaved(product.id)}
            style={[styles.action, { borderColor: colors.border }]}
          >
            {isSaved ? (
              <BookmarkCheck size={14} color={palette.accent} />
            ) : (
              <Bookmark size={14} color={colors.textMuted} />
            )}
            <Text style={{ color: isSaved ? palette.accent : colors.textMuted, fontSize: 12, fontWeight: '700' }}>
              {isSaved ? 'Saved' : 'Save'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => toggleCompare(product.id)}
            style={[
              styles.action,
              { borderColor: isCompared ? palette.accent : colors.border },
            ]}
          >
            <GitCompare size={14} color={isCompared ? palette.accent : colors.textMuted} />
            <Text style={{ color: isCompared ? palette.accent : colors.textMuted, fontSize: 12, fontWeight: '700' }}>
              Compare
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              router.push(`/product/${product.id}`);
            }}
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
    <View style={{ gap: 1, flex: 1 }}>
      <Text style={{ fontSize: 10, color: colors.textMuted, fontWeight: '600', letterSpacing: 0.3 }}>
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
  image: { width: 84, height: 84, borderRadius: radius.md, backgroundColor: '#e2e8f0' },
  title: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  meta: { fontSize: 12 },
  metrics: { gap: space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  actionRow: { flexDirection: 'row', gap: 8 },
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
  roiText: { fontSize: 16, fontWeight: '900' },
  roiLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
});
