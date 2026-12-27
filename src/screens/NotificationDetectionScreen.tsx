import React, { useCallback, useEffect, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Feather } from '@expo/vector-icons';
import {
  Badge,
  BadgeVariant,
  Button,
  Card,
  EmptyState,
  ScreenHeader,
} from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { useResponsive } from '../hooks/useResponsive';
import { RootStackParamList } from '../navigation/types';
import {
  androidNotificationBridge,
  SUPPORTED_PAYMENT_APPS,
} from '../services/androidNotificationBridge';
import { API_BASE_URL, getAuthTokens } from '../services/apiClient';
import { splitSmartApi } from '../services/splitSmartApi';
import { Radius, Spacing, Typography } from '../theme';
import { formatDateTime } from '../utils/formatters';

type NavProp = NativeStackNavigationProp<RootStackParamList, 'NotificationDetection'>;

interface SamplePreset {
  label: string;
  packageName: string;
  title: string;
  text: string;
}

const SAMPLE_NOTIFICATIONS: SamplePreset[] = [
  {
    label: 'GPay ₹1,200 (Valid)',
    packageName: 'com.google.android.apps.nbu.paisa.user',
    title: 'Google Pay',
    text: 'Paid ₹1,200.00 to ABC Grocery using UPI Ref 432198765432',
  },
  {
    label: 'PhonePe ₹850 (Valid)',
    packageName: 'com.phonepe.app',
    title: 'PhonePe',
    text: 'Paid ₹850 to Swiggy from HDFC Bank. UTR: 998877665544',
  },
  {
    label: 'Paytm ₹420 (Valid)',
    packageName: 'net.one97.paytm',
    title: 'Payment Successful',
    text: 'Sent Rs.420.00 at Blue Tokai Coffee via UPI Order ID PTM20261223',
  },
  {
    label: 'Failed Payment',
    packageName: 'com.google.android.apps.nbu.paisa.user',
    title: 'Payment Failed',
    text: 'Payment of ₹1,500 to Zomato failed. Amount will be refunded.',
  },
  {
    label: 'Pending / Ambiguous',
    packageName: 'com.phonepe.app',
    title: 'PhonePe',
    text: 'Payment of ₹600 to Uber India is pending confirmation.',
  },
  {
    label: 'Incomplete Alert',
    packageName: 'net.one97.paytm',
    title: 'Paytm',
    text: 'Payment successful of ₹350.00',
  },
  {
    label: 'Promo (Ignored)',
    packageName: 'com.google.android.apps.nbu.paisa.user',
    title: 'Reward Unlocked',
    text: 'Win up to ₹500 cashback on your next scratch card offer!',
  },
  {
    label: 'Unsupported App',
    packageName: 'com.whatsapp',
    title: 'WhatsApp',
    text: 'Hey send ₹500 for lunch later',
  },
];

const STATUS_BADGE: Record<string, { label: string; variant: BadgeVariant }> = {
  parsed: { label: 'Parsed', variant: 'success' },
  duplicate_skipped: { label: 'Duplicate', variant: 'info' },
  failed_payment: { label: 'Failed Payment', variant: 'danger' },
  ambiguous: { label: 'Ambiguous', variant: 'warning' },
  incomplete: { label: 'Incomplete', variant: 'warning' },
  unsupported: { label: 'Unsupported', variant: 'neutral' },
  ignored: { label: 'Ignored', variant: 'neutral' },
  failed: { label: 'Parse Error', variant: 'danger' },
};

interface DetectionEventItem {
  id: string;
  source_app: string;
  source_package: string;
  parser_version: string;
  notification_title: string;
  raw_payload: string;
  parsed_merchant_text: string;
  parsed_amount: string | null;
  currency: string;
  external_reference: string;
  confidence: string;
  needs_attention: boolean;
  linked_transaction: string | null;
  detection_status: string;
  error_message: string;
  created_at: string;
}

