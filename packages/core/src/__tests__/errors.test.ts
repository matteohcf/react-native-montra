import { fromNative, MontraError } from '../errors';

describe('fromNative', () => {
  it('parses the native code convention', () => {
    const e = fromNative(new Error('montra/CANCELLED: user cancelled'));
    expect(e).toBeInstanceOf(MontraError);
    expect(e.code).toBe('CANCELLED');
    expect(e.message).toBe('user cancelled');
  });

  it('maps unknown shapes to UNKNOWN and keeps the original message', () => {
    const e = fromNative(new Error('boom'));
    expect(e.code).toBe('UNKNOWN');
    expect(e.nativeMessage).toBe('boom');
  });

  it('maps unknown codes to UNKNOWN', () => {
    expect(fromNative(new Error('montra/NOPE: x')).code).toBe('UNKNOWN');
  });

  it('finds the code inside a wrapped native message', () => {
    expect(fromNative(new Error('Error: montra/SOURCE_NOT_FOUND: missing')).code).toBe('SOURCE_NOT_FOUND');
  });

  it('returns MontraError instances unchanged', () => {
    const original = new MontraError('INVALID_PROJECT', 'bad');
    expect(fromNative(original)).toBe(original);
  });

  it('handles non-Error values', () => {
    expect(fromNative('montra/ENCODER_FAILED: x').code).toBe('ENCODER_FAILED');
  });
});
