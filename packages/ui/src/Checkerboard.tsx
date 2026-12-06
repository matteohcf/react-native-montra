import { StyleSheet } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';
import { useMontraTheme } from './theme';

// Shown under images that can be transparent, so their alpha reads as transparent instead of black.
export function Checkerboard({ size = 10 }: { size?: number }) {
  const { colors } = useMontraTheme();
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Pattern id="montra-checker" width={size * 2} height={size * 2} patternUnits="userSpaceOnUse">
          <Rect width={size * 2} height={size * 2} fill={colors.checker} />
          <Rect width={size} height={size} fill={colors.checkerAlt} />
          <Rect x={size} y={size} width={size} height={size} fill={colors.checkerAlt} />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#montra-checker)" />
    </Svg>
  );
}

export function canBeTransparent(mimeType: string): boolean {
  return mimeType === 'image/png' || mimeType === 'image/webp' || mimeType === 'image/gif';
}
