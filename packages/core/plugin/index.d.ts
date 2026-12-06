type PropertiesItem = { type: 'property'; key: string; value: string } | { type: 'comment'; value: string };

export type MontraPluginProps = {
  // iOS NSPhotoLibraryUsageDescription, needed to read `ph://` sources. Ignored when the app already sets one.
  photosPermission?: string | false;
};

declare const withMontra: {
  <T extends object>(config: T, props?: MontraPluginProps | void): T;
  raiseGradleProperties(items: PropertiesItem[]): PropertiesItem[];
  raisePodfileProperties(props: Record<string, string>): Record<string, string>;
  applyPhotosPermission(
    plist: Record<string, unknown>,
    value: string | false | undefined,
  ): Record<string, unknown>;
};
export default withMontra;
