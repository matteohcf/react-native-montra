import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './text';
import { thumbnails, type MediaInfo } from '@react-native-montra/core';
import { useAdjustedImage } from './useAdjustedImage';
import { thumbTransform } from './carousel';
import { type EditorState } from './editor';
import { IconButton } from './EditorShell';
import { usePanGesture } from './gestures';
import { Icon } from './icons';
import { useHaptics, useMontraTheme, useStrings } from './theme';

export type Item = { key: string; uri: string; info: MediaInfo; state: EditorState };

export const isEdited = (item: Item) => item.state.present !== item.state.initial;

const THUMB = 56;

export function Strip({
  items,
  active,
  removed,
  onUndoRemove,
  thumbs,
  offset,
  onSelect,
  onRemove,
  onMove,
}: {
  items: Item[];
  active: number;
  removed: boolean;
  onUndoRemove(): void;
  thumbs: Record<string, string>;
  offset: { get(): number; set(x: number): void };
  onSelect(index: number): void;
  onRemove(index: number): void;
  onMove(from: number, to: number): void;
}) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const haptic = useHaptics();
  const [initialOffset] = useState(offset.get);
  const [dragging, setDragging] = useState(false);
  const dragFrom = useSharedValue(-1);
  const dragX = useSharedValue(0);
  // Reset after the new order is laid out, so nothing jumps back for a frame.
  useLayoutEffect(() => {
    dragFrom.set(-1);
    dragX.set(0);
  }, [items, dragFrom, dragX]);
  const drop = (from: number, to: number) => {
    setDragging(false);
    if (from === to) {
      dragFrom.set(-1);
      dragX.set(0);
    } else onMove(from, to);
  };
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ x: Math.max(0, (active - 1) * (THUMB + 8)), animated: true });
  }, [active]);
  const total = items.length;
  const undoBar = removed && (
    <View style={[styles.undoBar, { backgroundColor: theme.colors.surface, borderRadius: theme.radius }]}>
      <Text style={{ color: theme.colors.text, fontSize: theme.fontSize }} accessibilityLiveRegion="polite">
        {strings.itemRemoved}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${strings.undo}: ${strings.itemRemoved}`}
        onPress={onUndoRemove}
        hitSlop={8}
      >
        <Text style={{ color: theme.colors.accent, fontSize: theme.fontSize, fontWeight: '700' }}>
          {strings.undo}
        </Text>
      </Pressable>
    </View>
  );
  if (total < 2) return <View style={[styles.header, { paddingHorizontal: theme.spacing }]}>{undoBar}</View>;
  return (
    <View style={styles.header}>
      <ScrollView
        ref={scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: initialOffset, y: 0 }}
        onScroll={(e) => offset.set(e.nativeEvent.contentOffset.x)}
        scrollEventThrottle={32}
        scrollEnabled={!dragging}
        contentContainerStyle={[styles.strip, { paddingHorizontal: theme.spacing }]}
      >
        {items.map((item, i) => (
          <ReorderSlot
            key={item.key}
            index={i}
            count={total}
            dragFrom={dragFrom}
            dragX={dragX}
            onLift={() => {
              haptic('impact');
              setDragging(true);
            }}
            onDrop={drop}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={strings.selectItem(i + 1, total)}
              accessibilityHint={[isEdited(item) ? strings.edited : undefined, strings.reorderHint]
                .filter(Boolean)
                .join('. ')}
              accessibilityState={{ selected: i === active }}
              accessibilityActions={[
                ...(i > 0 ? [{ name: 'moveEarlier', label: strings.moveEarlier }] : []),
                ...(i < total - 1 ? [{ name: 'moveLater', label: strings.moveLater }] : []),
              ]}
              onAccessibilityAction={(e) =>
                onMove(i, e.nativeEvent.actionName === 'moveEarlier' ? i - 1 : i + 1)
              }
              onPress={() => onSelect(i)}
              style={[
                styles.thumb,
                {
                  borderRadius: theme.radius,
                  backgroundColor: theme.colors.track,
                  borderColor: i === active ? theme.colors.accent : 'transparent',
                  opacity: i === active ? 1 : 0.6,
                },
              ]}
            >
              <Thumb item={item} thumb={thumbs[item.uri]} />
            </Pressable>
            {isEdited(item) && <View style={[styles.dot, { backgroundColor: theme.colors.accent }]} />}
            {i === active && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={strings.removeItem(i + 1)}
                onPress={() => onRemove(i)}
                hitSlop={8}
                style={[styles.remove, { backgroundColor: theme.colors.surface }]}
              >
                <Icon name="close" size={12} color={theme.colors.text} />
              </Pressable>
            )}
          </ReorderSlot>
        ))}
      </ScrollView>
      <View style={styles.nav}>
        <IconButton
          icon="chevronLeft"
          label={strings.previousItem}
          disabled={active === 0}
          onPress={() => onSelect(active - 1)}
        />
        <Text
          style={[styles.position, { color: theme.colors.text, fontSize: theme.fontSize }]}
          accessibilityLiveRegion="polite"
        >
          {strings.itemPosition(active + 1, total)}
        </Text>
        <IconButton
          icon="chevronRight"
          label={strings.nextItem}
          disabled={active === total - 1}
          onPress={() => onSelect(active + 1)}
        />
      </View>
      {undoBar && <View style={{ paddingHorizontal: theme.spacing }}>{undoBar}</View>}
    </View>
  );
}

const STEP = THUMB + 8;

// A thumbnail slot that lifts after a long press and drops into a new position; the others make room.
function ReorderSlot({
  index,
  count,
  dragFrom,
  dragX,
  onLift,
  onDrop,
  children,
}: {
  index: number;
  count: number;
  dragFrom: SharedValue<number>;
  dragX: SharedValue<number>;
  onLift(): void;
  onDrop(from: number, to: number): void;
  children: ReactNode;
}) {
  const pan = usePanGesture({
    activateAfterLongPress: 250,
    onActivate: () => {
      dragFrom.set(index);
      dragX.set(0);
      scheduleOnRN(onLift);
    },
    onUpdate: (e) => {
      if (dragFrom.value === index) dragX.set(e.translationX);
    },
    onDeactivate: () => {
      if (dragFrom.value !== index) return;
      const to = Math.max(0, Math.min(count - 1, index + Math.round(dragX.value / STEP)));
      scheduleOnRN(onDrop, index, to);
    },
  });
  const style = useAnimatedStyle(() => {
    const from = dragFrom.value;
    if (from < 0) return { zIndex: 0, transform: [{ translateX: 0 }, { scale: 1 }] };
    if (from === index) return { zIndex: 2, transform: [{ translateX: dragX.value }, { scale: 1.1 }] };
    const to = Math.max(0, Math.min(count - 1, from + Math.round(dragX.value / STEP)));
    const shift = from < index && index <= to ? -STEP : to <= index && index < from ? STEP : 0;
    return { zIndex: 0, transform: [{ translateX: withTiming(shift, { duration: 120 }) }, { scale: 1 }] };
  });
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.thumbSlot, style]}>{children}</Animated.View>
    </GestureDetector>
  );
}

// Framed and tinted like the export: crop, straighten, rotation, flips, filters and adjust.
function Thumb({ item, thumb }: { item: Item; thumb?: string }) {
  const frame = item.info.kind === 'video' ? thumb : item.uri;
  const tinted = useAdjustedImage(
    frame ?? '',
    frame ? item.state.present.clips[0].adjust : undefined,
    THUMB * 3,
  );
  const uri = frame && tinted;
  if (!uri) return null;
  const { clip, box, matrix } = thumbTransform(item.state.present, item.info, THUMB - 4);
  return (
    <View style={{ position: 'absolute', left: clip.x, top: clip.y, width: clip.width, height: clip.height }}>
      <Image
        source={{ uri }}
        resizeMethod="resize"
        resizeMode="stretch"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: box,
          height: box,
          transformOrigin: 'left top',
          transform: [{ matrix }],
        }}
      />
    </View>
  );
}

// One frame per video, loaded once for the whole session.
export function useVideoThumbs(items: Item[]): Record<string, string> {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    for (const item of items) {
      if (item.info.kind !== 'video') continue;
      thumbnails(item.uri, { timesMs: [0], maxSize: THUMB * 3 }).then(
        ([t]) => live && t && setThumbs((m) => ({ ...m, [item.uri]: t.uri })),
        () => {},
      );
    }
    return () => {
      live = false;
    };
  }, [items]);
  return thumbs;
}

const styles = StyleSheet.create({
  header: { marginBottom: 8 },
  strip: { gap: 8, paddingTop: 8 },
  thumbSlot: { width: THUMB, height: THUMB },
  thumb: { width: THUMB, height: THUMB, borderWidth: 2, overflow: 'hidden' },
  undoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    height: 40,
    marginTop: 8,
  },
  dot: { position: 'absolute', left: 6, bottom: 6, width: 8, height: 8, borderRadius: 4 },
  remove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  position: { minWidth: 64, textAlign: 'center', fontVariant: ['tabular-nums'] },
});
