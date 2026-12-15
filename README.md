# DropWatch — a guard for unsolicited Solana tokens

*An unfamiliar token lands in your Solana wallet. Get a ping with the CoinGecko mint and pool check.*

**Connect your wallet once. When a new mint lands in it, your phone pushes an
evidence-backed first verdict — before you tap any claim link, swap, or approve.**

Most token checkers are pull tools: you notice a strange token, copy its mint,
paste it into a scanner, and hope you picked the right address. DropWatch
inverts that. A server-side watcher notices the arrival, judges the mint against
CoinGecko evidence, and pushes the verdict to your lock screen. You never paste
anything, and nothing is signed when a token arrives.

> sign = tanda tangan pesan (SIWS), bukan transaksi
> ("sign" = signing a message via Sign In With Solana, not a transaction.)

Built for the CoinGecko Long Tail hackathon, **Seeker (native Android)** track.
Android package: **`id.dropwatch.app`**, scaffolded from the official
Solana Mobile template **`expo-kit-wallet`** (`npx solana-mobile@latest create`,
CLI 0.6.0; Expo SDK 58, React Native 0.88).

## Download — APK + demo video

- **Release:** https://github.com/arrijalu/dropwatch-seeker/releases/tag/v0.2.0-15dec
- **APK (dual-ABI arm64-v8a + x86_64, cream manifest UI):** https://github.com/arrijalu/dropwatch-seeker/releases/download/v0.2.0-15dec/dropwatch-15dec-cream-dual.apk
  SHA-256 `6ebeb4eb4a7e44f199246c2746cc29e6d023749a9b8b94a904deeeaa17e98266`, package `id.dropwatch.app`
- **Demo video (80s, cream manifest UI):** https://github.com/arrijalu/dropwatch-seeker/releases/download/v0.2.0-15dec/dropwatch-demo-v4-cream.mp4

Demonstrated with a simulated arrival and live CoinGecko pool data
("Simulated arrival · live pool data", verdict `no_threshold_hit`).
A natural arrival has not been observed; physical Seeker hardware has
not been tested.

## Status — read this first

Honest state as of 14 Dec 2026. This repo is **not** a finished product yet;
the table below is the contract for what a judge can and cannot repeat today.

| Piece | State |
| --- | --- |
| Release APK builds locally, opens without Metro/Expo Go | ✅ dual-ABI (arm64-v8a + x86_64) release APK built 14 Dec, package `id.dropwatch.app`, cleartext off, signed with team keystore kept outside the repo; clean-installed on Android 15 emulator |
| SIWS connect + sign via Mobile Wallet Adapter, backend Ed25519 verification | ✅ proven from the release APK on emulator (Fake Wallet): challenge → sign → backend VERIFIED → watcher REGISTERED → app shows Dijaga. Backend at https://penjaga.40-160-99-102.sslip.io (healthz public). Physical Seeker wallet not yet tested |
| Watcher registration + 60 s poll loop | ✅ registration persisted server-side, poll loop running. ✅ CoinGecko bridge demonstrated 14 Dec: simulated arrival (`fixture_diff`, labelled “Simulated arrival · live pool data”) → live CoinGecko pool data → verdict `no_threshold_hit` → signed verdict POST (202) → FCM shade notification; bad signature 401, duplicate deduped. ⚠️ A natural arrival has not been observed yet |
| Verdict engine (5-stage CoinGecko evidence) | ✅ pool-v1 bridge verdict live (reserve/FDV/volume/txns/age flags; ≥2 flags = caution, no eligible pool = insufficient_data, otherwise no_threshold_hit — never “safe”); full 5-stage identity engine in `packages/verdict` is still design |
| FCM push (direct HTTP v1, no Expo Push) | ✅ proven on emulator with the final APK: device token registered to backend, backend test push via FCM HTTP v1 displayed in the shade while the app process was killed, tap opened the labelled replay detail. This proves push transport + tap routing, not automatic arrival alerts |
| Replay detail (local fixture, no wallet/network) | ✅ in app, labelled `Replay lokal · bukan data live atau notifikasi`, mint/pool scope mismatch shown with scope labels |

Anything marked ⏳/⚠️ is described below as **design**, not as shipped behaviour.

