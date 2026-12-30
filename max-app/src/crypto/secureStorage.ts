import { Capacitor } from '@capacitor/core';

const AUTO_KEY_STORAGE = 'max_device_auto_passphrase_v1';

interface SecureStoragePlugin {
  get(opts: { key: string }): Promise<{ value: string | null }>;
  set(opts: { key: string; value: string }): Promise<void>;
  remove(opts: { key: string }): Promise<void>;
}

function getNativeSecurePlugin(): SecureStoragePlugin | null {
  if (!Capacitor.isNativePlatform()) return null;
  const plugins = (window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor?.Plugins;
  const candidate = plugins?.SecureStoragePlugin ?? plugins?.Preferences;
  if (candidate && typeof (candidate as SecureStoragePlugin).get === 'function') {
    return candidate as SecureStoragePlugin;
  }
  return null;
}

export async function getAutoPassphrase(): Promise<string | null> {
  const native = getNativeSecurePlugin();
  if (native) {
    try {
      const { value } = await native.get({ key: AUTO_KEY_STORAGE });
      if (value) return value;
    } catch {
      // Fall through to localStorage
    }
  }
  return localStorage.getItem(AUTO_KEY_STORAGE);
}

export async function setAutoPassphrase(value: string): Promise<void> {
  const native = getNativeSecurePlugin();
  if (native) {
    try {
      await native.set({ key: AUTO_KEY_STORAGE, value });
    } catch {
      // Fall through to localStorage
    }
  }
  localStorage.setItem(AUTO_KEY_STORAGE, value);
}

export async function clearAutoPassphrase(): Promise<void> {
  const native = getNativeSecurePlugin();
  if (native) {
    try {
      await native.remove({ key: AUTO_KEY_STORAGE });
    } catch {
      // Ignore
    }
  }
  localStorage.removeItem(AUTO_KEY_STORAGE);
}
