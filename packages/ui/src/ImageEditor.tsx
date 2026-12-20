import { forwardRef, useImperativeHandle, useRef, useState, type ForwardedRef } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import {
  createImageProject,
  fromNative,
  processImage,
  type EditProject,
  type ImageResult,
  type MediaInfo,
  type MediaSource,
  type MontraError,
  type OutputOptions,
} from '@react-native-montra/core';
import { SourceGate } from './chrome';
import { EditorShell, useDiscardGuard, type ChromeSlots } from './EditorShell';
import { SavingSheet } from './ExportSheet';
import { MontraThemeProvider, type ThemeOverrides } from './theme';
import { resolveCropConfig, type CropConfig, type EditorTool } from './tools';
import { useResolvedTools, withOutputSize, type CropSlots } from './tools/resolve';
import { hasEdits } from './editor';
import { useEditor, type Editor } from './useEditor';
import { useAlive } from './useAlive';

export type ImageEditorHandle = {
  editor: Editor;
  // Same as pressing Save.
  done(): Promise<void>;
};

export type ImageEditorProps = {
  source: string | MediaSource;
  onDone: (result: ImageResult) => void;
  onCancel?: () => void;
  // Android back closes the open tool, then calls onCancel. Pass false, or tie it to screen focus, when your navigator owns back.
  handleBack?: boolean;
  onError?: (error: MontraError) => void;
  // Initial output options; the format and quality can be changed in the editor.
  output?: Partial<OutputOptions>;
  theme?: ThemeOverrides;
  // Defaults to imageTools; add, remove or reorder freely.
  tools?: EditorTool[];
  initialTool?: string;
  saveLabel?: string;
  // Aspect ratios offered, a locked aspect (banners, avatars) or a circle mask.
  crop?: Pick<CropConfig, 'aspectRatios' | 'aspect' | 'shape'>;
  slots?: CropSlots & ChromeSlots;
  style?: StyleProp<ViewStyle>;
};

// A complete photo editor: crop, rotate and flip, output format and quality.
export const ImageEditor = forwardRef<ImageEditorHandle, ImageEditorProps>(function ImageEditor(props, ref) {
  const content = (
    <SourceGate
      source={props.source}
      kind="image"
      onCancel={props.onCancel}
      onError={props.onError}
      style={props.style}
    >
      {(uri, info) => <ImageEditorBody key={uri} {...props} uri={uri} info={info} handleRef={ref} />}
    </SourceGate>
  );
  return props.theme ? <MontraThemeProvider theme={props.theme}>{content}</MontraThemeProvider> : content;
});

function ImageEditorBody({
  uri,
  info,
  onDone,
  onCancel,
  handleBack,
  onError,
  output,
  tools,
  initialTool,
  saveLabel,
  crop: requestedCrop,
  slots,
  style,
  handleRef,
}: ImageEditorProps & { uri: string; info: MediaInfo; handleRef: ForwardedRef<ImageEditorHandle> }) {
  const crop = withOutputSize(requestedCrop, output?.size);
  const editor = useEditor(
    { ...createImageProject({ uri, info }), output: { format: 'jpeg', ...output } },
    { aspect: resolveCropConfig(crop).aspect },
  );
  const [busy, setBusy] = useState(false);
  const available = useResolvedTools('image', tools, crop, slots);

  const saving = useRef(false);
  const alive = useAlive();

  const save = async (project: EditProject) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      const result = await processImage(project);
      if (alive()) onDone(result);
    } catch (e) {
      if (alive()) onError?.(fromNative(e));
    } finally {
      saving.current = false;
      if (alive()) setBusy(false);
    }
  };

  useImperativeHandle(handleRef, () => ({
    editor,
    done: () => {
      editor.commit();
      return save(editor.getProject());
    },
  }));

  const discard = useDiscardGuard(() => hasEdits(editor.getState()), onCancel);

  return (
    <EditorShell
      kind="image"
      editor={editor}
      uri={uri}
      info={info}
      tools={available}
      initialTool={initialTool}
      onSave={save}
      onCancel={discard}
      handleBack={handleBack}
      saveLabel={saveLabel}
      busy={busy}
      style={style}
      slots={slots}
    >
      {busy && <SavingSheet />}
    </EditorShell>
  );
}
