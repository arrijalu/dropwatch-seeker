/**
 * Expo config plugin: inject the team release signing configuration into
 * android/app/build.gradle (plan B: release builds signed with the team
 * keystore, keystore + password kept OUTSIDE the repo).
 *
 * The keystore path and password are resolved at Gradle configuration time
 * from the environment, never from the repo:
 *   PK_KEYSTORE_PATH          (default /home/hermes/keystores/penjaga-kiriman-release.jks)
 *   PK_KEYSTORE_PASSWORD      (or PK_KEYSTORE_PASSWORD_FILE pointing at a 600-mode file)
 *
 * Reproducible: re-running `npx expo prebuild` re-applies this automatically.
 */
const { withAppBuildGradle } = require('@expo/config-plugins');

const MARKER = 'penjagaReleaseSigning';

function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.contents.includes(MARKER)) {
      return cfg;
    }

    const injection = `
// --- ${MARKER}: penjaga-kiriman team release signing (config plugin, secrets outside repo) ---
android {
    signingConfigs {
        create("penjagaRelease") {
            def storePasswordValue = System.getenv("PK_KEYSTORE_PASSWORD")
            if (storePasswordValue == null) {
                def passwordFile = System.getenv("PK_KEYSTORE_PASSWORD_FILE") ?: "/home/hermes/keystores/keystore-password.txt"
                storePasswordValue = new File(passwordFile).text.trim()
            }
            storeFile file(System.getenv("PK_KEYSTORE_PATH") ?: "/home/hermes/keystores/penjaga-kiriman-release.jks")
            storePassword storePasswordValue
            keyAlias "penjaga-kiriman"
            keyPassword storePasswordValue
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.penjagaRelease
        }
    }
}
// --- end ${MARKER} ---
`;

    cfg.modResults.contents = cfg.modResults.contents + injection;
    return cfg;
  });
}

module.exports = withReleaseSigning;
module.exports.default = withReleaseSigning;