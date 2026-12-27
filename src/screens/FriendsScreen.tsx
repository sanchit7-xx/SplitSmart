import React, { useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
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
import {
  Avatar,
  Badge,
  BadgeVariant,
  Button,
  Card,
  EmptyState,
  ScreenHeader,
  SearchBar,
} from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { useResponsive } from '../hooks/useResponsive';
import { MainTabParamList, RootStackParamList } from '../navigation/types';
import { Radius, Spacing, Typography } from '../theme';
import { SplitwiseConnectionStatus } from '../types';
import { formatCurrency, formatDateTime } from '../utils/formatters';

type FriendsNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Friends'>,
  NativeStackNavigationProp<RootStackParamList>
>;

const SPLITWISE_META: Record<
  SplitwiseConnectionStatus,
  { label: string; variant: BadgeVariant; dotColor: string }
> = {
  connected: { label: 'Splitwise Connected', variant: 'success', dotColor: '#22C55E' },
  pending: { label: 'Invite Pending', variant: 'warning', dotColor: '#F59E0B' },
  not_linked: { label: 'Not Linked', variant: 'neutral', dotColor: '#94A3B8' },
};

export const FriendsScreen: React.FC = () => {
  const navigation = useNavigation<FriendsNavProp>();
  const { state, addFriend, syncSplitwiseData } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet, horizontalPadding, contentMaxWidth } = useResponsive();
  const currency = state.settings.currency;

  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'friends' | 'groups'>('friends');
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const filteredFriends = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return state.friends;
    return state.friends.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.email.toLowerCase().includes(q) ||
        f.phone.toLowerCase().includes(q)
    );
  }, [state.friends, query]);

  const recentSplitTransactions = useMemo(
    () =>
      state.transactions
        .filter((tx) => tx.splitStatus === 'split' && tx.splitDetails)
        .sort(
          (a, b) =>
            new Date(b.splitDetails!.createdAt).getTime() -
            new Date(a.splitDetails!.createdAt).getTime()
        )
        .slice(0, 5),
    [state.transactions]
  );

  const handleAddFriend = async () => {
    if (!newName.trim()) {
      setFormError('Friend name is required.');
      return;
    }
    try {
      await addFriend({
        name: newName,
        email: newEmail,
        phone: newPhone,
      });
      setNewName('');
      setNewEmail('');
      setNewPhone('');
      setFormError(null);
      setModalVisible(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to add friend.');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <ScreenHeader
        title="Friends"
        subtitle={
          state.authMode === 'backend'
            ? `${state.friends.length} contacts · Splitwise ${state.splitwiseConnection.status.replace('_', ' ')}`
            : `${state.friends.length} contacts · Mock Splitwise status`
        }
        rightAction={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {state.authMode === 'backend' &&
            state.splitwiseConnection.status === 'connected' ? (
              <TouchableOpacity
                onPress={async () => {
                  setSyncing(true);
                  setSyncNotice(null);
                  try {
                    const res = await syncSplitwiseData();
                    setSyncNotice(
                      `Synced ${res.friendsSynced} friends & ${res.groupsSynced} groups from Splitwise.`
                    );
                  } catch (err) {
                    setSyncNotice(
                      err instanceof Error ? err.message : 'Unable to sync Splitwise.'
                    );
                  } finally {
                    setSyncing(false);
                  }
                }}
                disabled={syncing}
                style={[styles.addBtn, { backgroundColor: colors.surfaceSecondary }]}
              >
                <Feather name="refresh-cw" size={14} color={colors.primary} />
                <Text style={[styles.addBtnText, { color: colors.primary }]}>
                  {syncing ? 'Syncing' : 'Sync'}
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={() => setModalVisible(true)}
              style={[styles.addBtn, { backgroundColor: colors.primary }]}
            >
              <Feather name="user-plus" size={16} color={colors.primaryText} />
              <Text style={[styles.addBtnText, { color: colors.primaryText }]}>Add</Text>
            </TouchableOpacity>
          </View>
        }
      />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: horizontalPadding,
            maxWidth: isDesktop || isTablet ? Math.min(contentMaxWidth, 920) : undefined,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* All Friends / Groups segmented pill matching reference */}
        <View
          style={{
            flexDirection: 'row',
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: Radius.full,
            padding: 4,
            maxWidth: 380,
          }}
        >
          {(
            [
              { key: 'friends', label: 'All Friends' },
              { key: 'groups', label: 'Groups' },
            ] as const
          ).map((t) => {
            const active = viewMode === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                onPress={() => setViewMode(t.key)}
                activeOpacity={0.82}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  borderRadius: Radius.full,
                  alignItems: 'center',
                  backgroundColor: active ? colors.primary : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '700',
                    color: active ? '#FFFFFF' : colors.textSecondary,
                  }}
                >
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Splitwise status banner matching reference */}
        <View
          style={[
            styles.syncBanner,
            {
              backgroundColor:
                state.splitwiseConnection.status === 'connected'
                  ? colors.primarySoft
                  : colors.surface,
              borderColor:
                state.splitwiseConnection.status === 'connected'
                  ? colors.primary + '44'
                  : colors.border,
            },
          ]}
        >
          <Feather
            name={
              state.splitwiseConnection.status === 'connected' ? 'check-circle' : 'link'
            }
            size={15}
            color={
              state.splitwiseConnection.status === 'connected'
                ? colors.primary
                : colors.textMuted
            }
          />
          <Text
            style={[
              styles.syncBannerText,
              {
                color:
                  state.splitwiseConnection.status === 'connected'
                    ? colors.primaryDark
                    : colors.textSecondary,
              },
            ]}
          >
            {state.splitwiseConnection.status === 'connected'
              ? 'Connected to Splitwise'
              : 'Splitwise not connected · Manage in Profile'}
          </Text>
        </View>

        {syncNotice ? (
          <View
            style={[
              styles.syncBanner,
              { backgroundColor: colors.infoSoft, borderColor: colors.info + '44' },
            ]}
          >
            <Feather name="info" size={15} color={colors.info} />
            <Text style={[styles.syncBannerText, { color: colors.info }]}>
              {syncNotice}
            </Text>
          </View>
        ) : null}
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder={
            viewMode === 'friends'
              ? 'Search friends by name, email, or phone...'
              : 'Search groups by name or type...'
          }
        />

        {viewMode === 'friends' ? (
          /* Friends List */
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Your Friends ({filteredFriends.length})
            </Text>

            {filteredFriends.length === 0 ? (
              <EmptyState
                icon="users"
                title="No matching friends"
                description="Try another name or add a new friend to SplitSmart."
                actionLabel={query ? 'Clear Search' : 'Add Friend'}
                onAction={() => (query ? setQuery('') : setModalVisible(true))}
              />
            ) : (
              <View style={styles.listGap}>
                {filteredFriends.map((friend) => {
                  const sw = SPLITWISE_META[friend.splitwiseStatus];
                  const balanceColor =
                    friend.netBalance > 0
                      ? colors.success
                      : friend.netBalance < 0
                        ? colors.danger
                        : colors.textMuted;
                  const balanceLabel =
                    friend.netBalance > 0
                      ? 'owes you'
                      : friend.netBalance < 0
                        ? 'you owe'
                        : 'settled';

                  return (
                    <TouchableOpacity
                      key={friend.id}
                      activeOpacity={0.75}
                      onPress={() =>
                        navigation.navigate('FriendDetail', { friendId: friend.id })
                      }
                    >
                      <Card style={styles.friendCard}>
                        <View style={styles.friendRow}>
                          <Avatar
                            name={friend.name}
                            color={friend.avatarColor}
                            size={44}
                            statusColor={sw.dotColor}
                          />
                          <View style={styles.friendMid}>
                            <Text style={[styles.friendName, { color: colors.text }]}>
                              {friend.name}
                            </Text>
                            <View style={styles.badgeWrap}>
                              <Badge label={sw.label} variant={sw.variant} />
                            </View>
                          </View>
                          <View style={styles.balanceCol}>
                            <Text style={[styles.balanceAmount, { color: balanceColor }]}>
                              {friend.netBalance === 0
                                ? formatCurrency(0, currency)
                                : formatCurrency(Math.abs(friend.netBalance), currency)}
                            </Text>
                            <Text style={[styles.balanceLabel, { color: colors.textMuted }]}>
                              {balanceLabel}
                            </Text>
                          </View>
                        </View>
                      </Card>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        ) : (
          /* Groups List */
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Your Groups (
              {
                state.groups.filter((g) => {
                  const q = query.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    g.name.toLowerCase().includes(q) ||
                    g.type.toLowerCase().includes(q)
                  );
                }).length
              }
              )
            </Text>

            {(() => {
              const filteredGroups = state.groups.filter((g) => {
                const q = query.trim().toLowerCase();
                if (!q) return true;
                return (
                  g.name.toLowerCase().includes(q) ||
                  g.type.toLowerCase().includes(q)
                );
              });

              if (filteredGroups.length === 0) {
                return (
                  <EmptyState
                    icon="layers"
                    title="No matching groups"
                    description={
                      query
                        ? 'Try another group name or clear your search.'
                        : 'Connect Splitwise in Profile to sync your groups.'
                    }
                    actionLabel={query ? 'Clear Search' : 'Open Profile'}
                    onAction={() =>
                      query ? setQuery('') : navigation.navigate('Profile')
                    }
                  />
                );
              }

              return (
                <View style={styles.listGap}>
                  {filteredGroups.map((group) => {
                    const memberNames = group.memberIds
                      .map((id) => state.friends.find((f) => f.id === id)?.name.split(' ')[0])
                      .filter(Boolean)
                      .join(', ');
                    const typeIcon: keyof typeof Feather.glyphMap =
                      group.type === 'home'
                        ? 'home'
                        : group.type === 'trip'
                          ? 'map-pin'
                          : group.type === 'office'
                            ? 'briefcase'
                            : 'users';

                    return (
                      <Card key={group.id} style={styles.friendCard}>
                        <View style={styles.friendRow}>
                          <View
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: 14,
                              backgroundColor: colors.primarySoft,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Feather name={typeIcon} size={20} color={colors.primary} />
                          </View>
                          <View style={styles.friendMid}>
                            <Text style={[styles.friendName, { color: colors.text }]}>
                              {group.name}
                            </Text>
                            <Text
                              style={[styles.recentMeta, { color: colors.textMuted }]}
                              numberOfLines={1}
                            >
                              {group.memberIds.length} member
                              {group.memberIds.length === 1 ? '' : 's'}
                              {memberNames ? ` · ${memberNames}` : ''}
                            </Text>
                          </View>
                          <Badge
                            label={group.splitwiseGroupId ? 'Splitwise' : group.type}
                            variant={group.splitwiseGroupId ? 'success' : 'neutral'}
                          />
                        </View>
                      </Card>
                    );
                  })}
                </View>
              );
            })()}
          </View>
        )}

        {/* Recently Split Expenses */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Recently Split Expenses
          </Text>
          {recentSplitTransactions.length === 0 ? (
            <EmptyState
              icon="divide-circle"
              title="No split expenses yet"
              description="Split a transaction to see shared activity here."
            />
          ) : (
            <View style={styles.listGap}>
              {recentSplitTransactions.map((tx) => {
                const details = tx.splitDetails!;
                const otherNames = details.participants
                  .filter((p) => !p.isSelf)
                  .map((p) => p.name.split(' ')[0])
                  .join(', ');

                return (
                  <TouchableOpacity
                    key={tx.id}
                    activeOpacity={0.75}
                    onPress={() =>
                      navigation.navigate('TransactionDetail', { transactionId: tx.id })
                    }
                  >
                    <Card style={styles.recentCard}>
                      <View style={styles.recentTop}>
                        <View style={styles.recentLeft}>
                          <Text style={[styles.recentMerchant, { color: colors.text }]}>
                            {tx.merchantName}
                          </Text>
                          <Text style={[styles.recentMeta, { color: colors.textMuted }]}>
                            With {otherNames} · {formatDateTime(details.createdAt)}
                          </Text>
                        </View>
                        <Text style={[styles.recentAmount, { color: colors.text }]}>
                          {formatCurrency(tx.amount, tx.currency)}
                        </Text>
                      </View>
                      <View style={styles.recentBottom}>
                        <Badge
                          label={details.groupName ?? '1-on-1 Split'}
                          variant="neutral"
                        />
                        <Badge
                          label={
                            details.isSimulated
                              ? 'Simulated'
                              : details.externalSplitwiseExpenseId
                                ? `Splitwise #${details.externalSplitwiseExpenseId}`
                                : 'Synced'
                          }
                          variant={details.isSimulated ? 'primary' : 'success'}
                        />
                      </View>
                    </Card>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Add Friend Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Add Friend</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Feather name="x" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Name *</Text>
            <TextInput
              value={newName}
              onChangeText={(t) => {
                setNewName(t);
                setFormError(null);
              }}
              placeholder="e.g., Neha Kulkarni"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.modalInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
              Email (Optional)
            </Text>
            <TextInput
              value={newEmail}
              onChangeText={setNewEmail}
              placeholder="neha@example.com"
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              style={[
                styles.modalInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
              Phone (Optional)
            </Text>
            <TextInput
              value={newPhone}
              onChangeText={setNewPhone}
              placeholder="+91 98765 00000"
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              style={[
                styles.modalInput,
                {
                  backgroundColor: colors.inputBackground,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            {formError ? (
              <Text style={[styles.errorText, { color: colors.danger }]}>{formError}</Text>
            ) : null}

            <View style={styles.modalActions}>
              <Button
                title="Cancel"
                onPress={() => setModalVisible(false)}
                variant="outline"
                style={styles.flex}
              />
              <Button title="Save Friend" onPress={handleAddFriend} style={styles.flex} />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.full,
  },
  addBtnText: {
    ...Typography.caption,
    fontWeight: '700',
  },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  syncBannerText: {
    ...Typography.caption,
    flex: 1,
  },
  content: {
    padding: Spacing.base,
    paddingBottom: Spacing.xxl,
    gap: Spacing.lg,
  },
  section: {
    gap: Spacing.md,
  },
  sectionTitle: {
    ...Typography.h2,
  },
  listGap: {
    gap: Spacing.sm,
  },
  friendCard: {
    padding: Spacing.md,
  },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  friendMid: {
    flex: 1,
    gap: 4,
  },
  friendName: {
    ...Typography.h3,
  },
  badgeWrap: {
    flexDirection: 'row',
  },
  balanceCol: {
    alignItems: 'flex-end',
  },
  balanceAmount: {
    ...Typography.h3,
    fontWeight: '700',
  },
  balanceLabel: {
    ...Typography.micro,
  },
  recentCard: {
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  recentTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  recentLeft: {
    flex: 1,
    gap: 2,
  },
  recentMerchant: {
    ...Typography.h3,
  },
  recentMeta: {
    ...Typography.caption,
  },
  recentAmount: {
    ...Typography.h3,
    fontWeight: '700',
  },
  recentBottom: {
    flexDirection: 'row',
    gap: Spacing.xs,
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
    gap: Spacing.sm,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    ...Typography.h2,
  },
  inputLabel: {
    ...Typography.caption,
    marginTop: Spacing.xs,
  },
  modalInput: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    height: 42,
    ...Typography.body,
  },
  errorText: {
    ...Typography.caption,
  },
  modalActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
});
