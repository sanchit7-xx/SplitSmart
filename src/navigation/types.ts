import { NavigatorScreenParams } from '@react-navigation/native';

export type MainTabParamList = {
  Home: undefined;
  Transactions: undefined;
  Analytics: undefined;
  Friends: undefined;
  Profile: undefined;
};

export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList>;
  TransactionDetail: { transactionId: string };
  SplitTransaction: { transactionId: string };
  ManualTransaction: undefined;
  FriendDetail: { friendId: string };
  BankConnections: undefined;
  NotificationDetection: undefined;
};
