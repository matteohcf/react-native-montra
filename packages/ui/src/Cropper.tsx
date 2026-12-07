import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Image,
  PixelRatio,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { usePanGesture, usePinchGesture } from './gestures';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import {
  MediaPreview,
  previewLayout,
  type Adjust,
  type EditProject,
  type MediaInfo,
} from '@react-native-montra/core';
import { useAdjustedImage } from './useAdjustedImage';
import { canBeTransparent, Checkerboard } from './Checkerboard';
import { CircleOverlay } from './CircleOverlay';
import {
  dragCrop,
  fromDisplayRect,
  scaleCrop,
  stepCrop,
  toDisplayRect,
  type CropHandle,
  type Rect,
} from './crop';
import { useMontraTheme, useStrings } from './theme';
import type { Editor } from './useEditor';

export type CropHandleSlot = { handle: Exclude<CropHandle, 'move'>; active: boolean };

export type CropperProps = {
  editor: Editor;
  info: MediaInfo;
  // Locks drags to this output width / height; undefined is free. Apply a new one with cropForAspect.
  aspect?: number;
  // Smallest side, normalized to the frame. Default: 64 image pixels.
  minSize?: number;
  style?: StyleProp<ViewStyle>;
  // Drawn inside the crop frame instead of the rule-of-thirds grid.
  renderOverlay?: () => ReactNode;
  // 'circle' masks the frame for avatars; pair it with aspect 1. The output is still the square.
  shape?: 'rect' | 'circle';
  renderHandle?: (slot: CropHandleSlot) => ReactNode;
};

const FULL: Rect = { x: 0, y: 0, width: 1, height: 1 };
const HANDLES: CropHandleSlot['handle'][] = ['tl', 'tr', 'bl', 'br', 't', 'b', 'l', 'r'];
const HIT = 32;

type Drag = {
  rect: SharedValue<Rect>;
  box: SharedValue<{ width: number; height: number }>;
  aspect: number | undefined;
  minSize: number;
  onActive: (handle: CropHandle | undefined) => void;
  onCommit: (rect: Rect) => void;
};

function useCropPan(handle: CropHandle, d: Drag) {
  const origin = useSharedValue<Rect>(FULL);
  const { rect, box, aspect, minSize, onActive, onCommit } = d;
  return usePanGesture({
    hitSlop: { horizontal: 8, vertical: 8 },
    onBegin: () => {
      origin.set(rect.value);
    },
    onActivate: () => {
      origin.set(rect.value);
      scheduleOnRN(onActive, handle);
    },
    onUpdate: (e) => {
      const { width, height } = box.value;
      if (width <= 0 || height <= 0) return;
      rect.set(
        dragCrop(
          origin.value,
          handle,
          { dx: e.translationX / width, dy: e.translationY / height },
          { aspect, displayAspect: width / height, minSize },
        ),
      );
    },
    // Only a drag that activated commits: a touch the pinch took over leaves the crop alone.
    onDeactivate: () => {
      scheduleOnRN(onCommit, rect.value);
    },
  });
}

function HandleView({
  handle,
  drag,
  active,
  renderHandle,
}: {
  handle: CropHandleSlot['handle'];
  drag: Drag;
  active: boolean;
  renderHandle?: CropperProps['renderHandle'];
}) {
  const theme = useMontraTheme();
  const pan = useCropPan(handle, drag);
  const { rect, box } = drag;
  const style = useAnimatedStyle(() => {
    const r = rect.value;
    const { width, height } = box.value;
    const fx =
      handle === 'l' || handle === 'tl' || handle === 'bl' ? 0 : handle === 't' || handle === 'b' ? 0.5 : 1;
    const fy =
      handle === 't' || handle === 'tl' || handle === 'tr' ? 0 : handle === 'l' || handle === 'r' ? 0.5 : 1;
    return { left: (r.x + r.width * fx) * width - HIT / 2, top: (r.y + r.height * fy) * height - HIT / 2 };
  });
  const corner = handle.length === 2;
  const horizontal = handle === 't' || handle === 'b';
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.handle, style]}>
        {renderHandle ? (
          renderHandle({ handle, active })
        ) : (
          <View
            style={{
              width: corner ? 14 : horizontal ? 24 : 4,
              height: corner ? 14 : horizontal ? 4 : 24,
              borderRadius: corner ? 3 : 2,
              backgroundColor: theme.colors.handle,
            }}
          />
        )}
      </Animated.View>
    </GestureDetector>
  );
}

