import { createMMKV } from 'react-native-mmkv';

/**
 * Installation session id: a stable per-install identifier bound to SIWS nonces
 * by the guard backend (plan B: "nonce diikat ke sesi instalasi").
 */
const STORAGE_ID = 'penjaga-kiriman-guard';
const INSTALLATION_ID_KEY = 'installation-id';

const storage = createMMKV({ id: STORAGE_ID });

export function getInstallationId(): string {
  let id = storage.getString(INSTALLATION_ID_KEY);
  if (!id) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    storage.set(INSTALLATION_ID_KEY, id);
  }
  return id;
}