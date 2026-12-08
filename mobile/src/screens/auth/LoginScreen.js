import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  Image,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { getApiBaseUrl, setApiBaseUrl } from '../../api/api';
import Icon from '../../components/Icon';
import Logo, { BRAND_IMAGES } from '../../components/Logo';
import { Spinner } from '../../components/Loader';

// A labelled input in the LocalSaaS style: icon (or +91), the field, an optional button at the end
function Field({ theme, label, icon, prefix, right, ...input }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: theme.colors.text }]}>{label}</Text>
      <View style={[styles.inputRow, { backgroundColor: theme.colors.card, borderColor: focus ? theme.colors.primary : theme.colors.border }]}>
        {prefix ? (
          <Text style={[styles.prefix, { color: theme.colors.text, borderRightColor: theme.colors.border }]}>{prefix}</Text>
        ) : (
          <Icon name={icon} size={19} color={theme.colors.textSecondary} />
        )}
        <TextInput
          {...input}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          placeholderTextColor={theme.colors.textMuted}
          style={[styles.input, { color: theme.colors.text }]}
        />
        {right}
      </View>
    </View>
  );
}

export default function LoginScreen() {
  const { theme, isDark, toggleTheme } = useTheme();
  const { login } = useAuth();

  // No public sign-up: accounts are made by the platform admin (owners) or by the owner (staff)
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // where the API lives, changeable from a small link at the bottom
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  useEffect(() => {
    getApiBaseUrl().then(setServerUrl).catch(() => {});
  }, []);

  const cleanPhone = phone.replace(/\D/g, '').slice(-10);

  const handleLogin = async () => {
    setError('');
    if (cleanPhone.length !== 10) return setError('Enter your 10-digit mobile number');
    if (!password) return setError('Enter your password');
    setLoading(true);
    try {
      await login(cleanPhone, password);
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const saveServer = async () => {
    try {
      const updated = await setApiBaseUrl(serverUrl);
      setServerUrl(updated);
      setShowServerConfig(false);
      Alert.alert('Saved', `Server set to ${updated}`);
    } catch {
      Alert.alert('Error', 'That address does not look right');
    }
  };

  const eye = (
    <TouchableOpacity onPress={() => setShow(!show)} accessibilityLabel={show ? 'Hide password' : 'Show password'} hitSlop={8}>
      <Icon name={show ? 'eye-outline' : 'eye-off-outline'} size={20} color={theme.colors.textSecondary} />
    </TouchableOpacity>
  );
  const errorBox = error ? (
    <View style={[styles.errorBox, { backgroundColor: theme.colors.dangerSoft }]}>
      <Icon name="alert-circle-outline" size={16} color={theme.colors.danger} />
      <Text style={[styles.errorText, { color: theme.colors.danger }]}>{error}</Text>
    </View>
  ) : null;
  const primaryBtn = (title, onPress) => (
    <TouchableOpacity activeOpacity={0.85} disabled={loading} onPress={onPress}
      style={[styles.primaryBtn, { backgroundColor: theme.colors.primary, opacity: loading ? 0.6 : 1 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {loading && <Spinner size={20} color="#FFFFFF" track="rgba(255, 255, 255, 0.3)" />}
        <Text style={styles.primaryBtnText}>{loading ? 'Please wait…' : title}</Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.safe, { backgroundColor: isDark ? theme.colors.background : '#F6F4FF' }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <>
              <View style={styles.topRow}>
                <Logo size={34} />
                <TouchableOpacity onPress={toggleTheme} accessibilityLabel="Toggle theme"
                  style={[styles.themeBtn, { backgroundColor: theme.colors.card, borderColor: theme.colors.border }]}>
                  <Icon name={isDark ? 'sunny-outline' : 'moon-outline'} size={17} color={theme.colors.text} />
                </TouchableOpacity>
              </View>
              <Text style={[styles.h1, { color: theme.colors.text }]}>Welcome back</Text>
              <Text style={[styles.sub, { color: theme.colors.textSecondary }]}>Sign in to manage your business</Text>
              <Image source={BRAND_IMAGES.hero} style={styles.hero} resizeMode="contain" />

              {errorBox}
              <Field theme={theme} label="Mobile number" icon="person-outline" value={phone} onChangeText={setPhone}
                placeholder="Enter your mobile number" keyboardType="phone-pad" autoComplete="tel" />
              <Field theme={theme} label="Password" icon="lock-closed-outline" value={password} onChangeText={setPassword}
                placeholder="Enter your password" secureTextEntry={!show} autoComplete="password" right={eye} />
              {primaryBtn('Log in', handleLogin)}

              <View style={[styles.switchBox, { backgroundColor: isDark ? theme.colors.card : '#EEEAFE' }]}>
                <Text style={[styles.switchText, { color: theme.colors.textSecondary }]}>New to Quivom?</Text>
                <TouchableOpacity onPress={() => Alert.alert('Get an account', 'Accounts are set up by the Quivom team. Contact support with your name and business, and we will send your login on WhatsApp.\n\nStaff: ask your shop owner — they create your login from the Staff page.')}>
                  <Text style={[styles.switchLink, { color: theme.colors.primary }]}>Get an account</Text>
                </TouchableOpacity>
                <Text style={[styles.switchText, { color: theme.colors.textMuted, fontSize: 13, textAlign: 'center' }]}>Forgot your password? Ask support, or your owner if you are staff.</Text>
              </View>
          </>


          {/* where the app's server lives */}
          <TouchableOpacity onPress={() => setShowServerConfig(!showServerConfig)} style={styles.serverLink}>
            <Text style={[styles.serverLinkText, { color: theme.colors.textMuted }]}>
              {showServerConfig ? 'Hide server settings' : 'Server settings'}
            </Text>
          </TouchableOpacity>
          {showServerConfig && (
            <View style={[styles.serverBox, { backgroundColor: theme.colors.card, borderColor: theme.colors.border }]}>
              <Field theme={theme} label="Server API address" icon="server-outline" value={serverUrl} onChangeText={setServerUrl}
                placeholder="https://your-server/api" autoCapitalize="none" keyboardType="url" />
              <TouchableOpacity onPress={saveServer} style={[styles.outlineBtn, { borderColor: theme.colors.border }]}>
                <Text style={{ color: theme.colors.text, fontWeight: '600' }}>Save server address</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 40, maxWidth: 520, width: '100%', alignSelf: 'center' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, marginBottom: 22 },
  themeBtn: { width: 38, height: 38, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  h1: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6, lineHeight: 36 },
  sub: { fontSize: 16, marginTop: 6, marginBottom: 16, lineHeight: 22 },
  hero: { width: '100%', height: 240, marginBottom: 12, borderRadius: 16, backgroundColor: '#FFFFFF' },
  field: { marginBottom: 16 },
  label: { fontSize: 15, fontWeight: '500', marginBottom: 8 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, borderRadius: 14, borderWidth: 1, paddingHorizontal: 16 },
  prefix: { fontSize: 16, paddingRight: 12, borderRightWidth: 1 },
  // the field's purple border already shows focus; drop the browser's own focus box on web
  input: { flex: 1, fontSize: 16, paddingVertical: 12, ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : null) },
  primaryBtn: { height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 6, shadowColor: '#A8600A', shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  switchBox: { borderRadius: 14, paddingVertical: 16, alignItems: 'center', gap: 6, marginTop: 20 },
  switchText: { fontSize: 15 },
  switchLink: { fontSize: 17, fontWeight: '700' },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10, marginBottom: 14 },
  errorText: { flex: 1, fontSize: 13.5, fontWeight: '500' },
  serverLink: { alignSelf: 'center', marginTop: 26, padding: 6 },
  serverLinkText: { fontSize: 12.5, textDecorationLine: 'underline' },
  serverBox: { borderWidth: 1, borderRadius: 14, padding: 14, marginTop: 8 },
  outlineBtn: { height: 44, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
