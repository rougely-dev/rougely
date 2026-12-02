import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View, Text, Modal, Pressable, StyleSheet } from 'react-native';
import { Rocket, X } from 'lucide-react-native';
import { useFrameworkReady } from '@/hooks/useFrameworkReady';
import { AppProvider, useApp } from '@/lib/store';
import { palette, radius, space } from '@/constants/theme';
import { Button } from '@/components/ui';

function Shell() {
  const { colors, mode, onboardingSeen, completeOnboarding } = useApp();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!onboardingSeen) {
      const t = setTimeout(() => setVisible(true), 500);
      return () => clearTimeout(t);
    }
  }, [onboardingSeen]);

  const close = () => {
    setVisible(false);
    completeOnboarding();
  };

  return (
    <>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTitleStyle: { color: colors.text, fontWeight: '800' },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="product/[id]"
          options={{ title: 'Opportunity detail' }}
        />
        <Stack.Screen name="+not-found" />
      </Stack>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />

      <Modal visible={visible} transparent animationType="fade">
        <View style={styles.backdrop}>
          <View
            style={[
              styles.modal,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Pressable onPress={close} style={styles.close}>
              <X size={18} color={colors.textMuted} />
            </Pressable>
            <View style={styles.badge}>
              <Rocket size={22} color={palette.accent} />
            </View>
            <Text style={[styles.title, { color: colors.text }]}>
              Welcome to RougeScout
            </Text>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              RougeScout finds cheap products on Alibaba and 1688 that are
              climbing on Amazon right now, then ranks them by expected ROI.
            </Text>
            <View style={{ gap: 8 }}>
              <Step
                n="1"
                title="Search"
                body="Type a keyword, pick a category, or paste an ASIN / Amazon link."
              />
              <Step
                n="2"
                title="Check the maths"
                body="Every card shows wholesale cost, Amazon price, fees and profit per unit."
              />
              <Step
                n="3"
                title="Save & compare"
                body="Shortlist products and line them up side by side before you buy stock."
              />
            </View>
            <Button label="Start scouting" onPress={close} />
          </View>
        </View>
      </Modal>
    </>
  );
}

function Step({
  n,
  title,
  body,
}: {
  n: string;
  title: string;
  body: string;
}) {
  const { colors } = useApp();
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <View style={[styles.num, { backgroundColor: palette.accent }]}>
        <Text style={{ color: '#fff', fontWeight: '900', fontSize: 12 }}>{n}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 13 }}>
          {title}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 17 }}>
          {body}
        </Text>
      </View>
    </View>
  );
}

export default function RootLayout() {
  useFrameworkReady();
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.lg,
  },
  modal: {
    width: '100%',
    maxWidth: 460,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: space.xl,
    gap: space.md,
  },
  close: { position: 'absolute', right: 14, top: 14 },
  badge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#ffe4e6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 20, fontWeight: '900' },
  body: { fontSize: 13, lineHeight: 19 },
  num: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
});
