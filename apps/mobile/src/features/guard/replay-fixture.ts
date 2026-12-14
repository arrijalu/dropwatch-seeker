/**
 * Bundled local replay fixture — no wallet, no network, no Firebase.
 *
 * The two figures below are shown with their exact scopes because they are
 * NOT the same metric: a pool-scoped figure and a mint-scoped figure must
 * never be read as one number, and their difference is not a loss.
 * Provenance of the original observation is not verified in this bundle, so
 * the fixture is labelled illustrative rather than attributed.
 */
export const REPLAY_FIXTURE = {
  headline: 'Mint mismatch: $212.3M pada scope pool vs $109.94 pada scope mint.',
  label: 'Replay lokal · bukan data live atau notifikasi.',
  provenance:
    'Fixture ilustratif; sumber/waktu observasi tidak terverifikasi. Angka ditampilkan apa adanya dengan scope masing-masing — selisihnya bukan kerugian dan kedua metrik tidak setara.',
  entries: [
    {
      scope: 'Scope pool',
      metric: 'Nilai tercatat pada scope pool (fixture)',
      value: '$212.3M',
      identity: 'Pool: identitas pool tidak terverifikasi pada fixture ini',
      source: 'Sumber: fixture lokal terbundel (bukan CoinGecko live)',
      snapshot: 'Waktu snapshot: tidak terverifikasi',
    },
    {
      scope: 'Scope mint',
      metric: 'Nilai tercatat pada scope mint (fixture)',
      value: '$109.94',
      identity: 'Mint: identitas mint tidak terverifikasi pada fixture ini',
      source: 'Sumber: fixture lokal terbundel (bukan CoinGecko live)',
      snapshot: 'Waktu snapshot: tidak terverifikasi',
    },
  ],
  verdict:
    'Putusan replay: kedua angka berasal dari scope berbeda, jadi aplikasi menandai mismatch scope — bukan mengklaim token aman atau berbahaya dari selisih ini saja.',
} as const;
