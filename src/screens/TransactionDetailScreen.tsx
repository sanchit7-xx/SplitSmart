import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Feather } from '@expo/vector-icons';
import {
  Avatar,
  Badge,
  Button,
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

type DetailRouteProp = RouteProp<RootStackParamList, 'TransactionDetail'>;
type DetailNavProp = NativeStackNavigationProp<RootStackParamList, 'TransactionDetail'>;

export const TransactionDetailScreen: React.FC = () => {
  const route = useRoute<DetailRouteProp>();
  const navigation = useNavigation<DetailNavProp>();
  const { state, markTransactionPersonal, updateTransactionStatus } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet, horizontalPadding } = useResponsive();

  const transaction = state.transactions.find(
    (t) => t.id === route.params.transactionId
  );

  if (!transaction) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <ScreenHeader title="Transaction" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="file-text"
          title="Transaction not found"
          description="This transaction may have been removed."
          actionLabel="Go Back"
          onAction={() => navigation.goBack()}
        />
      </SafeAreaView>
    );
  }

  const splitStatusBadge =
    transaction.splitStatus === 'waiting'
      ? { label: 'Waiting to Split', variant: 'warning' as const }
      : transaction.splitStatus === 'split'
        ? { label: 'Split', variant: 'success' as const }
        : { label: 'Personal Expense', variant: 'neutral' as const };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <ScreenHeader
        title="Transaction Details"
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: horizontalPadding,
            maxWidth: isDesktop || isTablet ? 760 : undefined,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero Amount Card */}
        <Card elevated style={styles.heroCard}>
          <CategoryIcon category={transaction.category} size={56} />
          <Text style={[styles.merchantName, { color: colors.text }]}>
            {transaction.merchantName}
          </Text>
          <Text style={[styles.amount, { color: colors.text }]}>
            {formatCurrency(transaction.amount, transaction.currency)}
          </Text>
          <View style={styles.badgeRow}>
            <Badge label={splitStatusBadge.label} variant={splitStatusBadge.variant} />
            <Badge
              label={transaction.paymentStatus}
              variant={
                transaction.paymentStatus === 'Paid'
                  ? 'success'
                  : transaction.paymentStatus === 'Pending'
                    ? 'warning'
                    : transaction.paymentStatus === 'Failed'
                      ? 'danger'
                      : 'info'
              }
            />
            {transaction.isManual ? <Badge label="Manual Entry" variant="info" /> : null}
          </View>
        </Card>

        {/* Metadata Card */}
        <Card style={styles.metaCard}>
          <Text style={[styles.sectionHeading, { color: colors.text }]}>
            Payment Information
          </Text>

          <DetailRow label="Date & Time" value={formatDateTime(transaction.dateTime)} />
          <DetailRow label="Category" value={transaction.category} />
          <DetailRow label="Payment Method" value={transaction.paymentMethod} />
          <DetailRow label="Currency" value={transaction.currency} />
          {transaction.notes ? (
            <DetailRow label="Notes" value={transaction.notes} isLast />
          ) : null}
        </Card>

        {/* Split Breakdown if already split */}
        {transaction.splitStatus === 'split' && transaction.splitDetails ? (
          <Card style={styles.metaCard}>
            <View style={styles.splitHeader}>
              <Text style={[styles.sectionHeading, { color: colors.text }]}>
                Split Breakdown
              </Text>
              <Badge
                label={
                  transaction.splitDetails.isSimulated
                    ? 'Simulated Splitwise'
                    : transaction.splitDetails.externalSplitwiseExpenseId
                      ? `Splitwise #${transaction.splitDetails.externalSplitwiseExpenseId}`
                      : 'Splitwise Synced'
                }
                variant={transaction.splitDetails.isSimulated ? 'primary' : 'success'}
              />
            </View>

            <View style={[styles.groupBanner, { backgroundColor: colors.surfaceSecondary }]}>
              <Feather name="layers" size={15} color={colors.primary} />
              <Text style={[styles.groupText, { color: colors.textSecondary }]}>
                Group: {transaction.splitDetails.groupName ?? 'Individual (No Group)'} ·{' '}
                {transaction.splitDetails.mode === 'equal' ? 'Equal Split' : 'Custom Split'}
              </Text>
            </View>

            <View style={styles.participantList}>
              {transaction.splitDetails.participants.map((p) => (
                <View key={p.participantId} style={styles.participantRow}>
                  <View style={styles.participantLeft}>
                    <Avatar
                      name={p.name}
                      color={p.isSelf ? state.user.avatarColor : colors.accent}
                      size={34}
                    />
                    <Text style={[styles.participantName, { color: colors.text }]}>
                      {p.name}
                    </Text>
                  </View>
                  <Text style={[styles.participantAmt, { color: colors.text }]}>
                    {formatCurrency(p.shareAmount, transaction.currency)}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        {/* Actions */}
        <View style={styles.actionsBlock}>
          {transaction.splitStatus === 'waiting' ? (
            <>
              <Button
                title="Split This Transaction"
                onPress={() =>
                  navigation.navigate('SplitTransaction', { transactionId: transaction.id })
                }
                size="lg"
                icon={<Feather name="users" size={18} color={colors.primaryText} />}
              />
              <Button
                title="Mark as Personal Expense"
                onPress={() => {
                  void markTransactionPersonal(transaction.id);
                }}
                variant="outline"
                size="md"
              />
            </>
          ) : (
            <Button
              title={
                transaction.splitStatus === 'split'
                  ? 'Modify / Re-split Expense'
                  : 'Split This Expense'
              }
              onPress={() =>
                navigation.navigate('SplitTransaction', { transactionId: transaction.id })
              }
              variant="secondary"
              size="lg"
              icon={<Feather name="sliders" size={17} color={colors.primary} />}
            />
          )}
          {state.authMode === 'backend' && transaction.paymentStatus === 'Pending' ? (
            <Button
              title="Mark Payment as Posted"
              onPress={() => {
                void updateTransactionStatus(transaction.id, 'posted', 'Confirmed by user');
              }}
              variant="outline"
              size="md"
            />
          ) : null}
          {state.authMode === 'backend' && transaction.paymentStatus === 'Paid' ? (
            <Button
              title="Mark as Refunded"
              onPress={() => {
                void updateTransactionStatus(transaction.id, 'refunded', 'Merchant refund');
              }}
              variant="outline"
              size="md"
            />
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const DetailRow: React.FC<{ label: string; value: string; isLast?: boolean }> = ({
  label,
  value,
  isLast = false,
}) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.detailRow,
        !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
      ]}
    >
      <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: colors.text }]}>{value}</Text>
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
  heroCard: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
    gap: Spacing.sm,
  },
  merchantName: {
    ...Typography.h2,
    marginTop: Spacing.xs,
  },
  amount: {
    ...Typography.hero,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  metaCard: {
    gap: Spacing.sm,
  },
  sectionHeading: {
    ...Typography.h3,
    marginBottom: Spacing.xs,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: Spacing.sm,
    gap: Spacing.base,
  },
  detailLabel: {
    ...Typography.body,
  },
  detailValue: {
    ...Typography.bodyMedium,
    fontWeight: '600',
    flex: 1,
    textAlign: 'right',
  },
  splitHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  groupBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.sm,
    borderRadius: Radius.sm,
  },
  groupText: {
    ...Typography.caption,
    flex: 1,
  },
  participantList: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  participantLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  participantName: {
    ...Typography.bodyMedium,
  },
  participantAmt: {
    ...Typography.bodyMedium,
    fontWeight: '700',
  },
  actionsBlock: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
});
