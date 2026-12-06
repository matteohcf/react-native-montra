import { Text as NativeText, type TextProps } from 'react-native';
import { useMontraTheme } from './theme';

// Every Montra text goes through here so the theme's font reaches all of them.
export function Text({ style, ...props }: TextProps) {
  const { fontFamily } = useMontraTheme();
  return <NativeText {...props} style={fontFamily ? [{ fontFamily }, style] : style} />;
}
