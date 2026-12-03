import { Link, Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Compass } from 'lucide-react-native';
import { useApp } from '@/lib/store';

export default function NotFoundScreen() {
  const { colors } = useApp();
  return (
    <>
      <Stack.Screen options={{ title: 'Not found' }} />
      <View
        style={[styles.container, { backgroundColor: colors.bg }]}
      >
        <View
          style={[styles.icon, { backgroundColor: colors.surfaceAlt }]}
        >
          <Compass size={30} color={colors.accentText} />
        </View>
        <Text style={[styles.text, { color: colors.text }]}>
          This page does not exist.
        </Text>
        <Text style={[styles.sub, { color: colors.textMuted }]}>
          The product may have been removed from the catalogue, or the link is
          incomplete.
        </Text>
        <Link href="/" style={styles.link}>
          <Text style={[styles.linkText, { color: colors.accentText }]}>
            Back to Rougely
          </Text>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 8,
  },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { fontSize: 20, fontWeight: '800' },
  sub: { fontSize: 13, textAlign: 'center', maxWidth: 320 },
  link: { marginTop: 16, paddingVertical: 12 },
  linkText: { fontWeight: '800', fontSize: 14 },
});
