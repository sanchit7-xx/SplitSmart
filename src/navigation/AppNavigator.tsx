import React from 'react';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAppState, useTheme } from '../context/AppStateContext';
import { useResponsive } from '../hooks/useResponsive';
import {
  AnalyticsScreen,
  AuthScreen,
  BankConnectionsScreen,
  FriendDetailScreen,
  FriendsScreen,
  HomeScreen,
  ManualTransactionScreen,
  NotificationDetectionScreen,
  ProfileScreen,
  SplitTransactionScreen,
  TransactionDetailScreen,
  TransactionsScreen,
} from '../screens';
import { AdaptiveTabBar } from './AdaptiveTabBar';
import { MainTabParamList, RootStackParamList } from './types';

const Tab = createBottomTabNavigator<MainTabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

const MainTabsNavigator: React.FC = () => {
  const { isMobile } = useResponsive();
  const { colors } = useTheme();

  return (
    <Tab.Navigator
      tabBar={(props) => <AdaptiveTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarPosition: isMobile ? 'bottom' : 'left',
        sceneStyle: {
          backgroundColor: colors.background,
        },
        animation: isMobile ? 'fade' : 'none',
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Transactions" component={TransactionsScreen} />
      <Tab.Screen name="Analytics" component={AnalyticsScreen} />
      <Tab.Screen name="Friends" component={FriendsScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
};

export const AppNavigator: React.FC = () => {
  const { state } = useAppState();
  const { colors, isDark } = useTheme();

  if (state.authMode === 'unauthenticated') {
    return <AuthScreen />;
  }

  const navTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      notification: colors.coral,
    },
  };

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="MainTabs" component={MainTabsNavigator} />
        <Stack.Screen name="TransactionDetail" component={TransactionDetailScreen} />
        <Stack.Screen name="SplitTransaction" component={SplitTransactionScreen} />
        <Stack.Screen
          name="ManualTransaction"
          component={ManualTransactionScreen}
          options={{ animation: 'slide_from_bottom' }}
        />
        <Stack.Screen name="FriendDetail" component={FriendDetailScreen} />
        <Stack.Screen name="BankConnections" component={BankConnectionsScreen} />
        <Stack.Screen name="NotificationDetection" component={NotificationDetectionScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
};
