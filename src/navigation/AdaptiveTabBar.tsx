import React from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BrandLogo } from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { useResponsive } from '../hooks/useResponsive';
import { Radius, Typography } from '../theme';
import { MainTabParamList } from './types';

const TAB_META: Record<
  keyof MainTabParamList,
  { label: string; icon: keyof typeof Feather.glyphMap }
> = {
  Home: { label: 'Home', icon: 'home' },
  Transactions: { label: 'Transactions', icon: 'file-text' },
  Analytics: { label: 'Analytics', icon: 'bar-chart-2' },
  Friends: { label: 'Friends', icon: 'users' },
  Profile: { label: 'Profile', icon: 'user' },
};

export const AdaptiveTabBar: React.FC<BottomTabBarProps> = ({ state, navigation }) => {
  const { state: appState } = useAppState();
  const { colors, isDark } = useTheme();
  const { isMobile, isTablet, isDesktop } = useResponsive();
  const insets = useSafeAreaInsets();

  const waitingCount = appState.transactions.filter(
    (t) => t.splitStatus === 'waiting'
  ).length;

  const openAddExpense = () => {
    const parent = navigation.getParent();
    if (parent) {
      parent.navigate('ManualTransaction' as never);
    }
  };

  const navigateToTab = (routeKey: string, routeName: string, isFocused: boolean) => {
    const event = navigation.emit({
      type: 'tabPress',
      target: routeKey,
      canPreventDefault: true,
    });
    if (!isFocused && !event.defaultPrevented) {
      navigation.navigate(routeName);
    }
  };

  // Desktop & Tablet: Left Sidebar / Compact Icon Rail
  if (isTablet || isDesktop) {
    return (
      <View
        style={[
          styles.sidebar,
          {
            width: isDesktop ? 236 : 76,
            backgroundColor: colors.surface,
            borderRightColor: colors.border,
            paddingTop: Math.max(insets.top, 20),
            paddingBottom: Math.max(insets.bottom, 20),
          },
        ]}
      >
        <View style={[styles.sidebarBrand, !isDesktop && styles.sidebarBrandCompact]}>
          {isDesktop ? (
            <BrandLogo size="sm" />
          ) : (
            <View style={[styles.compactMark, { backgroundColor: colors.primarySoft }]}>
              <Feather name="users" size={20} color={colors.primary} />
            </View>
          )}
        </View>

        <View style={styles.sidebarNav}>
          {state.routes.map((route, index) => {
            const name = route.name as keyof MainTabParamList;
            const meta = TAB_META[name];
            const isFocused = state.index === index;
            const showBadge = name === 'Transactions' && waitingCount > 0;

            return (
              <TouchableOpacity
                key={route.key}
                onPress={() => navigateToTab(route.key, route.name, isFocused)}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel={meta.label}
                style={[
                  styles.sidebarItem,
                  !isDesktop && styles.sidebarItemCompact,
                  {
                    backgroundColor: isFocused ? colors.primarySoft : 'transparent',
                  },
                ]}
              >
                <View style={styles.sidebarIconWrap}>
                  <Feather
                    name={meta.icon}
                    size={19}
                    color={isFocused ? colors.primary : colors.textMuted}
                  />
                  {showBadge && !isDesktop ? (
                    <View style={styles.dotBadge}>
                      <Text style={styles.dotBadgeText}>
                        {waitingCount > 9 ? '9+' : waitingCount}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {isDesktop ? (
                  <>
                    <Text
                      style={[
                        styles.sidebarLabel,
                        {
                          color: isFocused ? colors.primary : colors.textSecondary,
                          fontWeight: isFocused ? '700' : '500',
                        },
                      ]}
                    >
                      {meta.label}
                    </Text>
                    {showBadge ? (
                      <View style={styles.sidebarBadge}>
                        <Text style={styles.sidebarBadgeText}>{waitingCount}</Text>
                      </View>
                    ) : null}
                  </>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={[styles.sidebarFooter, !isDesktop && styles.sidebarFooterCompact]}>
          <TouchableOpacity
            onPress={openAddExpense}
            activeOpacity={0.85}
            accessibilityLabel="Add manual expense"
            style={[
              styles.addExpenseBtn,
              !isDesktop && styles.addExpenseBtnCompact,
              { backgroundColor: colors.primary },
            ]}
          >
            <Feather name="plus" size={20} color="#FFFFFF" />
            {isDesktop ? <Text style={styles.addExpenseText}>Add Expense</Text> : null}
          </TouchableOpacity>

          {isDesktop ? (
            <View
              style={[
                styles.modePill,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderColor: colors.border,
                },
              ]}
            >
              <View
                style={[
                  styles.modeDot,
                  {
                    backgroundColor:
                      appState.authMode === 'backend' ? colors.primary : '#F59E0B',
                  },
                ]}
              />
              <Text style={[styles.modeText, { color: colors.textMuted }]} numberOfLines={1}>
                {appState.authMode === 'backend' ? 'API Connected' : 'Local Preview'}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  // Mobile (<600px): Bottom bar matching the reference image:
  // Home | Transactions | (+) Add | Analytics | Profile
  const leftRoutes = state.routes.filter((r) => r.name === 'Home' || r.name === 'Transactions');
  const rightRoutes = state.routes.filter((r) => r.name === 'Analytics' || r.name === 'Profile');

  const renderMobileTab = (route: (typeof state.routes)[number]) => {
    const idx = state.routes.findIndex((r) => r.key === route.key);
    const name = route.name as keyof MainTabParamList;
    const meta = TAB_META[name];
    const isFocused = state.index === idx;
    const showBadge = name === 'Transactions' && waitingCount > 0;

    return (
      <TouchableOpacity
        key={route.key}
        onPress={() => navigateToTab(route.key, route.name, isFocused)}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={meta.label}
        style={styles.mobileTab}
      >
        <View style={styles.mobileIconWrap}>
          <Feather
            name={meta.icon}
            size={20}
            color={isFocused ? colors.primary : colors.textMuted}
          />
          {showBadge ? (
            <View style={styles.dotBadge}>
              <Text style={styles.dotBadgeText}>
                {waitingCount > 9 ? '9+' : waitingCount}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          style={[
            styles.mobileLabel,
            {
              color: isFocused ? colors.primary : colors.textMuted,
              fontWeight: isFocused ? '700' : '500',
            },
          ]}
          numberOfLines={1}
        >
          {meta.label}
        </Text>
      </TouchableOpacity>
    );
  };

  if (!isMobile) return null;

  return (
    <View
      style={[
        styles.mobileBar,
        {
          backgroundColor: colors.tabBarBackground,
          borderTopColor: colors.tabBarBorder,
          paddingBottom: Math.max(insets.bottom, 8),
          shadowColor: colors.shadowColor,
          shadowOpacity: isDark ? 0.35 : 0.06,
        },
      ]}
    >
      {leftRoutes.map(renderMobileTab)}

      <View style={styles.centerSlot}>
        <TouchableOpacity
          onPress={openAddExpense}
          activeOpacity={0.86}
          accessibilityRole="button"
          accessibilityLabel="Add manual transaction"
          style={[
            styles.fabButton,
            {
              backgroundColor: colors.primary,
              borderColor: colors.surface,
              shadowColor: colors.primaryDark,
            },
          ]}
        >
          <Feather name="plus" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {rightRoutes.map(renderMobileTab)}
    </View>
  );
};

const styles = StyleSheet.create({
  // Sidebar (Tablet & Desktop)
  sidebar: {
    borderRightWidth: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  sidebarBrand: {
    paddingHorizontal: 8,
    paddingBottom: 24,
  },
  sidebarBrandCompact: {
    alignItems: 'center',
    paddingHorizontal: 0,
  },
  compactMark: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarNav: {
    flex: 1,
    gap: 6,
  },
  sidebarItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: Radius.md,
  },
  sidebarItemCompact: {
    justifyContent: 'center',
    paddingHorizontal: 0,
    width: 48,
    height: 48,
    alignSelf: 'center',
  },
  sidebarIconWrap: {
    position: 'relative',
  },
  sidebarLabel: {
    ...Typography.bodyMedium,
    flex: 1,
  },
  sidebarBadge: {
    backgroundColor: '#E04444',
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  sidebarFooter: {
    gap: 10,
    paddingTop: 12,
  },
  sidebarFooterCompact: {
    alignItems: 'center',
  },
  addExpenseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 44,
    borderRadius: Radius.md,
  },
  addExpenseBtnCompact: {
    width: 46,
    height: 46,
    borderRadius: 23,
  },
  addExpenseText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  modeDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  modeText: {
    fontSize: 11,
    fontWeight: '600',
  },

  // Mobile Bottom Bar
  mobileBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    paddingTop: 8,
    paddingHorizontal: 6,
    minHeight: 66,
    shadowOffset: { width: 0, height: -2 },
    shadowRadius: 8,
    elevation: 6,
  },
  mobileTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 2,
  },
  mobileIconWrap: {
    position: 'relative',
  },
  mobileLabel: {
    fontSize: 10.5,
    letterSpacing: 0.1,
  },
  dotBadge: {
    position: 'absolute',
    top: -5,
    right: -9,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#E04444',
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  centerSlot: {
    width: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Platform.OS === 'web' ? -22 : -24,
    borderWidth: 3,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
  },
});
