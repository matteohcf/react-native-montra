import { useEffect } from 'react';
import { CoverPicker } from '../CoverPicker';
import { coverWithinTrim } from '../editor';
import type { EditorTool, ToolProps } from './types';

function CoverPanel({ editor, info, uri, player }: ToolProps) {
  const durationMs = info.durationMs;
  // The preview shows the selected frame while the tool is open.
  useEffect(() => {
    const project = editor.getProject();
    player?.setPaused(true);
    player?.seek(coverWithinTrim(project.cover?.timeMs ?? 0, project.clips[0].trim, durationMs), {
      exact: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the tool opens
  }, []);
  return (
    <CoverPicker
      editor={editor}
      uri={uri}
      durationMs={durationMs}
      preview={false}
      frameAspect={info.uprightHeight > 0 ? info.uprightWidth / info.uprightHeight : 1}
      onScrub={(ms) => player?.seek(ms)}
    />
  );
}

export const coverTool: EditorTool = {
  id: 'cover',
  label: 'Cover',
  icon: 'cover',
  kinds: ['video'],
  Panel: CoverPanel,
  hideTimeline: true,
};
