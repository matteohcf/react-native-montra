import type { ReactElement } from 'react';
import { View } from 'react-native';
import { TimelineOverview } from './TimelineOverview';
import { defaultWindowMs } from './trim';
import type { ToolProps } from './tools/types';
import { Trimmer, type TrimmerProps } from './Trimmer';
import { usePlaybackTime, type PlaybackTime } from './usePreviewSync';

export type TimelineProps = ToolProps & Pick<TrimmerProps, 'renderHandle' | 'height' | 'style' | 'windowMs'>;

// The editor's always-visible strip: trims directly, and tapping or dragging between the handles scrubs.
export function Timeline({
  editor,
  info,
  uri,
  player,
  renderHandle,
  height,
  style,
  windowMs: windowProp,
}: TimelineProps): ReactElement | null {
  if (!player) return null;
  const max = editor.constraints?.maxDurationMs;
  const speed = editor.project.clips[0].speed ?? 1;
  const windowMs =
    windowProp ?? defaultWindowMs(info.durationMs, max === undefined ? undefined : max * speed);
  const zoomed = windowMs !== undefined && windowMs < info.durationMs;
  const strip = (
    <TimedTrimmer
      time={player.time}
      windowMs={zoomed ? windowMs : undefined}
      editor={editor}
      uri={uri}
      durationMs={info.durationMs}
      frameAspect={info.uprightHeight > 0 ? info.uprightWidth / info.uprightHeight : 1}
      height={height}
      style={style}
      renderHandle={renderHandle}
      onScrub={(ms) => {
        player.setPaused(true);
        player.setScrubbing(true);
        player.seek(ms);
      }}
      onScrubEnd={(trim, handle) => {
        // Playing on would loop the cursor away from the frame just trimmed to.
        player.setPaused(true);
        player.setScrubbing(false);
        player.seek(handle === 'end' ? trim.endMs : trim.startMs, { exact: true });
      }}
      onSeek={(ms, phase) => {
        if (phase === 'move') player.setPaused(true);
        player.seek(ms, { exact: phase === 'end' });
      }}
    />
  );
  if (!zoomed) return strip;
  return (
    <View style={{ gap: 10 }}>
      <TimelineOverview editor={editor} uri={uri} durationMs={info.durationMs} windowMs={windowMs} />
      {strip}
    </View>
  );
}

function TimedTrimmer({ time, ...props }: Omit<TrimmerProps, 'currentTimeMs'> & { time: PlaybackTime }) {
  return <Trimmer {...props} currentTimeMs={usePlaybackTime(time)} />;
}