// Shows the project without its crop and lets the user move and resize the crop frame over it. Gestures run
// on the UI thread; the editor gets one setCrop per gesture.
export function Cropper({
  editor,
  info,
  aspect,
  minSize: minSizeProp,
  style,
  renderOverlay,
  renderHandle,
  shape = 'rect',
}: CropperProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const { project } = editor;
  const transform = project.clips[0].transform;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [active, setActive] = useState<CropHandle | undefined>();

  const uncropped = useMemo<EditProject>(() => {
    const [clip, ...rest] = project.clips;
    return { ...project, clips: [{ ...clip, transform: { ...clip.transform, crop: undefined } }, ...rest] };
  }, [project]);
  const { clip } = previewLayout(uncropped, info, size, 'contain');
  // 64 image pixels on the shorter side by default, so huge photos and panoramas keep a usable floor.
  const minSize =
    minSizeProp ?? Math.min(0.5, 64 / Math.max(1, Math.min(info.uprightWidth, info.uprightHeight)));
  const displayAspect = clip.height > 0 ? clip.width / clip.height : 1;

  const committed = toDisplayRect(transform.crop ?? FULL, transform);
  const rect = useSharedValue<Rect>(committed);
  const box = useSharedValue({ width: clip.width, height: clip.height });

  useEffect(() => {
    box.set({ width: clip.width, height: clip.height });
  }, [box, clip.width, clip.height]);

  // Undo, redo, rotate and other writers move the frame too; never while a gesture owns it.
  const { x, y, width, height } = committed;
  useEffect(() => {
    if (!active) rect.set({ x, y, width, height });
  }, [rect, active, x, y, width, height]);

  const commit = (r: Rect) => {
    setActive(undefined);
    const full = r.x <= 1e-6 && r.y <= 1e-6 && r.width >= 1 - 1e-6 && r.height >= 1 - 1e-6;
    editor.setCrop(full ? undefined : fromDisplayRect(r, editor.getProject().clips[0].transform));
  };

  const drag: Drag = { rect, box, aspect, minSize, onActive: setActive, onCommit: commit };
  const movePan = useCropPan('move', drag);
  const pinchOrigin = useSharedValue<Rect>(FULL);
  const pinch = usePinchGesture({
    onActivate: () => {
      pinchOrigin.set(rect.value);
      scheduleOnRN(setActive, 'move');
    },
    onUpdate: (e) => {
      const b = box.value;
      if (b.width <= 0 || b.height <= 0) return;
      rect.set(
        scaleCrop(
          pinchOrigin.value,
          e.scale,
          { x: e.focalX / b.width, y: e.focalY / b.height },
          { aspect, displayAspect: b.width / b.height, minSize },
        ),
      );
    },
    onDeactivate: () => {
      scheduleOnRN(commit, rect.value);
    },
  });

  const frame = useAnimatedStyle(() => {
    const r = rect.value;
    const b = box.value;
    return {
      left: r.x * b.width,
      top: r.y * b.height,
      width: r.width * b.width,
      height: r.height * b.height,
    };
  });
  const dimTop = useAnimatedStyle(() => ({ height: rect.value.y * box.value.height }));
  const dimBottom = useAnimatedStyle(() => ({ top: (rect.value.y + rect.value.height) * box.value.height }));
  const dimLeft = useAnimatedStyle(() => ({
    top: rect.value.y * box.value.height,
    height: rect.value.height * box.value.height,
    width: rect.value.x * box.value.width,
  }));
  const dimRight = useAnimatedStyle(() => ({
    top: rect.value.y * box.value.height,
    height: rect.value.height * box.value.height,
    left: (rect.value.x + rect.value.width) * box.value.width,
  }));

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setSize((s) => (s.width === w && s.height === h ? s : { width: w, height: h }));
  };

  const step = (action: string) => {
    if (action !== 'increment' && action !== 'decrement') return;
    // Repeated actions can arrive before a re-render; step from the latest project.
    const t = editor.getProject().clips[0].transform;
    commit(stepCrop(toDisplayRect(t.crop ?? FULL, t), action, { aspect, displayAspect, minSize }));
  };

  const dim = { backgroundColor: theme.colors.overlay };
  return (
    <View style={[styles.container, style]} onLayout={onLayout}>
      {project.kind === 'image' ? (
        <ImagePreview
          uri={project.clips[0].source.uri}
          clip={clip}
          transform={transform}
          checker={canBeTransparent(info.mimeType)}
          adjust={project.clips[0].adjust}
        />
      ) : (
        <MediaPreview project={uncropped} info={info} paused style={StyleSheet.absoluteFill} />
      )}
      {clip.width > 0 && (
        <GestureDetector gesture={pinch}>
          <View style={[styles.clip, { left: clip.x, top: clip.y, width: clip.width, height: clip.height }]}>
            <Animated.View pointerEvents="none" style={[styles.dimRow, dim, { top: 0 }, dimTop]} />
            <Animated.View pointerEvents="none" style={[styles.dimRow, dim, { bottom: 0 }, dimBottom]} />
            <Animated.View pointerEvents="none" style={[styles.dimSide, dim, { left: 0 }, dimLeft]} />
            <Animated.View pointerEvents="none" style={[styles.dimSide, dim, { right: 0 }, dimRight]} />
            <GestureDetector gesture={movePan}>
              <Animated.View
                style={[
                  styles.frame,
                  { borderColor: shape === 'circle' ? 'transparent' : theme.colors.handle },
                  frame,
                ]}
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel={strings.cropFrame}
                accessibilityValue={{ text: `${Math.round(width * 100)}% × ${Math.round(height * 100)}%` }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={(e) => step(e.nativeEvent.actionName)}
              >
                {renderOverlay ? (
                  renderOverlay()
                ) : shape === 'circle' ? (
                  <CircleOverlay />
                ) : (
                  // Drawn over the photo, so light in every theme.
                  <ThirdsGrid color="#FFFFFF" />
                )}
              </Animated.View>
            </GestureDetector>
            {HANDLES.map((h) => (
              <HandleView key={h} handle={h} drag={drag} active={active === h} renderHandle={renderHandle} />
            ))}
          </View>
        </GestureDetector>
      )}
    </View>
  );
}

