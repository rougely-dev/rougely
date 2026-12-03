import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ViewStyle,
  Pressable,
} from 'react-native';
import { useApp } from '@/lib/store';
import { radius, space, type } from '@/constants/theme';
import { Compass } from 'lucide-react-native';

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  const { colors } = useApp();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function SectionTitle({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  const { colors } = useApp();
  return (
    <View style={styles.sectionRow}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
        {subtitle ? (
          <Text style={[styles.sectionSub, { color: colors.textMuted }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function Pill({
  label,
  tone = 'neutral',
  icon,
}: {
  label: string;
  tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'accent' | 'bronze';
  icon?: React.ReactNode;
}) {
  const { colors } = useApp();
  const map = {
    neutral: { bg: colors.surfaceAlt, fg: colors.textMuted },
    good: { bg: colors.isDark ? '#12351f' : '#dcfce7', fg: colors.goodText },
    warn: { bg: colors.isDark ? '#3a2c0c' : '#fef3c7', fg: colors.warnText },
    bad: { bg: colors.isDark ? '#3b1418' : '#fee2e2', fg: colors.badText },
    accent: { bg: colors.isDark ? '#0c3328' : '#dcf5ec', fg: colors.accentText },
    bronze: { bg: colors.isDark ? '#3a2213' : '#f8ece1', fg: colors.bronzeText },
  } as const;
  const c = map[tone];
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]}>
      {icon}
      <Text style={[styles.pillText, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  style,
  icon,
  disabled,
}: {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'ghost' | 'outline';
  style?: ViewStyle;
  icon?: React.ReactNode;
  disabled?: boolean;
}) {
  const { colors } = useApp();
  const bg =
    variant === 'primary'
      ? colors.accentFill
      : variant === 'outline'
        ? 'transparent'
        : colors.surfaceAlt;
  const fg =
    variant === 'primary'
      ? colors.onAccent
      : variant === 'outline'
        ? colors.text
        : colors.textMuted;
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: bg,
          borderColor: variant === 'outline' ? colors.border : 'transparent',
          borderWidth: variant === 'outline' ? 1 : 0,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {icon}
      <Text style={{ color: fg, ...type.bodyStrong, fontWeight: '700' }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function EmptyState({
  title,
  body,
  action,
  icon,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  const { colors } = useApp();
  return (
    <View style={styles.empty}>
      <View
        style={[styles.emptyIcon, { backgroundColor: colors.surfaceAlt }]}
      >
        {icon ?? <Compass size={26} color={colors.accentText} />}
      </View>
      <Text style={[styles.emptyTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.emptyBody, { color: colors.textMuted }]}>{body}</Text>
      {action}
    </View>
  );
}

export function LabeledStat({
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
    <View style={styles.stat}>
      <Text style={[styles.statLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.statValue, { color: tone ?? colors.text }]}>
        {value}
      </Text>
    </View>
  );
}

export function Divider() {
  const { colors } = useApp();
  return <View style={{ height: 1, backgroundColor: colors.border }} />;
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginBottom: space.md,
  },
  sectionTitle: type.section,
  sectionSub: { ...type.small, marginTop: 2 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  pillText: { ...type.label, letterSpacing: 0.2 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: radius.md,
    fontSize: 14,
    fontWeight: '700',
  },
  empty: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 32, gap: 8 },
  emptyIcon: {
    width: 66,
    height: 66,
    borderRadius: 33,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  emptyTitle: { ...type.section, textAlign: 'center' },
  emptyBody: { ...type.small, textAlign: 'center', maxWidth: 380 },
  stat: { gap: 2 },
  statLabel: { ...type.label, fontWeight: '600', letterSpacing: 0.4 },
  statValue: { ...type.bodyStrong, fontWeight: '700' },
});
