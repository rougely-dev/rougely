import React from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TextInput,
  Pressable,
  Switch,
} from 'react-native';
import { RotateCcw, Moon, Sun, Info } from 'lucide-react-native';
import { useApp } from '@/lib/store';
import { space, radius } from '@/constants/theme';
import { Card, Button, SectionTitle, Pill } from '@/components/ui';

export default function AssumptionsScreen() {
  const {
    colors,
    mode,
    toggleTheme,
    assumptions,
    setAssumptions,
    resetAssumptions,
    filters,
    setFilters,
    resetFilters,
  } = useApp();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{
        padding: space.lg,
        gap: space.lg,
        maxWidth: 900,
        width: '100%',
        alignSelf: 'center',
      }}
    >
      <Card style={{ gap: space.md }}>
        <SectionTitle
          title="Appearance"
          subtitle="Dark mode is easier on the eyes when scanning opportunities at night."
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          {mode === 'dark' ? (
            <Moon size={18} color={colors.textMuted} />
          ) : (
            <Sun size={18} color={colors.textMuted} />
          )}
          <Text style={{ flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' }}>
            Dark mode
          </Text>
          <Switch
            value={mode === 'dark'}
            onValueChange={toggleTheme}
            trackColor={{ true: colors.accentFill, false: colors.border }}
          />
        </View>
      </Card>

      <Card style={{ gap: space.lg }}>
        <SectionTitle
          title="Cost assumptions"
          subtitle="Applied to every product when ROI is calculated."
          right={
            <Pressable onPress={resetAssumptions} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
              <RotateCcw size={14} color={colors.textMuted} />
              <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700' }}>
                Reset
              </Text>
            </Pressable>
          }
        />

        <NumberField
          label="Amazon referral fee"
          value={assumptions.referralFeePct}
          suffix="%"
          step={1}
          min={0}
          max={50}
          onChange={(v) => setAssumptions({ referralFeePct: v })}
          hint="Percentage of the selling price Amazon takes as commission (15% for most categories)."
        />
        <NumberField
          label="Shipping cost per unit"
          value={assumptions.shippingPerUnit}
          prefix="$"
          step={0.25}
          min={0}
          max={20}
          onChange={(v) => setAssumptions({ shippingPerUnit: v })}
          hint="Base cost from the Chinese warehouse to an Amazon fulfilment centre. Weight adds on top of this."
        />
        <NumberField
          label="Prep & packaging per unit"
          value={assumptions.prepCostPerUnit}
          prefix="$"
          step={0.05}
          min={0}
          max={10}
          onChange={(v) => setAssumptions({ prepCostPerUnit: v })}
          hint="Poly mailer, bubble wrap, labelling and QC."
        />
        <NumberField
          label="Target margin"
          value={assumptions.targetMarginPct}
          suffix="%"
          step={5}
          min={0}
          max={90}
          onChange={(v) => setAssumptions({ targetMarginPct: v })}
          hint="Products under this net margin are flagged as thin."
        />

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Text style={{ flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' }}>
            FBA fulfilment
          </Text>
          <Switch
            value={assumptions.useFba}
            onValueChange={(v) => setAssumptions({ useFba: v })}
            trackColor={{ true: colors.accentFill, false: colors.border }}
          />
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18 }}>
          Turn off FBA to model FBM shipping from your own warehouse. FBA fees
          are estimated from each product's listed weight and price tier.
        </Text>
      </Card>

      <Card style={{ gap: space.lg }}>
        <SectionTitle
          title="Dashboard filters"
          subtitle="Applied to the live results and the saved shortlist."
          right={
            <Pressable onPress={resetFilters} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
              <RotateCcw size={14} color={colors.textMuted} />
              <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700' }}>
                Reset
              </Text>
            </Pressable>
          }
        />
        <NumberField
          label="Minimum ROI (0 = show all)"
          value={filters.minRoi}
          suffix="%"
          step={10}
          min={0}
          max={300}
          onChange={(v) => setFilters({ minRoi: v })}
        />
        <NumberField
          label="Max competition score"
          value={filters.maxCompetitionScore}
          step={5}
          min={0}
          max={100}
          onChange={(v) => setFilters({ maxCompetitionScore: v })}
          hint="Lower is better. 20 = low competition, 85 = crowded category."
        />
        <NumberField
          label="Amazon price floor"
          value={filters.minPrice}
          prefix="$"
          step={5}
          min={0}
          max={200}
          onChange={(v) => setFilters({ minPrice: v })}
        />
        <NumberField
          label="Amazon price ceiling"
          value={filters.maxPrice}
          prefix="$"
          step={5}
          min={5}
          max={500}
          onChange={(v) => setFilters({ maxPrice: v })}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Text style={{ flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' }}>
            Rising momentum only
          </Text>
          <Switch
            value={filters.onlyRising}
            onValueChange={(v) => setFilters({ onlyRising: v })}
            trackColor={{ true: colors.accentFill, false: colors.border }}
          />
        </View>
      </Card>

      <Card style={{ gap: space.sm }}>
        <SectionTitle title="How ROI is calculated" />
        <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 20 }}>
          ROI % = (Amazon price − wholesale cost − referral fee − FBA fee −
          shipping − prep) ÷ total landed cost × 100. It is the return on every
          dollar it costs you to sell one unit. Wholesale cost uses the
          midpoint of the matched Alibaba / 1688 quote range.
        </Text>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          <Pill label="Gold ≥ 100%" tone="warn" />
          <Pill label="Silver ≥ 60%" tone="neutral" />
          <Pill label="Bronze ≥ 30%" tone="bronze" />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
          <Info size={15} color={colors.textMuted} />
          <Text style={{ color: colors.textMuted, fontSize: 12, flex: 1, lineHeight: 18 }}>
            Every figure comes from live Amazon and Made-in-China data pulled
            when you search. ROI is only shown for products where a wholesale
            quote genuinely matched the listing — otherwise it stays hidden
            rather than guessing. Volumes marked “~” are estimated from Best
            Sellers Rank, and “+” means Amazon reported a bucket such as 10K+.
          </Text>
        </View>
      </Card>
    </ScrollView>
  );
}

function NumberField({
  label,
  value,
  onChange,
  step,
  min,
  max,
  prefix,
  suffix,
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step: number;
  min: number;
  max: number;
  prefix?: string;
  suffix?: string;
  hint?: string;
}) {
  const { colors } = useApp();
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
        {label}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable
          onPress={() => onChange(clamp(value - step))}
          style={[styles.stepBtn, { borderColor: colors.border }]}
        >
          <Text style={{ color: colors.textMuted, fontWeight: '800' }}>−</Text>
        </Pressable>
        <View
          style={[
            styles.valueBox,
            { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
          ]}
        >
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>
            {prefix ?? ''}
          </Text>
          <TextInput
            value={String(value)}
            onChangeText={(t) => {
              const n = Number(t.replace(/[^0-9.-]/g, ''));
              if (!Number.isNaN(n)) onChange(clamp(n));
            }}
            keyboardType="numeric"
            style={{ color: colors.text, fontSize: 15, fontWeight: '800', width: 54 }}
          />
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>
            {suffix ?? ''}
          </Text>
        </View>
        <Pressable
          onPress={() => onChange(clamp(value + step))}
          style={[styles.stepBtn, { borderColor: colors.border }]}
        >
          <Text style={{ color: colors.textMuted, fontWeight: '800' }}>+</Text>
        </Pressable>
      </View>
      {hint ? (
        <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 17 }}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valueBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    height: 38,
  },
});
