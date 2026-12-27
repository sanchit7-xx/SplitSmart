import React, { useState } from 'react';
import {
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CompositeNavigationProp, useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Feather } from '@expo/vector-icons';
import { Avatar, Badge, Button, Card, ScreenHeader } from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { useResponsive } from '../hooks/useResponsive';
import { MainTabParamList, RootStackParamList } from '../navigation/types';
import { Radius, Spacing, Typography } from '../theme';
import { CurrencyCode, PaymentMethod, SplitMode, ThemePreference } from '../types';

type ProfileNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Profile'>,
  NativeStackNavigationProp<RootStackParamList>
>;

const CURRENCIES: CurrencyCode[] = ['INR', 'USD', 'EUR', 'GBP'];
const COUNTRIES = [
  'India',
  'United States',
  'Canada',
  'United Kingdom',
  'Germany',
  'France',
  'Singapore',
  'UAE',
];
const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];
const PAYMENT_METHODS: PaymentMethod[] = ['UPI', 'Credit Card', 'Debit Card', 'Cash', 'NetBanking'];

export const ProfileScreen: React.FC = () => {
  const navigation = useNavigation<ProfileNavProp>();
  const {
    state,
    updateSettings,
    logout,
    getSplitwiseAuthorizeUrl,
    connectSplitwiseWithToken,
    disconnectSplitwise,
    syncSplitwiseData,
  } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet, horizontalPadding, contentMaxWidth } = useResponsive();
  const { user, settings, splitwiseConnection, bankConnections, bankCountryCode } = state;

  const [placeholderInfo, setPlaceholderInfo] = useState<string | null>(null);
  const [swBusy, setSwBusy] = useState(false);
  const [tokenModalVisible, setTokenModalVisible] = useState(false);
  const [personalApiKey, setPersonalApiKey] = useState('');
  const [tokenError, setTokenError] = useState<string | null>(null);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <ScreenHeader title="Profile & Settings" subtitle="Preferences & integrations" />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: horizontalPadding,
            maxWidth: isDesktop || isTablet ? Math.min(contentMaxWidth, 880) : undefined,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* User Profile Card */}
        <Card elevated style={styles.profileCard}>
          <View style={styles.profileRow}>
            <Avatar name={user.name} color={user.avatarColor} size={58} />
            <View style={styles.profileInfo}>
              <Text style={[styles.userName, { color: colors.text }]}>{user.name}</Text>
              <Text style={[styles.userMeta, { color: colors.textSecondary }]}>
                {user.email}
              </Text>
              <Text style={[styles.userMeta, { color: colors.textMuted }]}>
                {user.phone} · UPI: {user.upiId}
              </Text>
            </View>
          </View>
        </Card>

        {placeholderInfo ? (
          <View
            style={[
              styles.noticeBanner,
              { backgroundColor: colors.infoSoft, borderColor: colors.info + '44' },
            ]}
          >
            <Feather name="info" size={16} color={colors.info} />
            <Text style={[styles.noticeText, { color: colors.info }]}>
              {placeholderInfo}
            </Text>
            <TouchableOpacity onPress={() => setPlaceholderInfo(null)}>
              <Feather name="x" size={16} color={colors.info} />
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Theme Settings */}
        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Appearance</Text>
          <View style={[styles.segmented, { backgroundColor: colors.surfaceSecondary }]}>
            {THEMES.map((item) => {
              const active = settings.theme === item.value;
              return (
                <TouchableOpacity
                  key={item.value}
                  onPress={() => updateSettings({ theme: item.value })}
                  style={[
                    styles.segmentBtn,
                    active && {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderWidth: 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? colors.primary : colors.textMuted },
                    ]}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Card>

        {/* Currency & Country */}
        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Region & Currency
          </Text>

          <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
            Display Currency
          </Text>
          <View style={styles.chipsWrap}>
            {CURRENCIES.map((cur) => {
              const active = settings.currency === cur;
              return (
                <TouchableOpacity
                  key={cur}
                  onPress={() => updateSettings({ currency: cur })}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.primary : colors.surfaceSecondary,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: active ? colors.primaryText : colors.text },
                    ]}
                  >
                    {cur}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Country</Text>
          <View style={styles.chipsWrap}>
            {COUNTRIES.map((country) => {
              const active = settings.country === country;
              return (
                <TouchableOpacity
                  key={country}
                  onPress={() => updateSettings({ country })}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.primary : colors.surfaceSecondary,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: active ? colors.primaryText : colors.text },
                    ]}
                  >
                    {country}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Card>

        {/* Notification Settings */}
        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Notifications</Text>

          <SettingToggleRow
            label="Split Reminders"
            description="Remind when new expenses wait to be split"
            value={settings.notifications.splitReminders}
            onValueChange={(val) =>
              updateSettings({
                notifications: { ...settings.notifications, splitReminders: val },
              })
            }
          />
          <SettingToggleRow
            label="Expense Alerts"
            description="Instant alert on manual or imported expenses"
            value={settings.notifications.expenseAlerts}
            onValueChange={(val) =>
              updateSettings({
                notifications: { ...settings.notifications, expenseAlerts: val },
              })
            }
          />
          <SettingToggleRow
            label="Weekly Digest"
            description="Summary of monthly & weekly spend trends"
            value={settings.notifications.weeklyDigest}
            onValueChange={(val) =>
              updateSettings({
                notifications: { ...settings.notifications, weeklyDigest: val },
              })
            }
            isLast
          />
        </Card>

        {/* Manual Transaction Settings */}
        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Manual Transaction Settings
          </Text>

          <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
            Default Payment Method
          </Text>
          <View style={styles.chipsWrap}>
            {PAYMENT_METHODS.map((pm) => {
              const active = settings.manualTransaction.defaultPaymentMethod === pm;
              return (
                <TouchableOpacity
                  key={pm}
                  onPress={() =>
                    updateSettings({
                      manualTransaction: {
                        ...settings.manualTransaction,
                        defaultPaymentMethod: pm,
                      },
                    })
                  }
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.primary : colors.surfaceSecondary,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: active ? colors.primaryText : colors.text },
                    ]}
                  >
                    {pm}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
            Default Split Mode
          </Text>
          <View style={styles.chipsWrap}>
            {(['equal', 'custom'] as SplitMode[]).map((mode) => {
              const active = settings.manualTransaction.defaultSplitMode === mode;
              return (
                <TouchableOpacity
                  key={mode}
                  onPress={() =>
                    updateSettings({
                      manualTransaction: {
                        ...settings.manualTransaction,
                        defaultSplitMode: mode,
                      },
                    })
                  }
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.primary : colors.surfaceSecondary,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: active ? colors.primaryText : colors.text },
                    ]}
                  >
                    {mode === 'equal' ? 'Equal Split' : 'Custom Split'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <SettingToggleRow
            label="Auto-suggest Friends"
            description="Preselect friends from past merchant history"
            value={settings.manualTransaction.autoSuggestFriends}
            onValueChange={(val) =>
              updateSettings({
                manualTransaction: {
                  ...settings.manualTransaction,
                  autoSuggestFriends: val,
                },
              })
            }
            isLast
          />
        </Card>

        {/* Splitwise Official Integration & Bank Placeholder */}
        <Card style={styles.sectionCard}>
          <View style={styles.integrationHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Splitwise & Bank Connections
            </Text>
            <Badge
              label={
                state.authMode !== 'backend'
                  ? 'Offline Mock'
                  : splitwiseConnection.status === 'connected'
                    ? 'Splitwise Connected'
                    : splitwiseConnection.status === 'expired'
                      ? 'Auth Expired'
                      : 'Not Connected'
              }
              variant={
                state.authMode !== 'backend'
                  ? 'neutral'
                  : splitwiseConnection.status === 'connected'
                    ? 'success'
                    : splitwiseConnection.status === 'expired'
                      ? 'danger'
                      : 'warning'
              }
            />
          </View>

          <View style={[styles.swCard, { backgroundColor: colors.surfaceSecondary }]}>
            <View style={styles.integrationLeft}>
              <View style={[styles.intIcon, { backgroundColor: colors.primarySoft }]}>
                <Feather name="divide-square" size={18} color={colors.primary} />
              </View>
              <View style={styles.intMeta}>
                <Text style={[styles.intTitle, { color: colors.text }]}>
                  {splitwiseConnection.status === 'connected'
                    ? splitwiseConnection.displayLabel
                    : 'Official Splitwise Account'}
                </Text>
                <Text style={[styles.intSub, { color: colors.textMuted }]}>
                  {state.authMode !== 'backend'
                    ? 'Sign in to backend to link your real Splitwise account.'
                    : splitwiseConnection.status === 'connected'
                      ? `Splitwise ID #${splitwiseConnection.splitwiseUserId} · Encrypted server token`
                      : splitwiseConnection.lastError ||
                        'Authenticate with Splitwise OAuth2 or Developer API key.'}
                </Text>
              </View>
            </View>

            {state.authMode === 'backend' ? (
              <View style={styles.swActionsRow}>
                {splitwiseConnection.status === 'connected' ? (
                  <>
                    <Button
                      title="Sync Splitwise History"
                      size="sm"
                      variant="secondary"
                      loading={swBusy}
                      onPress={async () => {
                        setSwBusy(true);
                        try {
                          const res = await syncSplitwiseData();
                          setPlaceholderInfo(
                            `Synced ${res.friendsSynced} friends, ${res.groupsSynced} groups, and ${res.expensesSynced} expenses from Splitwise.`
                          );
                        } catch (err) {
                          setPlaceholderInfo(
                            err instanceof Error ? err.message : 'Splitwise sync failed.'
                          );
                        } finally {
                          setSwBusy(false);
                        }
                      }}
                    />
                    <Button
                      title="Disconnect"
                      size="sm"
                      variant="outline"
                      loading={swBusy}
                      onPress={async () => {
                        setSwBusy(true);
                        try {
                          await disconnectSplitwise();
                          setPlaceholderInfo('Splitwise account disconnected.');
                        } finally {
                          setSwBusy(false);
                        }
                      }}
                    />
                  </>
                ) : (
                  <>
                    <Button
                      title="Connect OAuth"
                      size="sm"
                      loading={swBusy}
                      onPress={async () => {
                        setSwBusy(true);
                        try {
                          const url = await getSplitwiseAuthorizeUrl();
                          await Linking.openURL(url);
                        } catch (err) {
                          setPlaceholderInfo(
                            err instanceof Error
                              ? err.message
                              : 'Unable to start Splitwise OAuth.'
                          );
                        } finally {
                          setSwBusy(false);
                        }
                      }}
                    />
                    <Button
                      title="Use API Key"
                      size="sm"
                      variant="outline"
                      onPress={() => {
                        setTokenError(null);
                        setTokenModalVisible(true);
                      }}
                    />
                  </>
                )}
              </View>
            ) : null}
          </View>

          <View style={[styles.integrationBox, { backgroundColor: colors.surfaceSecondary }]}>
            <View style={styles.integrationLeft}>
              <View style={[styles.intIcon, { backgroundColor: colors.infoSoft }]}>
                <Feather name="credit-card" size={18} color={colors.info} />
              </View>
              <View style={styles.intMeta}>
                <Text style={[styles.intTitle, { color: colors.text }]}>
                  International Bank Sync ({bankCountryCode})
                </Text>
                <Text style={[styles.intSub, { color: colors.textMuted }]}>
                  {state.authMode !== 'backend'
                    ? 'Sign in to connect Plaid / TrueLayer or use Manual Entry.'
                    : `${bankConnections.filter((c) => c.status !== 'disconnected').length} active bank connection(s) · Plaid, TrueLayer & Manual`}
                </Text>
              </View>
            </View>
            <Button
              title="Manage"
              size="sm"
              variant="outline"
              onPress={() => navigation.navigate('BankConnections')}
            />
          </View>

          <View style={[styles.integrationBox, { backgroundColor: colors.surfaceSecondary }]}>
            <View style={styles.integrationLeft}>
              <View style={[styles.intIcon, { backgroundColor: colors.warningSoft }]}>
                <Feather name="bell" size={18} color={colors.warning} />
              </View>
              <View style={styles.intMeta}>
                <Text style={[styles.intTitle, { color: colors.text }]}>
                  Android Payment Alerts (IN)
                </Text>
                <Text style={[styles.intSub, { color: colors.textMuted }]}>
                  GPay, PhonePe & Paytm NotificationListener (no SMS)
                </Text>
              </View>
            </View>
            <Button
              title="Configure"
              size="sm"
              variant="outline"
              onPress={() => navigation.navigate('NotificationDetection')}
            />
          </View>
        </Card>

        {/* Account Sign Out */}
        <Card style={styles.sectionCard}>
          <Button
            title={state.authMode === 'backend' ? 'Sign Out' : 'Sign In to Backend'}
            variant="outline"
            size="md"
            icon={
              <Feather
                name={state.authMode === 'backend' ? 'log-out' : 'log-in'}
                size={16}
                color={colors.text}
              />
            }
            onPress={() => {
              void logout();
            }}
          />
        </Card>
      </ScrollView>

      {/* Splitwise Developer API Key Modal */}
      <Modal
        visible={tokenModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setTokenModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.integrationHeader}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Connect Splitwise API Key
              </Text>
              <TouchableOpacity onPress={() => setTokenModalVisible(false)}>
                <Feather name="x" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.intSub, { color: colors.textMuted }]}>
              Paste your personal API key from secure.splitwise.com/apps. It is verified live with Splitwise and encrypted on the Django server (never exposed back to the client).
            </Text>
            <TextInput
              value={personalApiKey}
              onChangeText={(t) => {
                setPersonalApiKey(t);
                setTokenError(null);
              }}
              secureTextEntry
              autoCapitalize="none"
              placeholder="Splitwise API Key / Bearer Token"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.tokenInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
            {tokenError ? (
              <Text style={[styles.intSub, { color: colors.danger }]}>{tokenError}</Text>
            ) : null}
            <View style={styles.swActionsRow}>
              <Button
                title="Cancel"
                variant="outline"
                size="sm"
                onPress={() => setTokenModalVisible(false)}
                style={{ flex: 1 }}
              />
              <Button
                title="Verify & Connect"
                size="sm"
                loading={swBusy}
                onPress={async () => {
                  if (!personalApiKey.trim()) {
                    setTokenError('API key is required.');
                    return;
                  }
                  setSwBusy(true);
                  try {
                    const res = await connectSplitwiseWithToken(personalApiKey.trim());
                    setPersonalApiKey('');
                    setTokenModalVisible(false);
                    setPlaceholderInfo(
                      `Connected to Splitwise! Synced ${res.friendsSynced} friends and ${res.groupsSynced} groups.`
                    );
                  } catch (err) {
                    setTokenError(
                      err instanceof Error ? err.message : 'Unable to verify Splitwise key.'
                    );
                  } finally {
                    setSwBusy(false);
                  }
                }}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const SettingToggleRow: React.FC<{
  label: string;
  description: string;
  value: boolean;
  onValueChange: (val: boolean) => void;
  isLast?: boolean;
}> = ({ label, description, value, onValueChange, isLast = false }) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.toggleRow,
        !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
      ]}
    >
      <View style={styles.toggleInfo}>
        <Text style={[styles.toggleLabel, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.toggleDesc, { color: colors.textMuted }]}>{description}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  content: {
    padding: Spacing.base,
    paddingBottom: Spacing.xxl,
    gap: Spacing.base,
  },
  profileCard: {
    padding: Spacing.base,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  profileInfo: {
    flex: 1,
    gap: 2,
  },
  userName: {
    ...Typography.h2,
  },
  userMeta: {
    ...Typography.caption,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  noticeText: {
    ...Typography.caption,
    flex: 1,
  },
  sectionCard: {
    gap: Spacing.md,
  },
  sectionTitle: {
    ...Typography.h3,
  },
  fieldLabel: {
    ...Typography.caption,
    fontWeight: '600',
  },
  segmented: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: Radius.md,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    alignItems: 'center',
  },
  segmentText: {
    ...Typography.caption,
    fontWeight: '700',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  chip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  chipText: {
    ...Typography.caption,
    fontWeight: '600',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm,
    gap: Spacing.md,
  },
  toggleInfo: {
    flex: 1,
    gap: 2,
  },
  toggleLabel: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  toggleDesc: {
    ...Typography.caption,
  },
  integrationHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  integrationBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderRadius: Radius.md,
    gap: Spacing.sm,
  },
  integrationLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  intIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  intMeta: {
    flex: 1,
    gap: 2,
  },
  intTitle: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  intSub: {
    ...Typography.micro,
  },
  swCard: {
    padding: Spacing.md,
    borderRadius: Radius.md,
    gap: Spacing.md,
  },
  swActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  tokenInput: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    height: 44,
    ...Typography.body,
  },
});
