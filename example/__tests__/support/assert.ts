import { MontraError, type MontraErrorCode } from '@react-native-montra/core';

export async function rejectsWith(promise: Promise<unknown>, code: MontraErrorCode): Promise<void> {
  try {
    await promise;
  } catch (e) {
    if (!(e instanceof MontraError)) throw new Error(`expected MontraError(${code}), got ${String(e)}`);
    if (e.code !== code) throw new Error(`expected ${code}, got ${e.code}: ${e.message}`);
    return;
  }
  throw new Error(`expected rejection with ${code}, but it resolved`);
}