## The problem it solves

Wallets routinely receive unsolicited tokens with tempting displayed values —
look-alike tickers (a fake "USDC"), airdrop bait, dust with a claim link in the
metadata. The displayed value comes from a pool the sender may control. The
dangerous moment is the first interaction, and it happens on the phone, minutes
after the token lands — exactly when a paste-a-mint scanner is not open.

DropWatch watches for that moment instead:

1. **Activate once** with SIWS (message signature, no transaction, no fee).
2. The watcher polls Solana RPC for both token programs (SPL Token and
   Token-2022) and diffs complete balance snapshots; a mint going
   zero/absent → positive is an *arrival*. The initial baseline never pushes.
3. Each arrival is judged against CoinGecko evidence (below) within seconds.
4. An FCM push carries the verdict; lock-screen content stays private
   (channel `arrivals`, `VISIBILITY_PRIVATE`). Tapping opens the arrival's
   Detail screen with the full evidence. No swap, burn, approve, claim, or
   signature is ever requested on arrival.

## Verdicts

| Code | Meaning |
| --- | --- |
| `VERIFIED` | Mint matches the CoinGecko reference asset for that ticker. Identity only — it does **not** guarantee a sell price or safety. |
| `IMPERSONATION_RISK` | Ticker resembles a reference asset (USDC/BONK/USDT/JUP, incl. variants like `xUSDC`, `BONKAI`) but the mint differs from the reference mint. Don't use claim links. |
| `UNLISTED_NO_MARKET` | No CoinGecko listing and no pool found within coverage, after complete lookups. |
| `INSUFFICIENT_DATA` | Evidence incomplete (lookup failed, ambiguous reference, thin data). Check before interacting. |

The engine never prints the word "scam". Market support is judged separately
from identity: a pool's reported `reserve_in_usd` is not trusted on its own —
the design requires the mint's indexed token reserve, real-USDC-side liquidity
(≥ US$10k and ≥ 90% of pool reserve), ≥ 5 unique traders and ≥ 10 trades/24 h,
fresh trade evidence, and a price cross-check that rejects self-referential
pools.

**Worked example (audit snapshot, replayed in the demo feed):** a token
labelled USDC-SOL (mint `USDC2yom19PGXYCNYSbj7K5je9shQLQ7wfDkcdXyqeB`) has an
indexed pool reporting **US$212.3M** `reserve_in_usd`, while the mint's total
indexed token reserve is **US$109.94** and it has no CoinGecko coin ID.
Verdict: `IMPERSONATION_RISK` — "a market exists, but the real liquidity is
about US$110." Figures are a dated audit snapshot, not a live quote.

## Roles: CoinGecko and Solana

**CoinGecko (Analyst API, server-side only)** supplies the evidence:

- Wallet balances / displayed value reconciliation
  (`/onchain/wallets/{address}/balances`, Analyst-only).
- Mint identity: coin ID + platform mapping (`/coins/list?include_platform=true`,
  `/onchain/networks/solana/tokens/multi/{addresses}?include=composition`,
  contract lookup fallback).
- Market depth: pools, reserve composition, unique traders, volume
  (`/onchain/networks/solana/tokens/{mint}/pools`).
- Price history: pool trades + OHLCV (`/onchain/networks/solana/pools/{pool}/trades|ohlcv`).
- Transfer origin (`/onchain/networks/solana/wallets/{address}/transfers`).

The API key lives **only** in the backend environment — never in the APK,
never in this repo. A keyless Demo mode is designed (RPC-only detection,
≤ 6 CoinGecko calls per arrival) so the flow degrades instead of dying.

**Solana** supplies the trust surface:

