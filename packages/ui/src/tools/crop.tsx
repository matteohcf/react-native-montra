import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../text';
import { AspectRatioPicker, type AspectRatio } from '../AspectRatioPicker';
import { cropForAspect } from '../crop';
import { Cropper, type CropperProps } from '../Cropper';
import { aspectAfterRotation } from '../editor';
import { useToolState } from '../EditorShell';
import { useMontraTheme, useStrings } from '../theme';
import type { EditorTool, ToolProps } from './types';

// The locked aspect is remembered with the rotation it was chosen at: a quarter turn later inverts it.
function useCropAspect(
  editor: ToolProps['editor'],
): [number | undefined, (aspect: number | undefined) => void] {
  const rotation = editor.project.clips[0].transform.rotation;
  const [saved, setSaved] = useToolState<{ aspect?: number; rotation: number }>('crop.aspect', { rotation });
  return [
    aspectAfterRotation(saved.aspect, saved.rotation, rotation),
    (aspect) => setSaved({ aspect, rotation }),
  ];
}

export type CropConfig = Pick<CropperProps, 'renderHandle' | 'renderOverlay'> & {
  // The chips offered; default defaultAspectRatios.
  aspectRatios?: AspectRatio[];
  // Fixed output width / height, no picker. The editors also lock it in useEditor so rotate keeps it.
  aspect?: number;
  // 'circle' implies aspect 1.
  shape?: 'rect' | 'circle';
};

export function resolveCropConfig(config: CropConfig = {}): CropConfig {
  return config.shape === 'circle' ? { ...config, aspect: 1 } : config;
}

// A crop tool with custom ratios, a locked aspect, a circle mask or custom handles.
export function createCropTool(input: CropConfig = {}): EditorTool {
  const config = resolveCropConfig(input);
  const locked = config.aspect !== undefined;

  function CropPanel({ editor, info }: ToolProps) {
    const theme = useMontraTheme();
    const strings = useStrings();
    const [aspect, setAspect] = useCropAspect(editor);
    const enabled = locked || !!editor.project.clips[0].transform.crop;
    return (
      <View style={styles.column}>
        {!locked && (
          <AspectRatioPicker
            value={aspect}
            ratios={config.aspectRatios}
            onChange={(value) => {
              setAspect(value);
              // Free unlocks the frame and keeps the current crop.
              if (value !== undefined)
                editor.setCrop(cropForAspect(editor.getProject().clips[0].transform, info, value));
            }}
          />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={strings.resetCrop}
          disabled={!enabled}
          onPress={() => {
            if (!locked) setAspect(undefined);
            // With a lock the editor refits the aspect.
            editor.setCrop(undefined);
          }}
          style={({ pressed }) => [styles.reset, { opacity: !enabled ? 0.35 : pressed ? 0.6 : 1 }]}
        >
          <Text style={{ color: theme.colors.text, fontSize: theme.fontSize - 1, fontWeight: '600' }}>
            {strings.reset}
          </Text>
        </Pressable>
      </View>
    );
  }

  function CropStage({ editor, info }: ToolProps) {
    const [chosen] = useCropAspect(editor);
    return (
      <Cropper
        editor={editor}
        info={info}
        aspect={locked ? config.aspect : chosen}
        shape={config.shape}
        style={styles.stage}
        renderHandle={config.renderHandle}
        renderOverlay={config.renderOverlay}
      />
    );
  }

  return {
    id: 'crop',
    label: 'Crop',
    icon: 'crop',
    kinds: ['video', 'image'],
    Panel: CropPanel,
    Stage: CropStage,
  };
}

export const cropTool = createCropTool();

const styles = StyleSheet.create({
  // Corner handles stay clear of the Android back-gesture zone at the screen edges.
  stage: { position: 'absolute', top: 16, right: 16, bottom: 16, left: 16 },
  column: { gap: 4 },
  reset: { alignSelf: 'center', paddingHorizontal: 16, height: 28, justifyContent: 'center' },
});
