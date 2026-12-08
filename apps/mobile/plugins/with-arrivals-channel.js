/**
 * Expo config plugin: create the `arrivals` notification channel at app start
 * with lock-screen visibility PRIVATE (plan B: "Pada layar terkunci, channel
 * menyembunyikan isi privat; juri membuka kunci untuk membaca putusan penuh").
 *
 * Prepared for Day 1; registered in app.json together with the Firebase setup
 * (9 Des) when the first build is already signed and reproducible. No Google
 * account is needed for the channel code itself.
 */
const { withMainApplication } = require('@expo/config-plugins');

const MARKER = 'penjagaArrivalsChannel';

function withArrivalsChannel(config) {
  return withMainApplication(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (contents.includes(MARKER)) {
      return cfg;
    }

    // Add the required imports after the package declaration.
    contents = contents.replace(
      'import android.app.Application',
      [
        'import android.app.Application',
        'import android.app.Notification',
        'import android.app.NotificationChannel',
        'import android.app.NotificationManager',
      ].join('\n'),
    );

    // Create the channel right after super.onCreate().
    contents = contents.replace(
      'super.onCreate()',
      [
        'super.onCreate()',
        '',
        `    // --- ${MARKER}: arrivals channel, lock-screen content hidden (plan B) ---`,
        '    val arrivalsChannel = NotificationChannel(',
        '      "arrivals",',
        '      "Kiriman",',
        '      NotificationManager.IMPORTANCE_HIGH,',
        '    )',
        '    arrivalsChannel.lockscreenVisibility = Notification.VISIBILITY_PRIVATE',
        '    (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(arrivalsChannel)',
        `    // --- end ${MARKER} ---`,
      ].join('\n'),
    );

    cfg.modResults.contents = contents;
    return cfg;
  });
}

module.exports = withArrivalsChannel;
module.exports.default = withArrivalsChannel;