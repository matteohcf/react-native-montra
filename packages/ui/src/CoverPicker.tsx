import { useEffect, useState, type ReactNode } from 'react';
import {
  Image,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { usePanGesture } from './gestures';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { frameAt, type Thumbnail } from '@react-native-montra/core';
import { coverWithinTrim } from './editor';
import { Filmstrip } from './Filmstrip';
import { useMontraTheme, useStrings } from './theme';
import { thumbnailCount } from './trim';
import type { Editor } from './useEditor';

export type CoverPickerProps = {
  editor: Editor;
  uri: string;
  durationMs: number;
  height?: number;
  // Longest side of the large frame preview, in pixels.
  previewSize?: number;
  style?: StyleProp<ViewStyle>;
  renderPreview?: (frame: Thumbnail | undefined) => ReactNode;
  // false hides the large frame, e.g. when a <MediaPreview> follows onScrub instead.
  preview?: boolean;
  // Called while the selector moves (about once per frame) and with the final time on release.
  onScrub?: (timeMs: number) => void;
  // Width / height of a video frame; thumbnails tile the strip at this aspect.
  frameAspect?: number;
};

// A filmstrip with a draggable selector; the selected frame shows above it. Sets the project's cover on release.
export function CoverPicker({
  editor,
  uri,
  durationMs,
  height = 56,
  previewSize = 480,
  style,
  renderPreview,
  preview = true,
  onScrub,
  frameAspect = 1,
}: CoverPickerProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const trim = editor.project.clips[0].trim;
  const coverMs = coverWithinTrim(editor.project.cover?.timeMs ?? 0, trim, durationMs);
  const selectorWidth = Math.round(height * 0.75);
  const [frame, setFrame] = useState<Thumbnail | undefined>();
  const [dragging, setDragging] = useState(false);
  const [stripWidth, setStripWidth] = useState(0);

  const track = useSharedValue(0);
  const time = useSharedValue(coverMs);
  const origin = useSharedValue(coverMs);

  useEffect(() => {
    if (!dragging) time.set(coverMs);
  }, [coverMs, dragging, time]);

  useEffect(() => {
    let live = true;
    frameAt(uri, coverMs, { maxSize: previewSize }).then(
      (f) => live && setFrame(f),
      () => live && setFrame(undefined),
    );
    return () => {
      live = false;
    };
  }, [uri, coverMs, previewSize]);

  const commit = (ms: number) => {
    setDragging(false);
    editor.setCover(Math.round(ms));
    onScrub?.(ms);
  };
  const scrub = (ms: number) => onScrub?.(ms);

  const pan = usePanGesture({
    onBegin: () => {
      origin.set(time.value);
      scheduleOnRN(setDragging, true);
    },
    onUpdate: (e) => {
      if (track.value <= 0) return;
      time.set(coverWithinTrim(origin.value + (e.translationX / track.value) * durationMs, trim, durationMs));
      scheduleOnRN(scrub, time.value);
    },
    onFinalize: () => {
      scheduleOnRN(commit, time.value);
    },
  });

  const selector = useAnimatedStyle(() => ({
    left: durationMs > 0 ? (time.value / durationMs) * track.value : 0,
  }));

  const onLayout = (e: LayoutChangeEvent) => {
    setStripWidth(e.nativeEvent.layout.width);
    track.set(Math.max(0, e.nativeEvent.layout.width - selectorWidth));
  };

  const stepMs = Math.max(100, Math.round(durationMs / 20));
  const step = (action: string) => {
    if (action !== 'increment' && action !== 'decrement') return;
    // Repeated actions can arrive before a re-render; step from the latest project.
    const latest = editor.getProject();
    const t = latest.clips[0].trim;
    const from = coverWithinTrim(latest.cover?.timeMs ?? 0, t, durationMs);
    editor.setCover(coverWithinTrim(from + (action === 'increment' ? stepMs : -stepMs), t, durationMs));
  };

  return (
    <View style={[{ gap: theme.spacing }, style]}>
      {preview && (
        <View style={[styles.preview, { borderRadius: theme.radius, backgroundColor: theme.colors.surface }]}>
          {renderPreview
            ? renderPreview(frame)
            : frame && (
                <Image source={{ uri: frame.uri }} resizeMode="contain" style={StyleSheet.absoluteFill} />
              )}
        </View>
      )}
      {/* Timelines read left to right in every locale; the selector uses a physical offset. */}
      <View style={{ height, direction: 'ltr' }} onLayout={onLayout}>
        <Filmstrip
          uri={uri}
          count={thumbnailCount(stripWidth, frameAspect, height)}
          height={height}
          durationMs={durationMs}
          style={{ borderRadius: theme.radius }}
        />
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: theme.colors.overlay, borderRadius: theme.radius },
          ]}
        />
        <GestureDetector gesture={pan}>
          <Animated.View
            style={[
              styles.selector,
              {
                width: selectorWidth,
                height,
                borderColor: theme.colors.handle,
                borderRadius: theme.radius / 2,
              },
              selector,
            ]}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={strings.coverFrame}
            accessibilityValue={{ text: `${(coverMs / 1000).toFixed(1)} s` }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) => step(e.nativeEvent.actionName)}
          >
            {frame && (
              <Image source={{ uri: frame.uri }} resizeMode="cover" style={StyleSheet.absoluteFill} />
            )}
          </Animated.View>
        </GestureDetector>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { flex: 1, minHeight: 160, overflow: 'hidden' },
  selector: { position: 'absolute', top: 0, left: 0, borderWidth: 3, overflow: 'hidden' },
});
