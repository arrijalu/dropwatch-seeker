# packages/verdict — mesin putusan lima tahap

Scaffold Hari-1 saja. PLAN-V2.md melarang fitur produk sebelum gerbang APK Day lulus;
mesin putusan (Inventaris/nilai, Identitas, Kedalaman, Harga/riwayat, Asal transfer)
dan tabel fixture 10 mint dibekukan pada 10 Des (Hari 2, plan D).

Kontrak yang akan diimplementasikan (ringkasan plan C):
- Tahap 1 `GET /onchain/wallets/{address}/balances` — Inventaris/nilai laporan.
- Tahap 2 `GET /onchain/networks/solana/tokens/multi/{addresses}?include=composition` — Identitas.
- Tahap 3 pool/komposisi — Kedalaman.
- Tahap 4 trades/OHLCV — Harga/riwayat.
- Tahap 5 transfers/getSignaturesForAddress — Asal transfer.
- Putusan: VERIFIED / IMPERSONATION_RISK / UNLISTED_NO_MARKET / INSUFFICIENT_DATA.