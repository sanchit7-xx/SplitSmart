import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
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
import { Badge, Button, Card, ScreenHeader } from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { useResponsive } from '../hooks/useResponsive';
import { RootStackParamList } from '../navigation/types';
import { ALL_CATEGORIES, Radius, Spacing, Typography } from '../theme';
import { Category, CurrencyCode, PaymentMethod } from '../types';
import { formatCurrency, getCurrencySymbol } from '../utils/formatters';

type ManualNavProp = NativeStackNavigationProp<RootStackParamList, 'ManualTransaction'>;

const CURRENCIES: CurrencyCode[] = ['INR', 'USD', 'EUR', 'GBP'];
const PAYMENT_METHODS: PaymentMethod[] = [
  'UPI',
  'Credit Card',
  'Debit Card',
  'Cash',
  'NetBanking',
];

export const ManualTransactionScreen: React.FC = () => {
  const navigation = useNavigation<ManualNavProp>();
  const { state, addManualTransaction } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet, horizontalPadding } = useResponsive();

  const [merchantName, setMerchantName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(state.settings.currency);
  const [dateInput, setDateInput] = useState('2026-12-15');
  const [category, setCategory] = useState<Category>('Food');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    state.settings.manualTransaction.defaultPaymentMethod
  );
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedTxId, setSavedTxId] = useState<string | null>(null);
  const [savedSummary, setSavedSummary] = useState<{ merchant: string; amount: number; currency: CurrencyCode } | null>(null);

  const handlePickPresetDate = (daysAgo: number) => {
    const base = new Date('2026-12-15T12:00:00+05:30');
    base.setDate(base.getDate() - daysAgo);
    const yyyy = base.getFullYear();
    const mm = String(base.getMonth() + 1).padStart(2, '0');
    const dd = String(base.getDate()).padStart(2, '0');
    setDateInput(`${yyyy}-${mm}-${dd}`);
    setFormError(null);
  };

  const handleSave = async () => {
    const trimmedMerchant = merchantName.trim();
    const parsedAmount = Number.parseFloat(amountText);

    if (!trimmedMerchant) {
      setFormError('Please enter a merchant or expense name.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Please enter a valid positive amount.');
      return;
    }
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(dateInput.trim())) {
      setFormError('Date must be in YYYY-MM-DD format (e.g., 2026-12-15).');
      return;
    }

    const parsedDate = new Date(`${dateInput.trim()}T14:30:00+05:30`);
    if (Number.isNaN(parsedDate.getTime())) {
      setFormError('Please enter a valid calendar date.');
      return;
    }

    setFormError(null);
    setSaving(true);
    try {
      const created = await addManualTransaction({
        merchantName: trimmedMerchant,
        amount: parsedAmount,
        currency,
        dateTime: parsedDate.toISOString(),
        category,
        paymentMethod,
        notes,
      });
      setSavedTxId(created.id);
      setSavedSummary({
        merchant: created.merchantName,
        amount: created.amount,
        currency: created.currency,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save transaction.');
    } finally {
      setSaving(false);
    }
  };

  if (savedTxId && savedSummary) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        <ScreenHeader title="Transaction Added" />
        <ScrollView contentContainerStyle={styles.content}>
          <Card elevated style={styles.savedCard}>
            <View style={[styles.savedIcon, { backgroundColor: colors.successSoft }]}>
              <Feather name="check-circle" size={32} color={colors.success} />
            </View>
            <Text style={[styles.savedTitle, { color: colors.text }]}>
              Saved to Transactions
            </Text>
            <Text style={[styles.savedSub, { color: colors.textSecondary }]}>
              {savedSummary.merchant} ·{' '}
              {formatCurrency(savedSummary.amount, savedSummary.currency)}
            </Text>
            <Badge label="Status: Waiting to Split" variant="warning" />
          </Card>

          <View style={styles.savedActions}>
            <Button
              title="Split This Expense Now"
              onPress={() =>
                navigation.replace('SplitTransaction', { transactionId: savedTxId })
              }
              size="lg"
              icon={<Feather name="users" size={18} color={colors.primaryText} />}
            />
            <Button
              title="View Transactions List"
              onPress={() => navigation.navigate('MainTabs', { screen: 'Transactions' })}
              variant="secondary"
              size="md"
            />
            <Button
              title="Add Another Expense"
              onPress={() => {
                setSavedTxId(null);
                setSavedSummary(null);
                setMerchantName('');
                setAmountText('');
                setNotes('');
              }}
              variant="outline"
              size="md"
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <ScreenHeader
        title="Add Manual Transaction"
        subtitle="Record cash, UPI, or offline spends"
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingHorizontal: horizontalPadding,
              maxWidth: isDesktop || isTablet ? 680 : undefined,
              width: '100%',
              alignSelf: 'center',
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <Card style={styles.formCard}>
            {/* Merchant */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Merchant Name *
              </Text>
              <TextInput
                value={merchantName}
                onChangeText={(t) => {
                  setMerchantName(t);
                  setFormError(null);
                }}
                placeholder="e.g., ABC Grocery, Swiggy, Local Auto"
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
            </View>

            {/* Amount & Currency */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Amount *</Text>
              <View
                style={[
                  styles.amountBox,
                  {
                    backgroundColor: colors.inputBackground,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.currencySign, { color: colors.primary }]}>
                  {getCurrencySymbol(currency)}
                </Text>
                <TextInput
                  value={amountText}
                  onChangeText={(t) => {
                    setAmountText(t.replace(/[^0-9.]/g, ''));
                    setFormError(null);
                  }}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.amountInput, { color: colors.text }]}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Currency</Text>
              <View style={styles.chipsWrap}>
                {CURRENCIES.map((cur) => {
                  const active = currency === cur;
                  return (
                    <TouchableOpacity
                      key={cur}
                      onPress={() => setCurrency(cur)}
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
                        {getCurrencySymbol(cur)} {cur}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Date */}
            <View style={styles.fieldGroup}>
              <View style={styles.dateHeaderRow}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>
                  Date (YYYY-MM-DD) *
                </Text>
                <View style={styles.dateQuickRow}>
                  <TouchableOpacity
                    onPress={() => handlePickPresetDate(0)}
                    style={[styles.quickDateBtn, { backgroundColor: colors.surfaceSecondary }]}
                  >
                    <Text style={[styles.quickDateText, { color: colors.primary }]}>Today</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handlePickPresetDate(1)}
                    style={[styles.quickDateBtn, { backgroundColor: colors.surfaceSecondary }]}
                  >
                    <Text style={[styles.quickDateText, { color: colors.primary }]}>Yesterday</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <TextInput
                value={dateInput}
                onChangeText={(t) => {
                  setDateInput(t);
                  setFormError(null);
                }}
                placeholder="2026-12-15"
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
            </View>

            {/* Category */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Category</Text>
              <View style={styles.chipsWrap}>
                {ALL_CATEGORIES.map((cat) => {
                  const active = category === cat;
                  return (
                    <TouchableOpacity
                      key={cat}
                      onPress={() => setCategory(cat)}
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
                        {cat}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Payment Method */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Payment Method</Text>
              <View style={styles.chipsWrap}>
                {PAYMENT_METHODS.map((pm) => {
                  const active = paymentMethod === pm;
                  return (
                    <TouchableOpacity
                      key={pm}
                      onPress={() => setPaymentMethod(pm)}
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
            </View>

            {/* Notes */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Notes (Optional)
              </Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Add description, items, or split context..."
                placeholderTextColor={colors.textMuted}
                multiline
                numberOfLines={3}
                style={[
                  styles.textArea,
                  {
                    backgroundColor: colors.inputBackground,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
              />
            </View>

            {formError ? (
              <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft }]}>
                <Feather name="alert-circle" size={16} color={colors.danger} />
                <Text style={[styles.errorText, { color: colors.danger }]}>{formError}</Text>
              </View>
            ) : null}
          </Card>

          <Button
            title="Save Transaction"
            onPress={handleSave}
            loading={saving}
            size="lg"
            icon={<Feather name="check" size={18} color={colors.primaryText} />}
          />
        </ScrollView>
      </KeyboardAvoidingView>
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
  content: {
    padding: Spacing.base,
    paddingBottom: Spacing.xxl,
    gap: Spacing.base,
  },
  formCard: {
    gap: Spacing.base,
  },
  fieldGroup: {
    gap: Spacing.xs,
  },
  label: {
    ...Typography.caption,
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    height: 44,
    ...Typography.body,
  },
  amountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    height: 50,
    gap: Spacing.sm,
  },
  currencySign: {
    ...Typography.h1,
  },
  amountInput: {
    flex: 1,
    ...Typography.h2,
    paddingVertical: 0,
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
  dateHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dateQuickRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  quickDateBtn: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  quickDateText: {
    ...Typography.micro,
  },
  textArea: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 76,
    textAlignVertical: 'top',
    ...Typography.body,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  errorText: {
    ...Typography.caption,
    flex: 1,
  },
  savedCard: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
    gap: Spacing.sm,
  },
  savedIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedTitle: {
    ...Typography.h1,
  },
  savedSub: {
    ...Typography.bodyMedium,
  },
  savedActions: {
    gap: Spacing.sm,
  },
});
