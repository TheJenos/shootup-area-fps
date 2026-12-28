import { useSyncExternalStore } from 'react';
import { inputName, padState, type PadState } from '../game/gamepad';
import type { Action } from '../game/settings';
import { useSettings } from './SettingsPanel';

export const usePad = (): PadState => useSyncExternalStore(padState.subscribe, padState.get);

/** What to press for an action, following the bindings and whether a controller is in use */
export function useInputName(): (action: Action) => string {
  useSettings();
  usePad();
  return inputName;
}