- **Mobile Wallet Adapter (MWA)** for wallet connection on Seeker/Android.
- **SIWS** for activation: one `authorize` call with `sign_in_payload`
  (chain `solana:mainnet`, statement "Aktivasi penjagaan DropWatch.
  Tidak mengirim transaksi.", 16-byte nonce, 5-minute expiry). The backend
  verifies the Ed25519 signature over the original message bytes, matches
  domain/URI/nonce/expiry, and consumes the nonce atomically, once.
- **RPC** `getTokenAccountsByOwner` for SPL Token + Token-2022 snapshot diffs
  (60 s interval; detection never waits on CoinGecko pagination).

## Architecture (target; see Status for what's built)

```
┌─────────────────────────────┐        ┌──────────────────────────────────┐
│ Android app (Expo/RN)       │  SIWS  │ Guard backend (Node/TypeScript)  │
│ id.dropwatch.app       │◄──────►│ services/guard                   │
│ - MWA connect + SIWS sign   │  HTTPS │ - SIWS challenge + Ed25519 verify│
│ - FCM device token          │        │ - Watcher: RPC snapshot diff     │
│ - Home/Arrivals/Detail/     │        │ - Verdict engine (packages/      │
│   Settings, replay feed     │        │   verdict) ← CoinGecko Analyst   │
└──────────────▲──────────────┘        │ - FCM HTTP v1 sender (direct)    │
               │ push (private         └──────────────┬───────────────────┘
               │ lock screen)                         │ RPC / CoinGecko
        Firebase Cloud Messaging            Solana mainnet · CoinGecko API
```

Repo layout: `apps/mobile` (app), `services/guard` (backend),
`packages/verdict` (verdict engine), `fixtures/` (10-mint regression table).
Capacity by design: max 3 watched wallets per installation, 8 active addresses
globally, judge watches live 24 h; a read-only historical replay feed needs no
wallet, signature, or slot.

## Run it

Prerequisites: JDK 17, Android SDK (platform android-35, build-tools 35.0.1),
Node. Release signing uses a team keystore **outside** the repo, injected by
`apps/mobile/plugins/with-release-signing.js` from environment variables
(`PK_KEYSTORE_PATH`, `PK_KEYSTORE_PASSWORD` / `PK_KEYSTORE_PASSWORD_FILE`).
`expo-dev-client` is removed from the release configuration.

```bash
# backend (SIWS challenge/verify; FCM sender activates once Firebase exists)
cd services/guard
npm install
node --experimental-strip-types src/server.ts        # http://127.0.0.1:8787
node --experimental-strip-types scripts/selftest-siws.ts

# release APK (local build)
cd apps/mobile
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
# verify: $ANDROID_HOME/build-tools/35.0.1/apksigner verify --print-certs \
#   app/build/outputs/apk/release/app-release.apk
```

Copy `.env.example` to `.env` and fill in your own values. **Known gap:**
`apps/mobile/app.json` currently points `expo.extra.guardApiBaseUrl` at the
emulator host alias `http://10.0.2.2:8787`; a judge-facing build must point at
the deployed HTTPS backend before the APK is published.

## SIWS activation — organiser question

We have asked the hackathon organisers in writing whether connect + sign via
SIWS (message signature, no transaction) from the release APK satisfies the
Seeker activation requirement, and if not, what activation they accept.
**Status: awaiting answer** — we do not assume approval. The question text and
the answer (or this status) will be kept in this section. A 0-lamport Memo
transaction fallback exists only behind `ENABLE_MEMO_FALLBACK=false` and is
never enabled automatically.

## Screenshots / demo

Cream arrival-manifest UI (emulator screenshots, 15 Dec):

| Home | Watch log | Replay detail |
| --- | --- | --- |
| ![Home](docs/screenshots/01-home.png) | ![Watch log](docs/screenshots/02-scroll.png) | ![Replay detail](docs/screenshots/03-replay.png) |

Demo video (80s): https://github.com/arrijalu/dropwatch-seeker/releases/download/v0.2.0-15dec/dropwatch-demo-v4-cream.mp4

## Limitations

- Detection is snapshot-diff based: a token that arrives and leaves inside one
  60 s interval can be missed; top-ups of an already-held mint don't push.
- `VERIFIED` certifies identity against CoinGecko's mapping, not sellability,
  price, or the sender's intent.
- Verdicts are only as complete as CoinGecko coverage; incomplete evidence
  yields `INSUFFICIENT_DATA`, never a guess.
- Watch capacity is deliberately small during judging (8 addresses); the
  replay feed is the no-slot path.

## Attribution & licence

Market and identity data: [CoinGecko](https://www.coingecko.com) (Analyst API).
Wallet connection: Solana Mobile Wallet Adapter + Sign In With Solana.
Code licence: see `LICENSE`.
