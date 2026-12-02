import { Image, Platform, View } from 'react-native';
import type { ImageStyle, StyleProp, ViewStyle } from 'react-native';

/**
 * The Rougely mark.
 *
 * The static web export compiles `require()` of an image into a module that
 * React Native Web cannot turn into a background image, so the web build
 * loads the file from the `public` folder instead. Both paths point at the
 * same artwork.
 *
 * On web the mark is drawn as a background image on a plain view. React
 * Native Web renders its own `Image` as a background image too, but it only
 * applies that background once the image has finished loading, which leaves
 * an empty box for the first few seconds. A background image is applied
 * straight away and always shows.
 */
export function Logo({
  style,
  accessibilityLabel = 'Rougely logo',
}: {
  style?: StyleProp<ImageStyle>;
  accessibilityLabel?: string;
}) {
  if (Platform.OS === 'web') {
    const flat = (style ?? {}) as ViewStyle;
    return (
      <View
        accessibilityLabel={accessibilityLabel}
        role="img"
        style={[
          {
            width: (flat.width as number) ?? 40,
            height: (flat.height as number) ?? 40,
            backgroundImage: 'url(/logo.png)',
            backgroundSize: 'contain',
            backgroundRepeat: 'no-repeat',
            backgroundPosition: 'center',
          },
          style as ViewStyle,
        ]}
      />
    );
  }

  return (
    <Image
      source={require('@/assets/images/logo.png')}
      style={style}
      resizeMode="contain"
      accessibilityLabel={accessibilityLabel}
    />
  );
}
