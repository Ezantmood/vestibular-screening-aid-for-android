import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type TextInput,
} from 'react-native';
import { ArrowLeft, Languages, ShieldCheck, type LucideIcon } from 'lucide-react-native';
import { useAuth } from '../../auth/AuthProvider';
import { BrandIcon, HeaderBar, faces } from '../clinic/Visual';
import { Mark, s } from '../clinic/SettingControls';
import { clinicColors as c } from '../clinic/clinicTheme';
import { Reveal } from '../clinic/motion';
import { useFieldReveal, type FieldPage } from '../components/useFieldReveal';

const Content = createContext<FieldPage | null>(null);

export function AccessLoading({ label }: { label: string }) {
  return (
    <View style={styles.loading} testID="access-loading">
      <BrandIcon size={56} />
      <ActivityIndicator color={c.primary} />
      <Text accessibilityLiveRegion="polite" style={[s.detail, styles.center]}>
        {label}
      </Text>
    </View>
  );
}

export function AccessFrame({
  title,
  icon,
  back,
  children,
  message,
  language = true,
  caution = false,
}: {
  title: string;
  icon?: LucideIcon;
  back?: () => void;
  children: ReactNode;
  message?: string | null;
  language?: boolean;
  caution?: boolean;
}) {
  const auth = useAuth();
  const vi = auth.language === 'vi';
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < (back ? 438 : language ? 370 : 310);
  const small = width / fontScale < 265;
  const scroll = useRef<ScrollView>(null);
  const content = useRef<View>(null);
  useEffect(() => {
    if (message) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [scroll, message]);
  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <HeaderBar>
        {back && (
          <Pressable
            android_disableSound
            testID="auth-back"
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Quay lại đăng nhập' : 'Back to sign-in'}
            accessibilityState={{ disabled: auth.busy }}
            disabled={auth.busy}
            onPress={back}
            style={({ pressed }) => [styles.back, pressed && s.pressed]}
          >
            <ArrowLeft color={c.primary} size={22} />
          </Pressable>
        )}
        <View style={[s.inline, s.flex, styles.brandRow]}>
          <BrandIcon size={34} />
          <Text style={[s.flex, styles.brand]} accessibilityLabel="Vestibular Screening Aid">
            {compact ? 'VSA' : 'Vestibular Screening Aid'}
          </Text>
        </View>
        {language && (
          <Pressable
            android_disableSound
            testID="auth-language"
            accessibilityRole="button"
            accessibilityLabel={vi ? 'English' : 'Tiếng Việt'}
            onPress={() => auth.changeLanguage(vi ? 'en' : 'vi')}
            style={({ pressed }) => [styles.language, pressed && s.pressedAction]}
          >
            <View style={styles.pill}>
              {!small && <Languages color={c.primary} size={17} />}
              <Text style={styles.languageText}>
                {small ? (vi ? 'EN' : 'VI') : vi ? 'English' : 'Tiếng Việt'}
              </Text>
            </View>
          </Pressable>
        )}
      </HeaderBar>
      <ScrollView
        ref={scroll}
        testID="access-content"
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Content.Provider value={{ scroll, content, inset: styles.content.padding }}>
          <Reveal>
            <View ref={content} collapsable={false} style={s.stack}>
              <View style={s.inline}>
                {icon && !small && <Mark icon={icon} tint={caution ? 'orange' : 'blue'} />}
                <Text
                  accessibilityRole="header"
                  testID="auth-title"
                  style={[s.flex, styles.heading, small && styles.compactHeading]}
                >
                  {title}
                </Text>
              </View>
              {children}
              <View style={styles.disclaimer}>
                <ShieldCheck color={c.muted} size={17} />
                <Text style={[s.detail, s.flex]}>
                  {vi
                    ? 'Chỉ dùng hồ sơ giả, lưu trên máy. Không dùng để chẩn đoán.'
                    : 'Fictional records only. Records stay on this device. Not for diagnosis.'}
                </Text>
              </View>
            </View>
          </Reveal>
        </Content.Provider>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// Keep the problem text and its input together when the keyboard reduces the page.
export function useFieldIssue(input: React.RefObject<TextInput | null>, message?: string) {
  const field = useRef<View>(null);
  const page = useContext(Content);
  useEffect(() => {
    if (message) input.current?.focus();
  }, [input, message]);
  useFieldReveal(page, message ? field : null, message);
  return field;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 14,
    backgroundColor: c.background,
  },
  center: { textAlign: 'center' },
  back: {
    height: 48,
    width: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -8,
  },
  brandRow: { minHeight: 48, gap: 8 },
  brand: { fontFamily: faces.bold, color: c.ink, fontSize: 14, lineHeight: 20 },
  language: { alignItems: 'center', justifyContent: 'center', minWidth: 48, minHeight: 48 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: c.background,
    borderRadius: 12,
  },
  languageText: { fontSize: 13, lineHeight: 18, fontFamily: faces.semi, color: c.primary },
  content: { padding: 16, paddingBottom: 30, alignSelf: 'center', width: '100%', maxWidth: 520 },
  heading: {
    fontFamily: faces.bold,
    fontSize: 26,
    lineHeight: 35,
    letterSpacing: -0.5,
    color: c.ink,
  },
  disclaimer: { flexDirection: 'row', gap: 8, paddingHorizontal: 5, alignItems: 'flex-start' },
  compactHeading: { fontSize: 21, lineHeight: 28 },
});
