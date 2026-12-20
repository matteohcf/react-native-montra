import { Text as NativeText, type TextProps } from 'react-native';
import { useMontraTheme } from './theme';

// Every Montra text goes through here so the theme's font and size cap reach all of them.
export function Text({ style, ...props }: TextProps) {
  const { fontFamily, maxFontScale } = useMontraTheme();
  return (
    <NativeText
      maxFontSizeMultiplier={maxFontScale}
      {...props}
      style={fontFamily ? [{ fontFamily }, style] : style}
    />
  );
}
