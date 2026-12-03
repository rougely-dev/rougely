import React from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Sparkles, Search, X } from 'lucide-react-native';
import { useApp } from '@/lib/store';
import { radius, space } from '@/constants/theme';
import { Logo } from '@/components/Logo';

export type HeroStat = {
  label: string;
  value: string;
  tone?: string;
};

export function Hero({
  title,
  body,
  input,
  onInputChange,
  onSubmit,
  suggestions,
  onSuggestion,
  stats,
  badge,
}: {
  title: string;
  body: string;
  input: string;
  onInputChange: (value: string) => void;
  onSubmit: () => void;
  suggestions: string[];
  onSuggestion: (value: string) => void;
  stats: HeroStat[];
  badge?: string;
}) {
  const { colors } = useApp();
  const { width } = useWindowDimensions();
  /**
   * On a phone the hero is narrow, so the logo and the stat tiles are scaled
   * down to keep the first screen tidy.
   */
  const logoSize = width < 560 ? 40 : 48;
  const statMinWidth = width < 560 ? 140 : 92;

  const gradient = colors.isDark
    ? (['#0c241d', '#050d0b'] as const)
    : (['#e4f5ee', '#f1f6f4'] as const);

  return (
    <LinearGradient
      colors={gradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.wrap,
        { borderColor: colors.border, backgroundColor: colors.surface },
      ]}
    >
      <View style={styles.brandRow}>
        <Logo
          style={[styles.brandMark, { width: logoSize, height: logoSize }]}
          accessibilityLabel="Rougely logo"
        />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.nameRow}>
            <Text style={[styles.brandName, { color: colors.text }]}>
              Rougely
            </Text>
            {badge ? (
              <View style={[styles.badge, { backgroundColor: colors.accentFill }]}>
                <Text style={[styles.badgeText, { color: colors.onAccent }]}>{badge}</Text>
              </View>
            ) : null}
          </View>
          <Text style={[styles.brandTag, { color: colors.textMuted }]}>
            Live Amazon demand matched to real wholesale quotes, ranked by true
            landed-cost ROI.
          </Text>
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <View style={styles.titleRow}>
          <Sparkles size={width < 560 ? 19 : 22} color={colors.accentText} />
          <Text
            style={[
              styles.title,
              { color: colors.text },
              width < 560 && { fontSize: 23, lineHeight: 29 },
            ]}
          >
            {title}
          </Text>
        </View>
        <Text style={[styles.body, { color: colors.textMuted }]}>{body}</Text>
      </View>

      <View style={{ gap: space.sm }}>
        <Text style={[styles.label, { color: colors.textMuted }]}>
          SEARCH KEYWORD, CATEGORY, OR PASTE AN ASIN / AMAZON URL
        </Text>
        <View
          style={[
            styles.searchRow,
            {
              backgroundColor: colors.isDark ? '#08120f' : '#ffffff',
              borderColor: colors.border,
            },
          ]}
        >
          <Search size={16} color={colors.textMuted} />
          <TextInput
            value={input}
            onChangeText={onInputChange}
            onSubmitEditing={onSubmit}
            placeholder="led strip lights  ·  B0CT7V8X2K  ·  amazon.com/dp/..."
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.text }]}
            autoCorrect={false}
            returnKeyType="search"
          />
          {input ? (
            <Pressable onPress={() => onInputChange('')} hitSlop={8}>
              <X size={16} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.chipRow}>
          {suggestions.map((s) => (
            <Pressable
              key={s}
              onPress={() => onSuggestion(s)}
              style={[
                styles.chip,
                {
                  backgroundColor: colors.isDark ? '#0f1f1a' : '#ffffff',
                  borderColor: colors.border,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.textMuted }]}>
                {s}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {stats.length ? (
        <View style={styles.statRow}>
          {stats.map((stat) => (
            <View
              key={stat.label}
              style={[
                styles.stat,
                {
                  backgroundColor: colors.isDark ? '#08120fcc' : '#ffffffcc',
                  borderColor: colors.border,
                  minWidth: statMinWidth,
                },
              ]}
            >
              <Text
                style={[styles.statValue, { color: stat.tone ?? colors.text }]}
              >
                {stat.value}
              </Text>
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>
                {stat.label}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.xl,
    gap: space.xl,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  brandMark: { borderRadius: radius.md },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  brandName: { fontSize: 19, fontWeight: '900', letterSpacing: 0.5 },
  brandTag: { fontSize: 12, lineHeight: 17 },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 26, fontWeight: '900', lineHeight: 32, flex: 1 },
  body: { fontSize: 14, lineHeight: 21 },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
  },
  input: { flex: 1, height: 46, fontSize: 14 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: '700' },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stat: {
    flexGrow: 1,
    minWidth: 92,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    gap: 2,
  },
  statValue: { fontSize: 19, fontWeight: '900' },
  statLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 0.4 },
});
