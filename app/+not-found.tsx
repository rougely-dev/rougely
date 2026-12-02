import { Link, Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Compass } from 'lucide-react-native';
import { palette } from '@/constants/theme';

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Not found' }} />
      <View style={styles.container}>
        <View style={styles.icon}>
          <Compass size={30} color={palette.accent} />
        </View>
        <Text style={styles.text}>This page does not exist.</Text>
        <Text style={styles.sub}>
          The product may have been removed from the catalogue, or the link is
          incomplete.
        </Text>
        <Link href="/" style={styles.link}>
          <Text style={styles.linkText}>Back to Rougely</Text>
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
    backgroundColor: '#050d0b',
    gap: 8,
  },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#132320',
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { fontSize: 20, fontWeight: '800', color: '#e8f3ef' },
  sub: { fontSize: 13, color: '#8aa8a0', textAlign: 'center', maxWidth: 320 },
  link: { marginTop: 16, paddingVertical: 12 },
  linkText: { color: palette.accent, fontWeight: '800', fontSize: 14 },
});
