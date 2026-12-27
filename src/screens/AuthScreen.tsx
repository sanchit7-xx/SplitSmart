import React, { useEffect, useState } from 'react';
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
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import { BrandLogo, Button, Card } from '../components/common';
import { useAppState, useTheme } from '../context/AppStateContext';
import { useResponsive } from '../hooks/useResponsive';
import { API_BASE_URL } from '../services/apiClient';
import { Radius, Spacing, Typography } from '../theme';

type AuthStage = 'splash' | 'onboarding' | 'auth';
type AuthTab = 'login' | 'register';

const ONBOARDING_SLIDES = [
  {
    title: 'Split Expenses\nEffortlessly',
    subtitle: 'Detect payments, suggest friends and add to Splitwise in one tap.',
    icon: 'check-circle' as const,
  },
  {
    title: 'Smart Merchant\nMemory',
    subtitle: 'Remember who you split with at your favorite places automatically.',
    icon: 'users' as const,
  },
  {
    title: 'Track Every\nRupee Clearly',
    subtitle: 'Clean monthly summaries, category charts and pending balance alerts.',
    icon: 'pie-chart' as const,
  },
];

export const AuthScreen: React.FC = () => {
  const { loginWithBackend, registerWithBackend, continueOfflineMock } = useAppState();
  const { colors } = useTheme();
  const { isDesktop, isTablet } = useResponsive();

  const [stage, setStage] = useState<AuthStage>('auth');
  const [slideIndex, setSlideIndex] = useState(0);
  const [tab, setTab] = useState<AuthTab>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [country, setCountry] = useState('India');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Allow quick preview of splash -> onboarding when requested
  useEffect(() => {
    if (stage !== 'splash') return;
    const timer = setTimeout(() => setStage('onboarding'), 1100);
    return () => clearTimeout(timer);
  }, [stage]);

  const handleSubmit = async () => {
    setErrorMsg(null);
    if (!email.trim() || !password) {
      setErrorMsg('Email and password are required.');
      return;
    }
    if (tab === 'register' && !fullName.trim()) {
      setErrorMsg('Full name is required to create an account.');
      return;
    }

    setLoading(true);
    try {
      if (tab === 'login') {
        await loginWithBackend(email.trim(), password);
      } else {
        await registerWithBackend({
          email: email.trim(),
          password,
          full_name: fullName.trim(),
          country: country.trim() || 'India',
          default_currency: 'INR',
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  if (stage === 'splash') {
    return (
      <SafeAreaView style={[styles.splashSafe, { backgroundColor: colors.surface }]}>
        <View style={styles.splashCenter}>
          <BrandLogo size="lg" stacked showTagline />
          <View style={[styles.splashTrack, { backgroundColor: colors.primarySoft }]}>
            <View style={[styles.splashFill, { backgroundColor: colors.primary }]} />
          </View>
        </View>
        <Svg width="100%" height={110} viewBox="0 0 400 110" preserveAspectRatio="none">
          <Path
            d="M0,45 C120,10 260,95 400,35 L400,110 L0,110 Z"
            fill={colors.primarySoft}
            opacity={0.75}
          />
          <Path
            d="M0,75 C140,45 270,115 400,60 L400,110 L0,110 Z"
            fill={colors.primary}
            opacity={0.14}
          />
        </Svg>
      </SafeAreaView>
    );
  }

  if (stage === 'onboarding') {
    const slide = ONBOARDING_SLIDES[slideIndex];
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <View style={styles.onboardOuter}>
          <Card elevated style={styles.onboardCard}>
            <View style={styles.skipRow}>
              <TouchableOpacity onPress={() => setStage('auth')}>
                <Text style={[styles.skipText, { color: colors.textMuted }]}>Skip</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.illustrationBox, { backgroundColor: colors.primarySoft }]}>
              <Svg width={200} height={150} viewBox="0 0 200 150">
                <Circle cx="100" cy="75" r="58" fill="#FFFFFF" opacity={0.9} />
                <Rect x="72" y="34" width="62" height="82" rx="10" fill="#FFFFFF" stroke={colors.border} strokeWidth="2" />
                <Rect x="84" y="50" width="38" height="6" rx="3" fill={colors.primarySoft} />
                <Rect x="84" y="64" width="28" height="6" rx="3" fill={colors.border} />
                <Rect x="84" y="78" width="34" height="6" rx="3" fill={colors.border} />
                <Rect x="84" y="92" width="22" height="6" rx="3" fill={colors.primarySoft} />
                <Circle cx="136" cy="48" r="18" fill={colors.primary} />
                <Path
                  d="M128 48 L134 54 L145 42"
                  stroke="#FFFFFF"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                <Circle cx="62" cy="96" r="22" fill={colors.primaryDark} opacity={0.95} />
                <Path
                  d="M52 96 H72 M62 86 V106"
                  stroke="#FFFFFF"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </Svg>
            </View>

            <Text style={[styles.onboardTitle, { color: colors.text }]}>{slide.title}</Text>
            <Text style={[styles.onboardSub, { color: colors.textMuted }]}>{slide.subtitle}</Text>

            <View style={styles.onboardFooter}>
              <View style={styles.dotsRow}>
                {ONBOARDING_SLIDES.map((_, idx) => (
                  <View
                    key={idx}
                    style={[
                      styles.dot,
                      {
                        width: idx === slideIndex ? 22 : 8,
                        backgroundColor: idx === slideIndex ? colors.primary : colors.border,
                      },
                    ]}
                  />
                ))}
              </View>

              <TouchableOpacity
                onPress={() => {
                  if (slideIndex < ONBOARDING_SLIDES.length - 1) {
                    setSlideIndex((i) => i + 1);
                  } else {
                    setStage('auth');
                  }
                }}
                activeOpacity={0.85}
                style={[styles.nextCircle, { backgroundColor: colors.primary }]}
                accessibilityLabel="Next slide"
              >
                <Feather name="arrow-right" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            (isDesktop || isTablet) && styles.scrollWide,
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.authGrid, isDesktop && styles.authGridDesktop]}>
            {/* Left Brand Showcase Panel on Desktop */}
            {isDesktop ? (
              <Card elevated style={styles.showcaseCard}>
                <BrandLogo size="md" />
                <Text style={[styles.showcaseTitle, { color: colors.text }]}>
                  Split Expenses{'\n'}Effortlessly
                </Text>
                <Text style={[styles.showcaseSub, { color: colors.textMuted }]}>
                  Detect payments automatically, suggest the right friends using merchant memory, and sync to Splitwise with one tap.
                </Text>

                <View style={styles.featureList}>
                  {[
                    { icon: 'zap' as const, text: 'Automatic payment detection & smart alerts' },
                    { icon: 'users' as const, text: 'Merchant-based friend suggestions' },
                    { icon: 'pie-chart' as const, text: 'Clean monthly & category analytics' },
                    { icon: 'shield' as const, text: 'Secure Django + PostgreSQL backend' },
                  ].map((item) => (
                    <View key={item.text} style={styles.featureRow}>
                      <View style={[styles.featureIcon, { backgroundColor: colors.primarySoft }]}>
                        <Feather name={item.icon} size={16} color={colors.primary} />
                      </View>
                      <Text style={[styles.featureText, { color: colors.textSecondary }]}>
                        {item.text}
                      </Text>
                    </View>
                  ))}
                </View>

                <TouchableOpacity
                  onPress={() => {
                    setSlideIndex(0);
                    setStage('onboarding');
                  }}
                  style={styles.tourLink}
                >
                  <Feather name="play-circle" size={15} color={colors.primary} />
                  <Text style={[styles.tourText, { color: colors.primary }]}>
                    View quick app tour
                  </Text>
                </TouchableOpacity>
              </Card>
            ) : null}

            {/* Auth Form Card */}
            <Card elevated style={[styles.formCard, isDesktop && styles.formCardDesktop]}>
              {!isDesktop ? (
                <View style={styles.mobileBrand}>
                  <BrandLogo size="md" />
                  <Text style={[styles.mobileTagline, { color: colors.textMuted }]}>
                    Detect · Split · Track
                  </Text>
                </View>
              ) : (
                <View style={styles.desktopFormHead}>
                  <Text style={[styles.desktopFormTitle, { color: colors.text }]}>
                    {tab === 'login' ? 'Welcome back' : 'Create your account'}
                  </Text>
                  <Text style={[styles.desktopFormSub, { color: colors.textMuted }]}>
                    {tab === 'login'
                      ? 'Sign in to manage and split your expenses'
                      : 'Start tracking and splitting expenses in seconds'}
                  </Text>
                </View>
              )}

              {/* Segmented Toggle matching reference image */}
              <View style={[styles.segmented, { backgroundColor: colors.surfaceSecondary }]}>
                <TouchableOpacity
                  onPress={() => {
                    setTab('login');
                    setErrorMsg(null);
                  }}
                  activeOpacity={0.85}
                  style={[
                    styles.segBtn,
                    tab === 'login' && { backgroundColor: colors.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.segText,
                      { color: tab === 'login' ? '#FFFFFF' : colors.textSecondary },
                    ]}
                  >
                    Sign In
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setTab('register');
                    setErrorMsg(null);
                  }}
                  activeOpacity={0.85}
                  style={[
                    styles.segBtn,
                    tab === 'register' && { backgroundColor: colors.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.segText,
                      { color: tab === 'register' ? '#FFFFFF' : colors.textSecondary },
                    ]}
                  >
                    Sign Up
                  </Text>
                </TouchableOpacity>
              </View>

              {tab === 'register' ? (
                <View style={styles.inputGroup}>
                  <View
                    style={[
                      styles.inputBox,
                      { backgroundColor: colors.inputBackground, borderColor: colors.border },
                    ]}
                  >
                    <Feather name="user" size={16} color={colors.textMuted} />
                    <TextInput
                      value={fullName}
                      onChangeText={setFullName}
                      placeholder="Full Name"
                      placeholderTextColor={colors.textMuted}
                      style={[styles.input, { color: colors.text }]}
                    />
                  </View>

                  <View
                    style={[
                      styles.inputBox,
                      { backgroundColor: colors.inputBackground, borderColor: colors.border },
                    ]}
                  >
                    <Feather name="globe" size={16} color={colors.textMuted} />
                    <TextInput
                      value={country}
                      onChangeText={setCountry}
                      placeholder="Country (e.g. India)"
                      placeholderTextColor={colors.textMuted}
                      style={[styles.input, { color: colors.text }]}
                    />
                  </View>
                </View>
              ) : null}

              <View
                style={[
                  styles.inputBox,
                  { backgroundColor: colors.inputBackground, borderColor: colors.border },
                ]}
              >
                <Feather name="mail" size={16} color={colors.textMuted} />
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="Email"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.input, { color: colors.text }]}
                />
              </View>

              <View
                style={[
                  styles.inputBox,
                  { backgroundColor: colors.inputBackground, borderColor: colors.border },
                ]}
              >
                <Feather name="lock" size={16} color={colors.textMuted} />
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  placeholder="Password"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.input, { color: colors.text }]}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Feather
                    name={showPassword ? 'eye-off' : 'eye'}
                    size={16}
                    color={colors.textMuted}
                  />
                </TouchableOpacity>
              </View>

              {errorMsg ? (
                <View style={[styles.errorBox, { backgroundColor: colors.coralSoft }]}>
                  <Feather name="alert-circle" size={15} color={colors.coral} />
                  <Text style={[styles.errorText, { color: colors.coral }]}>{errorMsg}</Text>
                </View>
              ) : null}

              <Button
                title={tab === 'login' ? 'Sign In' : 'Create Account'}
                onPress={handleSubmit}
                loading={loading}
                size="lg"
                style={styles.submitBtn}
              />

              <View style={styles.dividerRow}>
                <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                <Text style={[styles.dividerText, { color: colors.textMuted }]}>
                  or continue with
                </Text>
                <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
              </View>

              <Button
                title="Preview App (Offline Mode)"
                variant="outline"
                onPress={continueOfflineMock}
                icon={<Feather name="smartphone" size={16} color={colors.primary} />}
              />

              {!isDesktop ? (
                <View style={styles.mobileFooterLinks}>
                  <TouchableOpacity
                    onPress={() => {
                      setSlideIndex(0);
                      setStage('onboarding');
                    }}
                  >
                    <Text style={[styles.tourText, { color: colors.primary }]}>App Tour</Text>
                  </TouchableOpacity>
                  <Text style={[styles.dotSep, { color: colors.textMuted }]}>•</Text>
                  <Text style={[styles.apiHint, { color: colors.textMuted }]} numberOfLines={1}>
                    {API_BASE_URL}
                  </Text>
                </View>
              ) : (
                <Text style={[styles.apiHintCenter, { color: colors.textMuted }]} numberOfLines={1}>
                  Backend: {API_BASE_URL}
                </Text>
              )}
            </Card>
          </View>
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
  splashSafe: {
    flex: 1,
    justifyContent: 'space-between',
  },
  splashCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
  },
  splashTrack: {
    width: 110,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  splashFill: {
    width: '48%',
    height: '100%',
    borderRadius: 3,
  },
  onboardOuter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
  },
  onboardCard: {
    width: '100%',
    maxWidth: 420,
    padding: Spacing.xl,
    gap: Spacing.lg,
  },
  skipRow: {
    alignItems: 'flex-end',
  },
  skipText: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  illustrationBox: {
    height: 190,
    borderRadius: Radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onboardTitle: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
    textAlign: 'center',
    lineHeight: 34,
  },
  onboardSub: {
    ...Typography.body,
    textAlign: 'center',
    paddingHorizontal: Spacing.sm,
  },
  onboardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  nextCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: Spacing.base,
  },
  scrollWide: {
    padding: Spacing.xxl,
    alignItems: 'center',
  },
  authGrid: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  authGridDesktop: {
    maxWidth: 960,
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 24,
  },
  showcaseCard: {
    flex: 1.05,
    padding: 36,
    justifyContent: 'center',
    gap: 20,
  },
  showcaseTitle: {
    fontSize: 34,
    fontWeight: '800',
    lineHeight: 40,
    letterSpacing: -0.7,
    marginTop: 8,
  },
  showcaseSub: {
    fontSize: 15,
    lineHeight: 22,
  },
  featureList: {
    gap: 14,
    marginTop: 6,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  featureIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureText: {
    ...Typography.bodyMedium,
    flex: 1,
  },
  tourLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  tourText: {
    ...Typography.caption,
    fontWeight: '700',
  },
  formCard: {
    width: '100%',
    padding: 24,
    gap: 14,
  },
  formCardDesktop: {
    flex: 1,
    padding: 32,
    justifyContent: 'center',
  },
  mobileBrand: {
    alignItems: 'center',
    marginBottom: 6,
    gap: 4,
  },
  mobileTagline: {
    ...Typography.caption,
  },
  desktopFormHead: {
    marginBottom: 4,
    gap: 4,
  },
  desktopFormTitle: {
    ...Typography.h1,
  },
  desktopFormSub: {
    ...Typography.body,
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: Radius.full,
    padding: 4,
  },
  segBtn: {
    flex: 1,
    height: 38,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  inputGroup: {
    gap: 12,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    height: 48,
  },
  input: {
    flex: 1,
    fontSize: 14.5,
    paddingVertical: 0,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: Radius.sm,
  },
  errorText: {
    ...Typography.caption,
    flex: 1,
  },
  submitBtn: {
    marginTop: 4,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 2,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    ...Typography.caption,
  },
  mobileFooterLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  dotSep: {
    fontSize: 12,
  },
  apiHint: {
    fontSize: 11,
    maxWidth: 200,
  },
  apiHintCenter: {
    fontSize: 11,
    textAlign: 'center',
    marginTop: 4,
  },
});
