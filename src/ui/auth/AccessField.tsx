import { useState, type ReactNode, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { CheckCircle2, Eye, EyeOff, KeyRound, Mail } from 'lucide-react-native';
import { useAuth } from '../../auth/AuthProvider';
import { useFieldIssue } from './AccessFrame';
import { faces } from '../clinic/Visual';
import { s } from '../clinic/SettingControls';
import { clinicColors as c } from '../clinic/clinicTheme';

type FieldName = 'email' | 'password' | 'confirm';
type Input = RefObject<TextInput | null>;

export function AccessField({
  name,
  input,
  next,
  value,
  change,
  error,
  register,
  visible,
  toggle,
  submit,
  hint,
  valid,
  action,
}: {
  name: FieldName;
  input: Input;
  next?: Input;
  value: string;
  change: (value: string) => void;
  error?: string;
  register?: boolean;
  visible?: boolean;
  toggle?: () => void;
  submit: () => void;
  hint?: string;
  valid?: boolean;
  action?: ReactNode;
}) {
  const { language, busy } = useAuth();
  const vi = language === 'vi';
  const { width, fontScale } = useWindowDimensions();
  const small = width / fontScale < 310;
  const [focused, setFocused] = useState(false);
  const group = useFieldIssue(input, error);
  const id = 'auth-' + name;
  const email = name === 'email';
  const label = email
    ? 'Email'
    : name === 'confirm'
      ? vi
        ? 'Nhập lại mật khẩu'
        : 'Repeat password'
      : vi
        ? 'Mật khẩu'
        : 'Password';
  const toggleLabel =
    name === 'confirm'
      ? vi
        ? visible
          ? 'Ẩn mật khẩu nhập lại'
          : 'Hiện mật khẩu nhập lại'
        : visible
          ? 'Hide repeated password'
          : 'Show repeated password'
      : vi
        ? visible
          ? 'Ẩn mật khẩu'
          : 'Hiện mật khẩu'
        : visible
          ? 'Hide password'
          : 'Show password';
  const Icon = email ? Mail : KeyRound;
  const Visibility = visible ? EyeOff : Eye;
  return (
    <View>
      <View ref={group} collapsable={false}>
        <View style={[styles.heading, !!action && !small && styles.withAction]}>
          <Text style={[s.label, s.flex]}>{label}</Text>
          {!small && action}
        </View>
        <View style={[styles.box, focused && styles.focus, error && styles.invalid]}>
          {!small && <Icon size={18} color={error ? c.danger : focused ? c.primary : c.muted} />}
          <TextInput
            ref={input}
            testID={id}
            accessibilityLabel={label}
            accessibilityHint={error ?? hint}
            placeholderTextColor={c.muted}
            value={value}
            editable={!busy}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChangeText={change}
            keyboardType={email ? 'email-address' : 'default'}
            autoComplete={email ? 'email' : register ? 'new-password' : 'current-password'}
            autoCorrect={false}
            autoCapitalize="none"
            secureTextEntry={!email && !visible}
            returnKeyType={next ? 'next' : 'done'}
            submitBehavior={next ? 'submit' : 'blurAndSubmit'}
            onSubmitEditing={() => (next ? next.current?.focus() : submit())}
            style={styles.input}
          />
          {toggle && (
            <Pressable
              testID={id + '-visibility'}
              android_disableSound
              accessibilityLabel={toggleLabel}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={toggle}
              style={({ pressed }) => [styles.toggle, pressed && s.pressed]}
            >
              <Visibility size={21} color={visible ? c.primary : c.muted} />
            </Pressable>
          )}
        </View>
        {error ? (
          <Text
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={styles.error}
            testID={id + '-error'}
          >
            {error}
          </Text>
        ) : hint ? (
          <View style={styles.hint}>
            {valid && <CheckCircle2 color="#076960" size={16} />}
            <Text
              accessibilityLiveRegion="polite"
              testID={id + '-hint'}
              style={[s.flex, s.detail, valid && styles.valid]}
            >
              {hint}
            </Text>
          </View>
        ) : null}
      </View>
      {small && action}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 7 },
  withAction: { marginTop: -10, marginBottom: -1 },
  box: {
    backgroundColor: '#fff',
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 14,
    borderColor: '#B3C4E1',
    paddingLeft: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  input: {
    fontFamily: faces.regular,
    color: c.ink,
    fontSize: 16,
    minHeight: 50,
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 3,
    paddingVertical: 10,
  },
  focus: { borderColor: c.primary, backgroundColor: '#F8FAFF' },
  invalid: { borderColor: c.danger, backgroundColor: '#FFFAFA' },
  toggle: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
  },
  hint: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 6 },
  valid: { color: '#076960', fontFamily: faces.semi },
  error: { color: c.danger, fontFamily: faces.regular, fontSize: 14, lineHeight: 20, marginTop: 5 },
});