function ThirdsGrid({ color }: { color: string }) {
  const line = { position: 'absolute' as const, backgroundColor: color, opacity: 0.35 };
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[line, { left: '33.33%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
      <View style={[line, { left: '66.66%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
      <View style={[line, { top: '33.33%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
      <View style={[line, { top: '66.66%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
    </View>
  );
}

// The upright image, rotated then flipped like export, filling the output frame.
export function ImagePreview({
  uri,
  clip,
  transform,
  checker,
  adjust,
}: {
  uri: string;
  adjust?: Adjust;
  clip: { x: number; y: number; width: number; height: number };
  transform: { rotation: number; flipH: boolean; flipV: boolean; straighten?: number };
  checker?: boolean;
}) {
  const quarter = transform.rotation % 180 !== 0;
  const width = quarter ? clip.height : clip.width;
  const height = quarter ? clip.width : clip.height;
  const shown = useAdjustedImage(uri, adjust, Math.max(width, height) * PixelRatio.get());
  return (
    <View style={[styles.clip, { left: clip.x, top: clip.y, width: clip.width, height: clip.height }]}>
      {checker && <Checkerboard />}
      {/* The transform sits on a wrapper: Android 10 draws nothing for an Image rotated by itself. */}
      <View
        style={{
          position: 'absolute',
          left: (clip.width - width) / 2,
          top: (clip.height - height) / 2,
          width,
          height,
          // RN applies the last transform first: straighten (upright, about the center), rotate, then flip.
          transform: [
            { scaleX: transform.flipH ? -1 : 1 },
            { scaleY: transform.flipV ? -1 : 1 },
            { rotate: `${transform.rotation}deg` },
            { rotate: `${transform.straighten ?? 0}deg` },
          ],
        }}
      >
        <Image source={{ uri: shown }} resizeMode="stretch" style={StyleSheet.absoluteFill} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // An RTL app root swaps left and right; the crop math is physical.
  container: { overflow: 'hidden', direction: 'ltr' },
  clip: { position: 'absolute', overflow: 'visible' },
  dimRow: { position: 'absolute', left: 0, right: 0 },
  dimSide: { position: 'absolute' },
  frame: { position: 'absolute', borderWidth: 2 },
  handle: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: HIT,
    height: HIT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
