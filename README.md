# Penjaga Kiriman — a guard for unsolicited Solana tokens

**Connect your wallet once. When a new mint lands in it, your phone pushes an
evidence-backed first verdict — before you tap any claim link, swap, or approve.**

Most token checkers are pull tools: you notice a strange token, copy its mint,
paste it into a scanner, and hope you picked the right address. Penjaga Kiriman
inverts that. A server-side watcher notices the arrival, judges the mint against
CoinGecko evidence, and pushes the verdict to your lock screen. You never paste
anything, and nothing is signed when a token arrives.

> sign = tanda tangan pesan (SIWS), bukan transaksi
> ("sign" = signing a message via Sign In With Solana, not a transaction.)

Built for the CoinGecko Long Tail hackathon, **Seeker (native Android)** track.
Android package: **`id.penjagakiriman.app`**, scaffolded from the official
Solana Mobile template **`expo-kit-wallet`** (`npx solana-mobile@latest create`,
CLI 0.6.0; Expo SDK 58, React Native 0.88).

## Status — read this first

Honest state as of 13 Dec 2026. This repo is **not** a finished product yet;
the table below is the contract for what a judge can and cannot repeat today.

| Piece | State |
| --- | --- |
| Release APK builds locally, opens without Metro/Expo Go | ✅ built 8–9 Dec (`app-release.apk`, signed with team keystore kept outside the repo) |
| SIWS connect + sign via Mobile Wallet Adapter, backend Ed25519 verification | ✅ code in repo (challenge, 5-min expiry, single-use nonce, installation binding) + self-test script; ⏳ device verification log (emulator Fake Wallet + physical MWA wallet) still pending |
| Watcher (RPC snapshot diff → arrival detection) | ⏳ designed, not yet in repo |
| Verdict engine (5-stage CoinGecko evidence) | ⏳ scaffold only (`packages/verdict/README.md`); 10-mint regression fixture table frozen in the plan, implementation pending |
| FCM push (direct HTTP v1, no Expo Push) | ⚠️ sender code ready (`services/guard/src/fcm-sender.ts`), blocked on a Firebase project that only the project owner can create; no push has been delivered yet |
| Screens (Home / Arrivals / Detail / Settings), replay feed | ⏳ pending; current app shows the SIWS guard gate on top of the template shell |

Anything marked ⏳/⚠️ is described below as **design**, not as shipped behaviour.

## The problem it solves

Wallets routinely receive unsolicited tokens with tempting displayed values —
look-alike tickers (a fake "USDC"), airdrop bait, dust with a claim link in the
metadata. The displayed value comes from a pool the sender may control. The
dangerous moment is the first interaction, and it happens on the phone, minutes
after the token lands — exactly when a paste-a-mint scanner is not open.

Penjaga Kiriman watches for that moment instead:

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
  (chain `solana:mainnet`, statement "Aktivasi penjagaan Penjaga Kiriman.
  Tidak mengirim transaksi.", 16-byte nonce, 5-minute expiry). The backend
  verifies the Ed25519 signature over the original message bytes, matches
  domain/URI/nonce/expiry, and consumes the nonce atomically, once.
- **RPC** `getTokenAccountsByOwner` for SPL Token + Token-2022 snapshot diffs
  (60 s interval; detection never waits on CoinGecko pagination).

## Architecture (target; see Status for what's built)

```
┌─────────────────────────────┐        ┌──────────────────────────────────┐
│ Android app (Expo/RN)       │  SIWS  │ Guard backend (Node/TypeScript)  │
│ id.penjagakiriman.app       │◄──────►│ services/guard                   │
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

⏳ To be added from the release candidate before submission (2–4 shots):
SIWS activation → "Dijaga" status; lock-screen push (content hidden) → verdict;
arrival Detail with mint/evidence; USDC-SOL replay case. Demo video (≤ 3 min)
link will land here.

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
