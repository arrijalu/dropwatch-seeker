# fixtures/ — tabel regresi 10 mint

Dibekukan sebelum mesin putusan ditulis (10 Des, plan D/F-03). Uji memakai snapshot
input beku tanpa jaringan. `TEST[n]` = Base58 dari `bytes(32, n)` — alamat fixture
offline, bukan token nyata.

Kasus yang dibekukan (plan C):
1. USDC asli EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v → VERIFIED
2. USDC-SOL USDC2yom19PGXYCNYSbj7K5je9shQLQ7wfDkcdXyqeB → IMPERSONATION_RISK
3. BONK asli DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 → VERIFIED
4. BonkAI / lets-bonk-ai → (lihat plan C tabel fixture)
5–10. bUSDC, karakter full-width, ID konflik, 403/429, referensi ambigu, null sah vs lookup gagal.