const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const SERVICE_CLASS = 'com.splitsmart.notifications.service.PaymentNotificationListenerService';
const PACKAGE_IMPORT = 'import com.splitsmart.notifications.bridge.PaymentNotificationPackage';

function copyDirectoryRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Expo CNG config plugin for Phase 6 India Android Payment Notification Detection.
 * - Copies Kotlin NotificationListenerService & parsers into android/app/src/main/java/...
 * - Declares BIND_NOTIFICATION_LISTENER_SERVICE service in AndroidManifest.xml
 * - Adds POST_NOTIFICATIONS permission (NO SMS permissions!)
 * - Registers PaymentNotificationPackage in MainApplication
 */
function withPaymentNotificationListener(config) {
  // 1. Copy Kotlin sources during prebuild
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const srcDir = path.join(projectRoot, 'native', 'android', 'payment_listener');
      const destDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'splitsmart',
        'notifications'
      );
      if (fs.existsSync(srcDir)) {
        copyDirectoryRecursive(srcDir, destDir);
      }
      return modConfig;
    },
  ]);

  // 2. AndroidManifest: POST_NOTIFICATIONS + NotificationListenerService (no SMS permissions)
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;

    if (!manifest['uses-permission']) {
      manifest['uses-permission'] = [];
    }
    const ensurePermission = (name) => {
      const exists = manifest['uses-permission'].some((p) => p.$?.['android:name'] === name);
      if (!exists) {
        manifest['uses-permission'].push({ $: { 'android:name': name } });
      }
    };
    ensurePermission('android.permission.POST_NOTIFICATIONS');
    ensurePermission('android.permission.INTERNET');

    const app = manifest.application?.[0];
    if (app) {
      if (!app.service) {
        app.service = [];
      }
      const alreadyRegistered = app.service.some((s) => s.$?.['android:name'] === SERVICE_CLASS);
      if (!alreadyRegistered) {
        app.service.push({
          $: {
            'android:name': SERVICE_CLASS,
            'android:label': 'SplitSmart Payment Detection',
            'android:permission': 'android.permission.BIND_NOTIFICATION_LISTENER_SERVICE',
            'android:exported': 'true',
          },
          'intent-filter': [
            {
              action: [
                {
                  $: {
                    'android:name': 'android.service.notification.NotificationListenerService',
                  },
                },
              ],
            },
          ],
        });
      }
    }

    return modConfig;
  });

  // 3. Register PaymentNotificationPackage in MainApplication (Kotlin or Java)
  config = withMainApplication(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes(PACKAGE_IMPORT)) {
      contents = contents.replace(
        /(package\s+[\w.]+\s*\r?\n)/,
        `$1${PACKAGE_IMPORT}\n`
      );
    }
    if (!contents.includes('PaymentNotificationPackage()')) {
      if (contents.includes('PackageList(this).packages.apply {')) {
        contents = contents.replace(
          'PackageList(this).packages.apply {',
          'PackageList(this).packages.apply {\n              add(PaymentNotificationPackage())'
        );
      } else if (contents.includes('return packages')) {
        contents = contents.replace(
          'return packages',
          'packages.add(PaymentNotificationPackage())\n      return packages'
        );
      }
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });

  return config;
}

module.exports = withPaymentNotificationListener;
