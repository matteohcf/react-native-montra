import { useRef } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { NormalizedRect } from '@react-native-montra/core';
import { RulerDial } from './RulerDial';
import { useStrings } from './theme';
import type { Editor } from './useEditor';

export type StraightenDialProps = { editor: Editor; style?: StyleProp<ViewStyle> };

// Levels a tilted horizon, -45..45 degrees.
export function StraightenDial({ editor, style }: StraightenDialProps) {
  const strings = useStrings();
  // The user's crop at drag start, before straighten shrinks it; the crop grows back toward it as the angle returns to 0.
  const from = useRef<NormalizedRect | undefined>(undefined);
  const crop = () => editor.getProject().clips[0].transform.crop;
  return (
    <RulerDial
      value={editor.project.clips[0].transform.straighten ?? 0}
      min={-45}
      max={45}
      step={0.5}
      a11yStep={1}
      pxPerUnit={6}
      majorEvery={10}
      label={strings.straighten}
      format={(v) => `${v.toFixed(1)}°`}
      onBegin={() => (from.current = crop())}
      onChange={(degrees, gesture) =>
        editor.straighten(degrees, { from: gesture === undefined ? crop() : from.current, gesture })
      }
      style={style}
    />
  );
}
