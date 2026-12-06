import { NitroModules } from 'react-native-nitro-modules';
import type { Engine } from './specs/Engine.nitro';

export const engine = NitroModules.createHybridObject<Engine>('Engine');
