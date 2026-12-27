import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Feather } from '@expo/vector-icons';
import {
  Avatar,
  Badge,
  Card,
  CategoryIcon,
  EmptyState,
  ScreenHeader,
} from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { useResponsive } from '../hooks/useResponsive';
import { RootStackParamList } from '../navigation/types';
import { Radius, Spacing, Typography } from '../theme';
import { formatCurrency, formatDateTime } from '../utils/formatters';

type FriendDetailRouteProp = RouteProp<RootStackParamList, 'FriendDetail'>;
type FriendDetailNavProp = NativeStackNavigationProp<RootStackParamList, 'FriendDetail'>;

export const FriendDetailScreen: React.FC = () => {
  const route = useRoute<FriendDetailRouteProp>();
  const navigation = useNavigation<FriendDetailNavProp>();
  const { state } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet, horizontalPadding } = useResponsive();
  const currency = state.settings.currency;

  const friend = state.friends.find((f) => f.id === route.params.friendId);

  const sharedExpenses = useMemo(() => {
    if (!friend) return [];
    return state.transactions
      .filter(
        (tx) =>
          tx.splitStatus === 'split' &&
          tx.splitDetails?.participants.some((p) => p.participantId === friend.id)
      )
      .sort(
        (a, b) =>
          new Date(b.splitDetails!.createdAt).getTime() -
          new Date(a.splitDetails!.createdAt).getTime()
      );
  }, [state.transactions, friend]);

  if (!friend) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <ScreenHeader title="Friend Details" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="user"
          title="Friend not found"
          description="Could not find this contact."
          actionLabel="Go Back"
          onAction={() => navigation.goBack()}
        />
      </SafeAreaView>
    );
  }

  const swStatus =
    friend.splitwiseStatus === 'connected'
      ? { label: 'Splitwise Connected (Mock)', variant: 'success' as const }
      : friend.splitwiseStatus === 'pending'
        ? { label: 'Invite Pending (Mock)', variant: 'warning' as const }
        : { label: 'Not Linked to Splitwise', variant: 'neutral' as const };

  const balanceText =
    friend.netBalance > 0
      ? `Owes you ${formatCurrency(friend.netBalance, currency)}`
      : friend.netBalance < 0
        ? `You owe ${formatCurrency(Math.abs(friend.netBalance), currency)}`
        : 'All settled up';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <ScreenHeader title="Friend Profile" onBack={() => navigation.goBack()} />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: horizontalPadding,
            maxWidth: isDesktop || isTablet ? 820 : undefined,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Card elevated style={styles.heroCard}>
          <Avatar name={friend.name} color={friend.avatarColor} size={68} />
          <Text style={[styles.name, { color: colors.text }]}>{friend.name}</Text>
          <Badge label={swStatus.label} variant={swStatus.variant} />
          <View style={[styles.balancePill, { backgroundColor: colors.surfaceSecondary }]}>
            <Text
              style={[
                styles.balanceText,
                {
                  color:
                    friend.netBalance > 0
                      ? colors.success
                      : friend.netBalance < 0
                        ? colors.danger
                        : colors.textSecondary,
                },
              ]}
            >
              {balanceText}
            </Text>
          </View>
        </Card>

        <Card style={styles.infoCard}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Contact Info</Text>
          <View style={[styles.infoRow, { borderBottomColor: colors.borderSubtle }]}>
            <Feather name="mail" size={16} color={colors.textMuted} />
            <Text style={[styles.infoVal, { color: colors.text }]}>{friend.email}</Text>
          </View>
          <View style={[styles.infoRow, { borderBottomColor: colors.borderSubtle }]}>
            <Feather name="phone" size={16} color={colors.textMuted} />
            <Text style={[styles.infoVal, { color: colors.text }]}>{friend.phone}</Text>
          </View>
          <View style={styles.infoRowNoBorder}>
            <Feather name="clock" size={16} color={colors.textMuted} />
            <Text style={[styles.infoVal, { color: colors.textMuted }]}>
              Last activity: {formatDateTime(friend.lastActivityAt)}
            </Text>
          </View>
        </Card>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Shared Expenses ({sharedExpenses.length})
          </Text>
          {sharedExpenses.length === 0 ? (
            <EmptyState
              icon="file-text"
              title="No shared expenses yet"
              description={`Split a transaction with ${friend.name} to track shared bills here.`}
            />
          ) : (
            <View style={styles.listGap}>
              {sharedExpenses.map((tx) => {
                const friendShare = tx.splitDetails?.participants.find(
                  (p) => p.participantId === friend.id
                );
                return (
                  <TouchableOpacity
                    key={tx.id}
                    activeOpacity={0.75}
                    onPress={() =>
                      navigation.navigate('TransactionDetail', { transactionId: tx.id })
                    }
                  >
                    <Card style={styles.txCard}>
                      <View style={styles.txRow}>
                        <CategoryIcon category={tx.category} size={40} />
                        <View style={styles.txMid}>
                          <Text style={[styles.txMerchant, { color: colors.text }]}>
                            {tx.merchantName}
                          </Text>
                          <Text style={[styles.txMeta, { color: colors.textMuted }]}>
                            Total {formatCurrency(tx.amount, tx.currency)} ·{' '}
                            {formatDateTime(tx.dateTime)}
                          </Text>
                        </View>
                        <View style={styles.txRight}>
                          <Text style={[styles.shareAmt, { color: colors.primary }]}>
                            {formatCurrency(friendShare?.shareAmount ?? 0, tx.currency)}
                          </Text>
                          <Text style={[styles.shareSub, { color: colors.textMuted }]}>
                            their share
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
      </ScrollView>
    </SafeAreaView>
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
  heroCard: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
    gap: Spacing.sm,
  },
  name: {
    ...Typography.h1,
    marginTop: Spacing.xs,
  },
  balancePill: {
    marginTop: Spacing.xs,
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.full,
  },
  balanceText: {
    ...Typography.bodyMedium,
    fontWeight: '700',
  },
  infoCard: {
    gap: Spacing.xs,
  },
  sectionTitle: {
    ...Typography.h3,
    marginBottom: Spacing.xs,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  infoRowNoBorder: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  infoVal: {
    ...Typography.body,
  },
  section: {
    gap: Spacing.sm,
  },
  listGap: {
    gap: Spacing.sm,
  },
  txCard: {
    padding: Spacing.md,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  txMid: {
    flex: 1,
    gap: 2,
  },
  txMerchant: {
    ...Typography.h3,
  },
  txMeta: {
    ...Typography.caption,
  },
  txRight: {
    alignItems: 'flex-end',
  },
  shareAmt: {
    ...Typography.h3,
    fontWeight: '700',
  },
  shareSub: {
    ...Typography.micro,
  },
});
