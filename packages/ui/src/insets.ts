import { useContext } from 'react';
import { SafeAreaInsetsContext, type EdgeInsets } from 'react-native-safe-area-context';

const NONE: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

// Zero insets without a SafeAreaProvider, so an editor placed inside an already-padded screen still works.
export function useInsets(): EdgeInsets {
  return useContext(SafeAreaInsetsContext) ?? NONE;
}

// Side insets matter too: an Android phone in landscape puts its navigation bar on one side.
export function screenPadding(insets: EdgeInsets) {
  return {
    paddingTop: insets.top,
    paddingRight: insets.right,
    paddingBottom: insets.bottom,
    paddingLeft: insets.left,
  };
}
