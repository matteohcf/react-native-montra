import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import {
  capabilities,
  MediaPreview,
  previewLayout,
  resolveImageOutput,
  type EditProject,
  type MediaInfo,
} from '@react-native-montra/core';
import { Text } from './text';
import { canBeTransparent, Checkerboard } from './Checkerboard';
import { ImagePreview } from './Cropper';
import { toDisplayRect } from './crop';
import { Icon } from './icons';
import { useMontraTheme, useStrings } from './theme';
import { formatTime } from './trim';
import type { PlayerControls } from './tools/types';
import { usePlaybackTime, type PlaybackTime, type PreviewSync } from './usePreviewSync';

export function VideoStage({
  project,
  info,
  player,
  previewRef,
  onTimeUpdate,
}: {
  project: EditProject;
  info: MediaInfo;
  player: PlayerControls;
  previewRef: PreviewSync['previewRef'];
  onTimeUpdate: PreviewSync['onTimeUpdate'];
}) {
  const strings = useStrings();
  const untrimmed = useMemo(() => {
    const [clip] = project.clips;
    return { ...project, clips: [{ ...clip, trim: undefined }] as typeof project.clips };
  }, [project]);
  return (
    <>
      <MediaPreview
        ref={previewRef}
        project={player.scrubbing ? untrimmed : project}
        info={info}
        paused={player.paused}
        style={StyleSheet.absoluteFill}
        onTimeUpdate={onTimeUpdate}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={player.paused ? strings.play : strings.pause}
        onPress={() => player.setPaused(!player.paused)}
        style={[StyleSheet.absoluteFill, styles.center]}
      >
        {player.paused && (
          <Animated.View
            entering={FadeIn.duration(150)}
            exiting={FadeOut.duration(150)}
            style={styles.playBadge}
          >
            {/* Always on the dark badge over the media, whatever the theme. */}
            <Icon name="play" size={28} color="#FFFFFF" />
          </Animated.View>
        )}
      </Pressable>
    </>
  );
}

// The image as it will be saved: cropped, rotated and flipped.
export function ImageStage({ project, info }: { project: EditProject; info: MediaInfo }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
  };
  const transform = project.clips[0].transform;
  const { clip } = previewLayout(project, info, size, 'contain');
  const crop = toDisplayRect(transform.crop ?? { x: 0, y: 0, width: 1, height: 1 }, transform);
  const full = { width: clip.width / crop.width, height: clip.height / crop.height };
  // What the saved file will hold: transparency for png / webp, white under it for jpeg / heic.
  const alpha = canBeTransparent(info.mimeType);
  const resolved = resolveImageOutput(project, info.mimeType, capabilities().imageFormats);
  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {clip.width > 0 && (
        <View
          style={[styles.imageClip, { left: clip.x, top: clip.y, width: clip.width, height: clip.height }]}
        >
          {alpha &&
            (resolved.format === 'jpeg' || resolved.format === 'heic' ? (
              <View style={[StyleSheet.absoluteFill, styles.white]} />
            ) : (
              <Checkerboard />
            ))}
          <ImagePreview
            uri={project.clips[0].source.uri}
            clip={{ x: -crop.x * full.width, y: -crop.y * full.height, ...full }}
            transform={transform}
            adjust={project.clips[0].adjust}
            mimeType={info.mimeType}
          />
        </View>
      )}
    </View>
  );
}

export function TimeReadout({
  project,
  durationMs,
  time,
}: {
  project: EditProject;
  durationMs: number;
  time: PlaybackTime;
}) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const currentTimeMs = usePlaybackTime(time);
  const trim = project.clips[0].trim ?? { startMs: 0, endMs: durationMs };
  const position = Math.min(Math.max(currentTimeMs - trim.startMs, 0), trim.endMs - trim.startMs);
  // Shown in output time, as the exported file will play.
  const speed = project.clips[0].speed ?? 1;
  return (
    <Text
      accessibilityLabel={strings.playbackPosition}
      style={[styles.time, { color: theme.colors.textMuted, fontSize: theme.fontSize - 1 }]}
    >
      <Text style={{ color: theme.colors.text }}>{formatTime(position / speed)}</Text>
      {` / ${formatTime((trim.endMs - trim.startMs) / speed)}`}
    </Text>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  playBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 4,
  },
  imageClip: { position: 'absolute', overflow: 'hidden' },
  white: { backgroundColor: '#FFFFFF' },
  // "0:05 / 0:10" reads left to right in every language; Android bidi would swap the two times.
  time: { textAlign: 'center', marginTop: 10, fontVariant: ['tabular-nums'], direction: 'ltr' },
});
