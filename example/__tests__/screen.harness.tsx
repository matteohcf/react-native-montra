import { View } from 'react-native';
import { describe, expect, it } from 'react-native-harness';
import { render } from './support/render';
import { eventually, screenQuadrants, type Measurable } from './support/screen';

const box = { width: 200, height: 200 };

function Quadrants({ viewRef }: { viewRef: (view: Measurable | null) => void }) {
  const cell = (backgroundColor: string) => <View style={{ width: 100, height: 100, backgroundColor }} />;
  return (
    <View ref={viewRef} style={[box, { flexDirection: 'row', flexWrap: 'wrap' }]}>
      {cell('red')}
      {cell('#00ff00')}
      {cell('blue')}
      {cell('white')}
    </View>
  );
}

describe('screen', () => {
  it('screen sampling reads a plain view', async () => {
    let view: Measurable | null = null;
    await render(<Quadrants viewRef={(v) => (view = v)} />);
    const want = { tl: 'red', tr: 'green', bl: 'blue', br: 'white' } as const;
    expect(await eventually(() => screenQuadrants(view!), want)).toEqual(want);
  });
});
