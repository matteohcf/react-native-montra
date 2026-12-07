# Translations

Each language is one file in [packages/ui/src/locales](../../packages/ui/src/locales), typed as `Strings`, so TypeScript rejects a missing key.

## The device language on iOS

iOS can report the app's language rather than the device's: an app that declares only English (`CFBundleLocalizations` in Info.plist, or Xcode's Localizations) may get English from `Intl` on an Italian iPhone. Declare the languages you support there, or, simplest, pass the language your app already uses: `theme={{ locale: i18n.language }}`.

## Fixing a word

Edit the pack and open a pull request. Say which platform wording you followed: the iOS and Android photo apps are the reference.

## Adding a language

1. Copy `it.ts` to `<tag>.ts`, using a BCP 47 tag (`ca`, `pt-PT`, `sr-Latn`), and translate every value.
2. Register it in [locales.ts](../../packages/ui/src/locales.ts).
3. Add the tag to `TAGS` in [locales.test.ts](../../packages/ui/src/__tests__/locales.test.ts).
4. Run `yarn workspace @react-native-montra/ui test`.

## Rules

- **Buttons** are one short verb: the word the platform uses ("Save", "Done", "Cancel").
- **Accessibility labels** are full phrases: a screen reader reads them aloud.
- **Short rotate labels** (`rotateCcwShort` … `flipVShort`) sit under icons: one short word.
- **Functions** must include their argument, e.g. `cancelTool: (tool) => \`Annulla ${tool}\``. `frameEarlier(edge)` receives the translated `start` or `end`.
- **Spaces.** Write a non-breaking space as `\u00a0` (French `50\u00a0%`): the linter rejects invisible characters.
- **Right-to-left** languages need no layout work: see [recipes.md](./recipes.md#your-language).

## Packs that need a native speaker

The first versions were machine-drafted. These keys are the least certain:
- `trimStart`, `trimEnd`, `frameEarlier`, `frameLater` in fi, hu, ko, he, th, id;
- `tools.trim` versus `tools.crop` in es, tr, el, ro, he;
- the short rotate labels in ja, hu, vi.
