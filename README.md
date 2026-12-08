# Penjaga Kiriman

Sambungkan wallet sekali; saat mint baru terdeteksi, ponsel memberi putusan awal dan
menunjukkan alasannya sebelum kamu berinteraksi.

sign = tanda tangan pesan (SIWS), bukan transaksi

## Status

Day-1 gate (APK Day, 8 Des 2026) — lihat `BUILD-REPORT-DAY1.md` di workspace build.
Tidak ada fitur produk sebelum gerbang ini lulus (PLAN-V2.md bagian B dan D).

## Struktur

- `apps/mobile` — aplikasi Expo/React Native (template resmi `expo-kit-wallet` dari
  `npx solana-mobile@latest create`, CLI solana-mobile 0.6.0; Expo SDK 58,
  React Native 0.88). Package Android dikunci: **id.penjagakiriman.app**.
- `services/guard` — backend Node/TypeScript minimal: challenge SIWS + verifikasi
  Ed25519 (`src/siws.ts`, `src/server.ts`) dan pengirim FCM HTTP v1 langsung
  (`src/fcm-sender.ts`, siap tetapi terblokir menunggu proyek Firebase milik owner).
- `packages/verdict` — mesin putusan lima tahap (Hari 2 ke atas; baru scaffold).
- `fixtures/` — tabel regresi 10 mint (dibekukan 10 Des; baru scaffold).

## Build release (lokal, plan B)

Prasyarat: JDK 17, Android SDK (platform android-35, build-tools 35.0.1),
keystore tim di luar repo (`/home/hermes/keystores/`, mode 600).

```bash
cd apps/mobile
npx expo prebuild --platform android   # applying plugins/with-release-signing.js
cd android && ./gradlew assembleRelease
```

Tanda tangan release disuntikkan oleh config plugin `plugins/with-release-signing.js`;
jalur keystore dan password dibaca dari environment (`PK_KEYSTORE_PATH`,
`PK_KEYSTORE_PASSWORD`/`PK_KEYSTORE_PASSWORD_FILE`), tidak pernah dari repo.
`expo-dev-client` sudah dihapus dari konfigurasi rilis.

Verifikasi artefak:

```bash
$ANDROID_HOME/build-tools/35.0.1/apksigner verify --print-certs \
  apps/mobile/android/app/build/outputs/apk/release/app-release.apk
```

## SIWS (gerbang Day-1)

Satu tombol di Beranda (`apps/mobile/src/features/guard/wallet-feature-guard-gate.tsx`):

1. Asosiasi MWA bila belum terhubung.
2. `POST /api/siws/challenge` ke guard backend — domain, URI HTTPS, statement
   "Aktivasi penjagaan Penjaga Kiriman. Tidak mengirim transaksi.", nonce 16 byte,
   kedaluwarsa 5 menit, terikat sesi instalasi.
3. Satu panggilan MWA `authorize`/`signIn` dengan `sign_in_payload`
   (chain `solana:mainnet`).
4. Backend memverifikasi Ed25519 terhadap byte pesan dan signature asli, mencocokkan
   domain/URI/nonce/waktu, dan mengonsumsi nonce sekali secara atomik.

Menjalankan backend:

```bash
cd services/guard
npm install
node --experimental-strip-types src/server.ts   # http://127.0.0.1:8787
```

Flag memo fallback: `ENABLE_MEMO_FALLBACK=false` (mati; opsi transaksi Memo 0 lamport
hanya di belakang flag ini dan tidak aktif otomatis — lihat PLAN-V2.md bagian B).

## Firebase/FCM

Satu jalur push: FCM HTTP v1 langsung (`services/guard/src/fcm-sender.ts`).
Membuat proyek Firebase membutuhkan akun Google owner — blocker bernama, lihat
laporan Day-1. Channel `arrivals` dengan visibilitas layar kunci PRIVATE,
izin `POST_NOTIFICATIONS`, dan pengambilan token `getDevicePushTokenAsync`
disiapkan untuk Hari 2.