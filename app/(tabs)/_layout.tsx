import React from 'react';
import { Tabs } from 'expo-router';
import { View, Pressable, Text, StyleSheet, Image } from 'react-native';
import {
  Compass,
  Bookmark,
  SlidersHorizontal,
  GitCompare,
  Moon,
  Sun,
} from 'lucide-react-native';
import { useApp } from '@/lib/store';
import { palette, radius } from '@/constants/theme';

function BrandHeader() {
  return (
    <Image
      source={require('@/assets/images/logo.png')}
      style={styles.brandMark}
      resizeMode="contain"
      accessibilityLabel="Rougely"
    />
  );
}

export default function TabLayout() {
  const { colors, mode, toggleTheme } = useApp();

  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { color: colors.text, fontWeight: '800', fontSize: 16 },
        headerShadowVisible: false,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 62,
          paddingTop: 6,
        },
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Discover',
          headerTitle: () => <BrandHeader />,
          tabBarIcon: ({ color, size }) => <Compass color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="saved"
        options={{
          title: 'Saved',
          tabBarIcon: ({ color, size }) => <Bookmark color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="compare"
        options={{
          title: 'Compare',
          tabBarIcon: ({ color, size }) => <GitCompare color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="assumptions"
        options={{
          title: 'Assumptions',
          tabBarIcon: ({ color, size }) => (
            <SlidersHorizontal color={color} size={size} />
          ),
          headerRight: () => (
            <Pressable onPress={toggleTheme} style={styles.themeBtn}>
              {mode === 'dark' ? (
                <Sun size={18} color={colors.textMuted} />
              ) : (
                <Moon size={18} color={colors.textMuted} />
              )}
            </Pressable>
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  themeBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMark: { width: 34, height: 34 },
});
