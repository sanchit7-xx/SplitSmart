import React, { useState } from 'react';
import {
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
import { Radius, Spacing, Typography } from '../theme';
import { BankConnectionStatus, BankProviderOption } from '../types';
import { formatDateTime } from '../utils/formatters';

type NavProp = NativeStackNavigationProp<RootStackParamList, 'BankConnections'>;

const COUNTRY_QUICK_PICKS = [
  'India',
  'United States',
  'Canada',
  'United Kingdom',
  'Germany',
  'France',
];

const CONN_STATUS_BADGE: Record<BankConnectionStatus, { label: string; variant: BadgeVariant }> = {
  active: { label: 'Active', variant: 'success' },
  syncing: { label: 'Syncing', variant: 'info' },
  pending_reauth: { label: 'Reauth Required', variant: 'danger' },
  error: { label: 'Sync Error', variant: 'danger' },
  disconnected: { label: 'Disconnected', variant: 'neutral' },
  placeholder_ready: { label: 'Placeholder', variant: 'warning' },
  mock_linked: { label: 'Mock Linked', variant: 'warning' },
};

interface PlaidWebGlobal {
  Plaid?: {
    create: (opts: {
      token: string;
      onSuccess: (publicToken: string, metadata: Record<string, unknown>) => void;
      onExit: (err: unknown) => void;
    }) => { open: () => void };
  };
}

function openPlaidLinkOnWeb(
  linkToken: string,
  onSuccess: (publicToken: string, metadata: Record<string, unknown>) => void,
  onFailure: (msg: string) => void
) {
  const win = globalThis as unknown as PlaidWebGlobal & { document?: Document };
  if (typeof win.document === 'undefined') {
    onFailure('Plaid Link widget requires a browser DOM.');
    return;
  }

  const launch = () => {
    if (!win.Plaid) {
      onFailure('Plaid Link SDK failed to initialize.');
      return;
    }
    const handler = win.Plaid.create({
      token: linkToken,
      onSuccess: (publicToken, metadata) => onSuccess(publicToken, metadata ?? {}),
      onExit: (err) => {
        if (err && typeof err === 'object' && 'display_message' in err) {
          onFailure(String((err as { display_message?: string }).display_message || 'Plaid Link closed.'));
        }
      },
    });
    handler.open();
  };

  if (win.Plaid) {
    launch();
    return;
  }

  const script = win.document.createElement('script');
  script.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
  script.async = true;
  script.onload = launch;
  script.onerror = () =>
    onFailure('Could not load Plaid Link script. You can still paste a sandbox public_token below.');
  win.document.head.appendChild(script);
}

export const BankConnectionsScreen: React.FC = () => {
  const navigation = useNavigation<NavProp>();
  const {
    state,
    updateSettings,
    checkBankProviderCoverage,
    createPlaidLinkToken,
    exchangePlaidPublicToken,
    getTrueLayerAuthorizeUrl,
    syncBankConnection,
    disconnectBankConnection,
  } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet, horizontalPadding } = useResponsive();

  const [banner, setBanner] = useState<{ text: string; isError: boolean } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Plaid Link modal state
  const [plaidModalVisible, setPlaidModalVisible] = useState(false);
  const [plaidLinkToken, setPlaidLinkToken] = useState('');
  const [plaidEnv, setPlaidEnv] = useState('sandbox');
  const [sandboxPublicToken, setSandboxPublicToken] = useState('');
  const [sandboxInstName, setSandboxInstName] = useState('');

  // Institution coverage checker state
  const [coverageInstId, setCoverageInstId] = useState('');
  const [coverageResult, setCoverageResult] = useState<string | null>(null);

  const isBackend = state.authMode === 'backend';

  const handleSelectCountry = async (country: string) => {
    setBanner(null);
    setCoverageResult(null);
    try {
      await updateSettings({ country });
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Unable to switch country.',
        isError: true,
      });
    }
  };

  const handleStartPlaidLink = async () => {
    setBanner(null);
    setBusyId('plaid');
    try {
      const session = await createPlaidLinkToken(state.bankCountryCode || state.settings.country);
      setPlaidLinkToken(session.link_token);
      setPlaidEnv(session.environment);

      if (Platform.OS === 'web') {
        openPlaidLinkOnWeb(
          session.link_token,
          async (publicToken, metadata) => {
            const inst = (metadata.institution ?? {}) as Record<string, string>;
            try {
              const res = await exchangePlaidPublicToken({
                publicToken,
                countryCode: state.bankCountryCode,
                institutionId: inst.institution_id || '',
                institutionName: inst.name || 'Plaid Bank',
              });
              setPlaidModalVisible(false);
              setBanner({
                text: `Connected ${res.connection.bankName} (${res.connection.environment}).`,
                isError: false,
              });
            } catch (err) {
              setBanner({
                text: err instanceof Error ? err.message : 'Plaid token exchange failed.',
                isError: true,
              });
            }
          },
          (msg) => {
            setBanner({ text: msg, isError: true });
            setPlaidModalVisible(true);
          }
        );
      } else {
        setPlaidModalVisible(true);
      }
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Unable to create Plaid link token.',
        isError: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleStartTrueLayer = async () => {
    setBanner(null);
    setBusyId('truelayer');
    try {
      const url = await getTrueLayerAuthorizeUrl(state.settings.country);
      await Linking.openURL(url);
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Unable to start TrueLayer authorization.',
        isError: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleProviderConnect = (provider: BankProviderOption) => {
    if (provider.providerCode === 'manual') {
      navigation.navigate('ManualTransaction');
      return;
    }
    if (provider.providerCode === 'plaid') {
      void handleStartPlaidLink();
      return;
    }
    if (provider.providerCode === 'truelayer') {
      void handleStartTrueLayer();
      return;
    }
    setBanner({ text: provider.coverageReason, isError: false });
  };

  const handleSyncConnection = async (connectionId: string) => {
    setBanner(null);
    setBusyId(connectionId);
    try {
      const res = await syncBankConnection(connectionId);
      setBanner({
        text: `Synced ${res.connection.bankName}: ${res.syncLog.transactionsImported} new, ${res.syncLog.pendingReconciled} pending reconciled, ${res.syncLog.refundsProcessed} refunds, ${res.syncLog.duplicatesSkipped} duplicates skipped.`,
        isError: false,
      });
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Bank sync failed.',
        isError: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnect = async (connectionId: string, bankName: string) => {
    setBanner(null);
    setBusyId(`disc_${connectionId}`);
    try {
      const res = await disconnectBankConnection(connectionId);
      setBanner({
        text: res.provider_revoked
          ? `Disconnected ${bankName} and revoked provider token.`
          : `Disconnected ${bankName}.`,
        isError: false,
      });
    } catch (err) {
      setBanner({
        text: err instanceof Error ? err.message : 'Disconnect failed.',
        isError: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckCoverage = async (providerCode: BankProviderOption['providerCode']) => {
    setCoverageResult(null);
    try {
      const res = await checkBankProviderCoverage(
        providerCode,
        state.bankCountryCode || state.settings.country,
        coverageInstId.trim() || undefined
      );
      setCoverageResult(
        `${res.institution_name ? `${res.institution_name}: ` : ''}${res.reason}`
      );
    } catch (err) {
      setCoverageResult(err instanceof Error ? err.message : 'Coverage check failed.');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <ScreenHeader
        title="Bank Connections"
        subtitle={`Country: ${state.settings.country} (${state.bankCountryCode})`}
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
              name={banner.isError ? 'alert-circle' : 'info'}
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

        {/* Country Selection for Provider Resolution */}
        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Country & Provider Availability
          </Text>
          <Text style={[styles.subText, { color: colors.textMuted }]}>
            Providers are selected by country and institution coverage. Manual Entry is always available everywhere.
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.countryChips}
          >
            {COUNTRY_QUICK_PICKS.map((c) => {
              const active = state.settings.country === c;
              return (
                <TouchableOpacity
                  key={c}
                  onPress={() => void handleSelectCountry(c)}
                  style={[
                    styles.countryChip,
                    {
                      backgroundColor: active ? colors.primary : colors.surfaceSecondary,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.countryChipText,
                      { color: active ? colors.primaryText : colors.text },
                    ]}
                  >
                    {c}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </Card>

        {!isBackend ? (
          <Card style={styles.sectionCard}>
            <EmptyState
              icon="wifi-off"
              title="Offline Mock Mode"
              description="Sign in to the Django backend to connect Plaid or TrueLayer bank accounts. Manual entry remains available offline."
              actionLabel="Add Manual Transaction"
              onAction={() => navigation.navigate('ManualTransaction')}
            />
          </Card>
        ) : (
          <>
            {/* Providers for Selected Country */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Available Providers ({state.bankCountryCode})
              </Text>
              {state.bankProviders.map((prov) => {
                const badgeVariant: BadgeVariant = !prov.supportedForCountry
                  ? 'neutral'
                  : prov.providerCode === 'manual'
                    ? 'info'
                    : prov.configured
                      ? 'success'
                      : 'warning';
                const badgeLabel = !prov.supportedForCountry
                  ? 'Not Active'
                  : prov.providerCode === 'manual'
                    ? 'Always Available'
                    : prov.configured
                      ? `${prov.environment.toUpperCase()} Ready`
                      : 'Keys Not Set';

                return (
                  <Card key={prov.providerCode} style={styles.providerCard}>
                    <View style={styles.providerTop}>
                      <View style={styles.providerTitleWrap}>
                        <Text style={[styles.providerName, { color: colors.text }]}>
                          {prov.displayName}
                        </Text>
                        {prov.recommended ? <Badge label="Recommended" variant="primary" /> : null}
                      </View>
                      <Badge label={badgeLabel} variant={badgeVariant} />
                    </View>
                    <Text style={[styles.subText, { color: colors.textSecondary }]}>
                      {prov.coverageReason}
                    </Text>
                    <Text style={[styles.microNote, { color: colors.textMuted }]}>
                      {prov.coverageNote}
                    </Text>
                    <View style={styles.providerActions}>
                      <Button
                        title={
                          prov.providerCode === 'manual'
                            ? 'Add Manual Expense'
                            : prov.providerCode === 'regional_future'
                              ? 'Coming Soon'
                              : `Connect ${prov.displayName}`
                        }
                        size="sm"
                        variant={prov.providerCode === 'manual' ? 'secondary' : 'primary'}
                        disabled={!prov.supportedForCountry && prov.providerCode !== 'manual'}
                        loading={busyId === prov.providerCode}
                        onPress={() => handleProviderConnect(prov)}
                      />
                    </View>
                  </Card>
                );
              })}
            </View>

            {/* Institution Coverage Check */}
            {state.bankProviders.some(
              (p) => p.supportedForCountry && (p.providerCode === 'plaid' || p.providerCode === 'truelayer')
            ) ? (
              <Card style={styles.sectionCard}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  Verify Institution Coverage
                </Text>
                <TextInput
                  value={coverageInstId}
                  onChangeText={setCoverageInstId}
                  placeholder="Optional institution ID (e.g. ins_109508)"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.inputBackground,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                />
                <View style={styles.rowGap}>
                  {state.bankProviders
                    .filter(
                      (p) =>
                        p.supportedForCountry &&
                        (p.providerCode === 'plaid' || p.providerCode === 'truelayer')
                    )
                    .map((p) => (
                      <Button
                        key={p.providerCode}
                        title={`Check ${p.displayName}`}
                        size="sm"
                        variant="outline"
                        onPress={() => void handleCheckCoverage(p.providerCode)}
                      />
                    ))}
                </View>
                {coverageResult ? (
                  <Text style={[styles.subText, { color: colors.info }]}>
                    {coverageResult}
                  </Text>
                ) : null}
              </Card>
            ) : null}

            {/* Connected Accounts & Sync Status */}
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Connected Bank Accounts ({state.bankConnections.length})
              </Text>
              {state.bankConnections.length === 0 ? (
                <Card>
                  <EmptyState
                    icon="credit-card"
                    title="No bank accounts linked"
                    description="Connect a supported provider above or record transactions manually."
                    actionLabel="Add Manual Transaction"
                    onAction={() => navigation.navigate('ManualTransaction')}
                  />
                </Card>
              ) : (
                state.bankConnections.map((conn) => {
                  const statusMeta = CONN_STATUS_BADGE[conn.status] ?? {
                    label: conn.status,
                    variant: 'neutral' as BadgeVariant,
                  };
                  const latestLog = conn.syncLogs[0];
                  return (
                    <Card key={conn.id} style={styles.providerCard}>
                      <View style={styles.providerTop}>
                        <View style={styles.connTitleBlock}>
                          <Text style={[styles.providerName, { color: colors.text }]}>
                            {conn.bankName} · {conn.accountMask}
                          </Text>
                          <Text style={[styles.microNote, { color: colors.textMuted }]}>
                            {conn.provider.toUpperCase()} ({conn.environment}) · {conn.countryCode}
                          </Text>
                        </View>
                        <Badge label={statusMeta.label} variant={statusMeta.variant} />
                      </View>

                      <Text style={[styles.subText, { color: colors.textSecondary }]}>
                        Last synced:{' '}
                        {conn.lastSyncedAt ? formatDateTime(conn.lastSyncedAt) : 'Not synced yet'}
                      </Text>

                      {conn.lastError ? (
                        <Text style={[styles.subText, { color: colors.danger }]}>
                          {conn.lastError}
                        </Text>
                      ) : null}

                      {latestLog ? (
                        <View
                          style={[
                            styles.syncSummaryBox,
                            { backgroundColor: colors.surfaceSecondary },
                          ]}
                        >
                          <Text style={[styles.microNote, { color: colors.textSecondary }]}>
                            Latest sync: {latestLog.transactionsImported} imported ·{' '}
                            {latestLog.pendingReconciled} pending reconciled ·{' '}
                            {latestLog.refundsProcessed} refunds ·{' '}
                            {latestLog.duplicatesSkipped} duplicates skipped
                          </Text>
                        </View>
                      ) : null}

                      {conn.status !== 'disconnected' ? (
                        <View style={styles.rowGap}>
                          <Button
                            title="Sync Now"
                            size="sm"
                            variant="secondary"
                            loading={busyId === conn.id}
                            disabled={conn.isSimulated}
                            onPress={() => void handleSyncConnection(conn.id)}
                          />
                          <Button
                            title="Disconnect & Revoke"
                            size="sm"
                            variant="outline"
                            loading={busyId === `disc_${conn.id}`}
                            onPress={() => void handleDisconnect(conn.id, conn.bankName)}
                          />
                        </View>
                      ) : null}
                    </Card>
                  );
                })
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* Plaid Link Sandbox / Token Exchange Modal */}
      <Modal
        visible={plaidModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPlaidModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.providerTop}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Plaid Link ({plaidEnv})
              </Text>
              <TouchableOpacity onPress={() => setPlaidModalVisible(false)}>
                <Feather name="x" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.microNote, { color: colors.textMuted }]}>
              Link token created ({plaidLinkToken.slice(0, 18)}...). Complete Plaid Link or paste a Plaid Sandbox public_token to exchange it securely on the backend.
            </Text>
            <TextInput
              value={sandboxPublicToken}
              onChangeText={setSandboxPublicToken}
              placeholder="public-sandbox-..."
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              style={[
                styles.input,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
            <TextInput
              value={sandboxInstName}
              onChangeText={setSandboxInstName}
              placeholder="Institution Name (optional)"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
            <View style={styles.rowGap}>
              <Button
                title="Cancel"
                variant="outline"
                size="sm"
                onPress={() => setPlaidModalVisible(false)}
                style={{ flex: 1 }}
              />
              <Button
                title="Exchange Token"
                size="sm"
                loading={busyId === 'plaid_ex'}
                onPress={async () => {
                  if (!sandboxPublicToken.trim()) {
                    setBanner({ text: 'Plaid public_token is required.', isError: true });
                    return;
                  }
                  setBusyId('plaid_ex');
                  try {
                    const res = await exchangePlaidPublicToken({
                      publicToken: sandboxPublicToken.trim(),
                      countryCode: state.bankCountryCode,
                      institutionName: sandboxInstName.trim() || undefined,
                    });
                    setSandboxPublicToken('');
                    setSandboxInstName('');
                    setPlaidModalVisible(false);
                    setBanner({
                      text: `Connected ${res.connection.bankName} via Plaid (${res.connection.environment}).`,
                      isError: false,
                    });
                  } catch (err) {
                    setBanner({
                      text: err instanceof Error ? err.message : 'Exchange failed.',
                      isError: true,
                    });
                  } finally {
                    setBusyId(null);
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
  subText: {
    ...Typography.caption,
    lineHeight: 18,
  },
  microNote: {
    ...Typography.micro,
    lineHeight: 16,
  },
  countryChips: {
    gap: Spacing.sm,
    paddingTop: 4,
  },
  countryChip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  countryChipText: {
    ...Typography.caption,
    fontWeight: '600',
  },
  providerCard: {
    gap: Spacing.sm,
  },
  providerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  providerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flex: 1,
    flexWrap: 'wrap',
  },
  connTitleBlock: {
    flex: 1,
    gap: 2,
  },
  providerName: {
    ...Typography.h3,
  },
  providerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: 2,
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    height: 42,
    ...Typography.body,
  },
  rowGap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  syncSummaryBox: {
    padding: Spacing.sm,
    borderRadius: Radius.sm,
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
});
