import { NativeModules, Platform } from 'react-native';

export interface SupportedPaymentApp {
  code: 'gpay' | 'phonepe' | 'paytm';
  displayName: string;
  packageName: string;
}

export const SUPPORTED_PAYMENT_APPS: SupportedPaymentApp[] = [
  {
    code: 'gpay',
    displayName: 'Google Pay',
    packageName: 'com.google.android.apps.nbu.paisa.user',
  },
  {
    code: 'phonepe',
    displayName: 'PhonePe',
    packageName: 'com.phonepe.app',
  },
  {
    code: 'paytm',
    displayName: 'Paytm',
    packageName: 'net.one97.paytm',
  },
];

interface NativePaymentNotificationBridge {
  isAccessEnabled: () => Promise<boolean>;
  openAccessSettings: () => Promise<boolean>;
  getSupportedApps: () => Promise<SupportedPaymentApp[]>;
  configureBackend: (baseUrl: string, accessToken: string) => Promise<boolean>;
  getLocalEvents: () => Promise<string>;
  clearLocalEvents: () => Promise<boolean>;
}

const nativeModule =
  Platform.OS === 'android'
    ? (NativeModules.PaymentNotificationModule as NativePaymentNotificationBridge | undefined)
    : undefined;

export const androidNotificationBridge = {
  isNativeAvailable: (): boolean => Boolean(nativeModule),

  async isAccessEnabled(): Promise<boolean> {
    if (!nativeModule) return false;
    try {
      return await nativeModule.isAccessEnabled();
    } catch {
      return false;
    }
  },

  async openAccessSettings(): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.openAccessSettings();
  },

  async configureBackend(baseUrl: string, accessToken: string): Promise<boolean> {
    if (!nativeModule) return false;
    try {
      return await nativeModule.configureBackend(baseUrl, accessToken);
    } catch {
      return false;
    }
  },

  async getSupportedApps(): Promise<SupportedPaymentApp[]> {
    if (!nativeModule) return SUPPORTED_PAYMENT_APPS;
    try {
      return await nativeModule.getSupportedApps();
    } catch {
      return SUPPORTED_PAYMENT_APPS;
    }
  },
};
