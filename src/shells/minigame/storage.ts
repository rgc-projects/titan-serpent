import type { KeyValueStorageLike } from '@rgc/game-kit/sdk';

export interface MiniGameStorageApi {
  getStorageSync?: (key: string) => unknown;
  setStorageSync?: (key: string, value: string) => void;
  removeStorageSync?: (key: string) => void;
}

/** Only supply the host primitives. The SDK owns serialization, backup rotation and recovery. */
export function miniGameStorage(host?: MiniGameStorageApi): KeyValueStorageLike | undefined {
  if (!host?.getStorageSync || !host.setStorageSync || !host.removeStorageSync) return undefined;
  return {
    getItem(key) {
      const value = host.getStorageSync!(key);
      return typeof value === 'string' && value ? value : null;
    },
    setItem: (key, value) => host.setStorageSync!(key, value),
    removeItem: key => host.removeStorageSync!(key),
  };
}
