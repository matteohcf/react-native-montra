import { View } from 'react-native';
import { RotateControls } from '../RotateControls';
import { StraightenDial } from '../StraightenDial';
import type { EditorTool, ToolProps } from './types';

function RotatePanel({ editor }: ToolProps) {
  return (
    <View style={{ gap: 16 }}>
      <StraightenDial editor={editor} />
      <RotateControls editor={editor} />
    </View>
  );
}

export const rotateTool: EditorTool = {
  id: 'rotate',
  label: 'Rotate',
  icon: 'rotate',
  kinds: ['video', 'image'],
  Panel: RotatePanel,
};
