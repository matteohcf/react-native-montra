import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useMontraTheme } from './theme';

// Dims the crop frame's corners and outlines the circle; the exported image stays square.
export function CircleOverlay() {
  const theme = useMontraTheme();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Path
          d="M0 0H100V100H0Z M50 0A50 50 0 1 0 50 100A50 50 0 1 0 50 0Z"
          fillRule="evenodd"
          fill={theme.colors.overlay}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.ring, { borderColor: theme.colors.handle }]} />
    </View>
  );
}

const styles = StyleSheet.create({ ring: { borderRadius: 9999, borderWidth: 2 } });
