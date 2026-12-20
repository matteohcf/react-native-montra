import { forwardRef, useImperativeHandle, useState, type ForwardedRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './text';
import {
  createImageProject,
  fromNative,
  processImage,
  type ImageResult,
  type MediaInfo,
  type MediaSource,
  type MontraError,
  type OutputOptions,
} from '@react-native-montra/core';
import { SourceGate } from './chrome';
import { Cropper, type CropperProps } from './Cropper';
import { IconButton, Slot, TopBar, type TopBarSlotProps } from './EditorShell';
import { BehindSheet, SavingSheet } from './ExportSheet';
import { useBackHandler } from './useBackHandler';
import { useInsets } from './insets';
import { MontraThemeProvider, useMontraTheme, useStrings, type ThemeOverrides } from './theme';
import { useEditor, type Editor } from './useEditor';
import { useAlive } from './useAlive';

export type ImageCropperHandle = {
  editor: Editor;
  // Same as pressing Done.
  done(): Promise<void>;
};

export type ImageCropperProps = {
  source: string | MediaSource;
  onDone: (result: ImageResult) => void;
  onCancel?: () => void;
  // Android back calls onCancel. Pass false, or tie it to screen focus, when your navigator owns back.
  handleBack?: boolean;
  onError?: (error: MontraError) => void;
  // Output width / height; undefined is free. A circle forces 1.
  aspect?: number;
  shape?: 'rect' | 'circle';
  // e.g. { maxDimension: 1024, format: 'auto' } keeps a logo's transparency.
  output?: Partial<OutputOptions>;
  // Shows rotate and mirror buttons.
  rotate?: boolean;
  doneLabel?: string;
  theme?: ThemeOverrides;
  renderHandle?: CropperProps['renderHandle'];
  // Replaces the top bar; `history` is always undefined here.
  renderTopBar?: (props: TopBarSlotProps) => ReactNode;
  style?: StyleProp<ViewStyle>;
};

// A crop-only screen: profile photos, logos, banners, documents.
export const ImageCropper = forwardRef<ImageCropperHandle, ImageCropperProps>(
  function ImageCropper(props, ref) {
    const content = (
      <SourceGate
        source={props.source}
        kind="image"
        onCancel={props.onCancel}
        onError={props.onError}
        style={props.style}
      >
        {(uri, info) => <ImageCropperBody key={uri} {...props} uri={uri} info={info} handleRef={ref} />}
      </SourceGate>
    );
    return props.theme ? <MontraThemeProvider theme={props.theme}>{content}</MontraThemeProvider> : content;
  },
);

function ImageCropperBody({
  uri,
  info,
  onDone,
  onCancel,
  handleBack = true,
  onError,
  aspect: requestedAspect,
  shape = 'rect',
  output,
  rotate = true,
  doneLabel,
  renderHandle,
  renderTopBar,
  style,
  handleRef,
}: ImageCropperProps & { uri: string; info: MediaInfo; handleRef: ForwardedRef<ImageCropperHandle> }) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const insets = useInsets();
  const size = output?.size;
  const aspect = shape === 'circle' ? 1 : (requestedAspect ?? (size && size.width / size.height));
  const editor = useEditor(
    { ...createImageProject({ uri, info }), output: { format: 'jpeg', ...output } },
    { aspect },
  );
  const [busy, setBusy] = useState(false);
  // Not refs: save runs from the top bar slot, which is called during render.
  const [flags] = useState(() => {
    let saving = false;
    return { begin: () => !saving && (saving = true), end: () => void (saving = false) };
  });
  const alive = useAlive();

  const save = async () => {
    if (!flags.begin()) return;
    setBusy(true);
    try {
      const result = await processImage(editor.getProject());
      if (alive()) onDone(result);
    } catch (e) {
      if (alive()) onError?.(fromNative(e));
    } finally {
      flags.end();
      if (alive()) setBusy(false);
    }
  };

  useImperativeHandle(handleRef, () => ({ editor, done: save }));

  useBackHandler(() => {
    if (busy) return true;
    if (!onCancel) return false;
    onCancel();
    return true;
  }, handleBack);

  const transform = editor.project.clips[0].transform;
  const changed =
    aspect === undefined ? !!transform.crop || transform.rotation !== 0 || transform.flipH : true;

  const topBar: TopBarSlotProps = { onCancel, onSave: save, saveLabel: doneLabel ?? strings.done, busy };

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: theme.colors.background, paddingTop: insets.top, paddingBottom: insets.bottom },
        style,
      ]}
    >
      <BehindSheet hidden={!!busy}>
        {renderTopBar ? <Slot render={renderTopBar} props={topBar} /> : <TopBar {...topBar} />}

        <View style={styles.stage}>
          <Cropper
            editor={editor}
            info={info}
            aspect={aspect}
            shape={shape}
            renderHandle={renderHandle}
            style={styles.cropper}
          />
        </View>

        <View style={styles.bottomBar}>
          {rotate ? (
            <View style={styles.row}>
              <IconButton icon="rotateLeft" label={strings.rotateCcw} onPress={() => editor.rotate('ccw')} />
              <IconButton icon="flipH" label={strings.flipHShort} onPress={() => editor.flip('h')} />
            </View>
          ) : (
            <View />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.resetCrop}
            accessibilityState={{ disabled: !changed }}
            disabled={!changed}
            onPress={editor.reset}
            hitSlop={8}
            style={({ pressed }) => [styles.reset, { opacity: !changed ? 0.35 : pressed ? 0.6 : 1 }]}
          >
            <Text style={{ color: theme.colors.text, fontSize: theme.fontSize, fontWeight: '600' }}>
              {strings.reset}
            </Text>
          </Pressable>
        </View>
      </BehindSheet>
      {busy && <SavingSheet />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  stage: { flex: 1 },
  // Corner handles stay clear of the Android back-gesture zone at the screen edges.
  cropper: { position: 'absolute', top: 16, right: 28, bottom: 16, left: 28 },
  bottomBar: {
    height: 72,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  row: { flexDirection: 'row', gap: 12 },
  reset: { paddingHorizontal: 12, height: 36, justifyContent: 'center' },
});
