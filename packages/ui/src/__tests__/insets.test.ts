import { screenPadding } from '../insets';

jest.mock('react-native-safe-area-context', () => ({ SafeAreaInsetsContext: {} }));

describe('screenPadding', () => {
  it('keeps the editor clear of every system bar, including side bars in landscape', () => {
    expect(screenPadding({ top: 24, right: 48, bottom: 0, left: 0 })).toEqual({
      paddingTop: 24,
      paddingRight: 48,
      paddingBottom: 0,
      paddingLeft: 0,
    });
  });
});