export const NotificationDetectionScreen: React.FC = () => {
  const navigation = useNavigation<NavProp>();
  const { state, simulateRefresh } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet, horizontalPadding } = useResponsive();
  const isBackend = state.authMode === 'backend';
  const isNativeAndroid = androidNotificationBridge.isNativeAvailable();

  const [accessEnabled, setAccessEnabled] = useState(false);
  const [events, setEvents] = useState<DetectionEventItem[]>([]);
  const [banner, setBanner] = useState<{ text: string; isError: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadEvents = useCallback(async () => {
    if (!isBackend) return;
    try {
      const resp = await splitSmartApi.fetchDetectionEvents();
      setEvents(resp.results);
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Unable to load detection events.',
        isError: true,
      });
    }
  }, [isBackend]);

  useEffect(() => {
    let active = true;

    const init = async () => {
      const enabled = await androidNotificationBridge.isAccessEnabled();
      if (!active) return;
      setAccessEnabled(enabled);

      if (enabled && isBackend) {
        const { accessToken } = getAuthTokens();
        if (accessToken) {
          await androidNotificationBridge.configureBackend(API_BASE_URL, accessToken);
        }
      }

      if (!isBackend) return;
      try {
        const resp = await splitSmartApi.fetchDetectionEvents();
        if (active) {
          setEvents(resp.results);
        }
      } catch (err) {
        if (active) {
          setBanner({
            text: err instanceof Error ? err.message : 'Unable to load detection events.',
            isError: true,
          });
        }
      }
    };

    void init();
    return () => {
      active = false;
    };
  }, [isBackend]);

  const handleOpenSettings = async () => {
    try {
      const opened = await androidNotificationBridge.openAccessSettings();
      if (!opened) {
        setBanner({
          text: 'Notification access settings require a native Android development build (`npx expo run:android`).',
          isError: false,
        });
      }
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Could not open Android settings.',
        isError: true,
      });
    }
  };

  const handleRunSample = async (preset: SamplePreset) => {
    if (!isBackend) {
      setBanner({
        text: 'Sign in to the Django backend to run notification parser tests.',
        isError: true,
      });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      const res = await splitSmartApi.ingestAndroidNotification({
        packageName: preset.packageName,
        title: preset.title,
        text: preset.text,
      });
      if (res.action_notification) {
        setBanner({
          text: `${res.action_notification.title} — ${res.action_notification.body}`,
          isError: false,
        });
      } else if (res.duplicate) {
        setBanner({
          text: `Duplicate skipped: ${preset.label}`,
          isError: false,
        });
      } else {
        setBanner({
          text: `${res.event.detection_status}: ${res.event.error_message || 'Processed'}`,
          isError: false,
        });
      }
      await loadEvents();
      if (res.created) {
        await simulateRefresh();
      }
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Sample ingestion failed.',
        isError: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDismissEvent = async (eventId: string) => {
    try {
      await splitSmartApi.dismissDetectionEvent(eventId);
      await loadEvents();
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Could not dismiss event.',
        isError: true,
      });
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <ScreenHeader
        title="Android Payment Detection"
        subtitle="Google Pay, PhonePe & Paytm (No SMS)"
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: horizontalPadding,
            maxWidth: isDesktop || isTablet ? 860 : undefined,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {banner ? (
          <View
            style={[
              styles.banner,
              {
                backgroundColor: banner.isError ? colors.dangerSoft : colors.infoSoft,
                borderColor: (banner.isError ? colors.danger : colors.info) + '55',
              },
            ]}
          >
            <Feather
              name={banner.isError ? 'alert-circle' : 'bell'}
              size={16}
              color={banner.isError ? colors.danger : colors.info}
            />
            <Text
              style={[
                styles.bannerText,
                { color: banner.isError ? colors.danger : colors.info },
              ]}
            >
              {banner.text}
            </Text>
          </View>
        ) : null}

        {/* Clear Permission Disclosure */}
        <Card elevated style={styles.sectionCard}>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Notification Access Permission
            </Text>
            <Badge
              label={
                Platform.OS !== 'android'
                  ? 'Android Only'
                  : accessEnabled
                    ? 'Enabled'
                    : 'Not Enabled'
              }
              variant={accessEnabled ? 'success' : 'warning'}
            />
          </View>

          <Text style={[styles.bodyText, { color: colors.textSecondary }]}>
            SplitSmart uses Android&apos;s NotificationListenerService to detect payment alerts only from supported apps. No SMS reading permissions are requested.
          </Text>

          <View style={[styles.privacyBox, { backgroundColor: colors.surfaceSecondary }]}>
            <Text style={[styles.microText, { color: colors.textSecondary }]}>
              • Private notifications from chats, email, and other apps are ignored before reading content.{'\n'}
              • Failed, pending, or incomplete alerts are never added as successful expenses.{'\n'}
              • Splitwise expenses are NEVER created automatically — you always review and confirm.
            </Text>
          </View>

          <View style={styles.rowGap}>
            <Button
              title={accessEnabled ? 'Notification Access Settings' : 'Enable Notification Access'}
              size="sm"
              onPress={() => void handleOpenSettings()}
              style={{ flex: 1 }}
            />
            <Button
              title="Add Manually"
              size="sm"
              variant="outline"
              onPress={() => navigation.navigate('ManualTransaction')}
            />
          </View>

          {!isNativeAndroid ? (
            <Text style={[styles.microText, { color: colors.textMuted }]}>
              Running in {Platform.OS === 'web' ? 'Web preview' : Platform.OS}. Native Kotlin listener activates in an Android development build (`npx expo run:android`).
            </Text>
          ) : null}
        </Card>

        {/* Supported Indian Payment Apps */}
        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Supported Payment Apps
          </Text>
          {SUPPORTED_PAYMENT_APPS.map((app) => (
            <View
              key={app.code}
              style={[styles.appRow, { borderBottomColor: colors.borderSubtle }]}
            >
              <View>
                <Text style={[styles.appName, { color: colors.text }]}>{app.displayName}</Text>
                <Text style={[styles.microText, { color: colors.textMuted }]}>
                  {app.packageName}
                </Text>
              </View>
              <Badge label="Dedicated Parser" variant="primary" />
            </View>
          ))}
          <Text style={[styles.microText, { color: colors.textMuted }]}>
            Note: Notification formats vary by OS/app version and may not always contain merchant or reference details.
          </Text>
        </Card>

        {/* Sample Notification Tester */}
        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Test Sample Notifications
          </Text>
          <Text style={[styles.microText, { color: colors.textMuted }]}>
            Test GPay, PhonePe, Paytm, failed, ambiguous, incomplete, promo, and unsupported notifications before real-device testing.
          </Text>
          <View style={styles.chipsWrap}>
            {SAMPLE_NOTIFICATIONS.map((preset) => (
              <TouchableOpacity
                key={preset.label}
                disabled={busy}
                onPress={() => void handleRunSample(preset)}
                style={[
                  styles.sampleChip,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderColor: colors.border,
                    opacity: busy ? 0.6 : 1,
                  },
                ]}
              >
                <Text style={[styles.sampleChipText, { color: colors.text }]}>
                  {preset.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </Card>

        {/* Event Log & Attention Queue */}
        <View style={styles.section}>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Recent Detection Events ({events.length})
            </Text>
            {isBackend ? (
              <TouchableOpacity onPress={() => void loadEvents()}>
                <Text style={[styles.refreshText, { color: colors.primary }]}>Refresh</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {!isBackend ? (
            <Card>
              <EmptyState
                icon="bell-off"
                title="Sign in to view events"
                description="Sign in to the Django backend to inspect detected notifications and parser diagnostics."
              />
            </Card>
          ) : events.length === 0 ? (
            <Card>
              <EmptyState
                icon="inbox"
                title="No detected notifications yet"
                description="Run a sample notification above or enable Android Notification Access on a device."
              />
            </Card>
          ) : (
            events.map((ev) => {
              const badge = STATUS_BADGE[ev.detection_status] ?? {
                label: ev.detection_status,
                variant: 'neutral' as BadgeVariant,
              };
              return (
                <Card key={ev.id} style={styles.eventCard}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.appName, { color: colors.text }]}>
                        {ev.parsed_merchant_text || ev.notification_title || ev.source_app.toUpperCase()}
                      </Text>
                      <Text style={[styles.microText, { color: colors.textMuted }]}>
                        {ev.source_app.toUpperCase()} · {ev.confidence} confidence ·{' '}
                        {formatDateTime(ev.created_at)}
                      </Text>
                    </View>
                    <Badge label={badge.label} variant={badge.variant} />
                  </View>

                  {ev.parsed_amount ? (
                    <Text style={[styles.bodyText, { color: colors.text }]}>
                      {ev.currency} {ev.parsed_amount}
                      {ev.external_reference ? ` · Ref: ${ev.external_reference}` : ''}
                    </Text>
                  ) : null}

                  {ev.error_message ? (
                    <Text style={[styles.microText, { color: colors.textSecondary }]}>
                      {ev.error_message}
                    </Text>
                  ) : null}

                  <View style={styles.rowGap}>
                    {ev.linked_transaction ? (
                      <Button
                        title="Open Transaction"
                        size="sm"
                        variant="secondary"
                        onPress={() =>
                          navigation.navigate('TransactionDetail', {
                            transactionId: ev.linked_transaction!,
                          })
                        }
                      />
                    ) : null}
                    {ev.needs_attention ? (
                      <>
                        <Button
                          title="Add Manually"
                          size="sm"
                          variant="secondary"
                          onPress={() => navigation.navigate('ManualTransaction')}
                        />
                        <Button
                          title="Dismiss"
                          size="sm"
                          variant="outline"
                          onPress={() => void handleDismissEvent(ev.id)}
                        />
                      </>
                    ) : null}
                  </View>
                </Card>
              );
            })
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: {
    padding: Spacing.base,
    paddingBottom: Spacing.xxl,
    gap: Spacing.base,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  bannerText: {
    ...Typography.caption,
    flex: 1,
    lineHeight: 18,
  },
  section: {
    gap: Spacing.sm,
  },
  sectionCard: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    ...Typography.h3,
  },
  bodyText: {
    ...Typography.caption,
    lineHeight: 18,
  },
  microText: {
    ...Typography.micro,
    lineHeight: 16,
  },
  privacyBox: {
    padding: Spacing.sm,
    borderRadius: Radius.sm,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  rowGap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  appRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    borderBottomWidth: 1,
    gap: Spacing.sm,
  },
  appName: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  sampleChip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  sampleChipText: {
    ...Typography.micro,
  },
  refreshText: {
    ...Typography.caption,
    fontWeight: '600',
  },
  eventCard: {
    gap: Spacing.xs,
  },
});
