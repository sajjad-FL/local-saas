import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../api/api';
import Icon from '../../components/Icon';
import Logo from '../../components/Logo';

// Accounts are made by the platform admin (or the owner, for staff) with a temporary password.
// Until the person picks their own, this is the only screen they see.
export default function FirstPasswordScreen() {
  const { theme } = useTheme();
  const c = theme.colors;
  const { me, refreshMe, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setError('');
    if (!current) return setError('Enter the temporary password you were sent');
    if (next.length < 6) return setError('Use at least 6 characters for the new password');
    if (next !== again) return setError("The two new passwords don't match");
    setBusy(true);
    try {
      await api('/me/password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
      await refreshMe();
    } catch (err) {
      setError(err.message || 'Could not save the password');
    } finally {
      setBusy(false);
    }
  };

  const input = (label, value, onChange, autoComplete) => (
    <View style={styles.field}>
      <Text style={[styles.label, { color: c.text }]}>{label}</Text>
      <View style={[styles.inputRow, { backgroundColor: c.card, borderColor: c.border }]}>
        <Icon name="lock-closed-outline" size={19} color={c.textSecondary} />
        <TextInput value={value} onChangeText={(v) => { onChange(v); setError(''); }} secureTextEntry autoComplete={autoComplete}
          placeholderTextColor={c.textMuted} style={[styles.input, { color: c.text }]} />
      </View>
    </View>
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.safe, { backgroundColor: c.background }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Logo size={34} />
          <Text style={[styles.h1, { color: c.text }]}>Set your own password</Text>
          <Text style={[styles.sub, { color: c.textSecondary }]}>
            Welcome{me?.name ? `, ${me.name.split(' ')[0]}` : ''}! You signed in with a temporary password. Choose one only you know before you continue.
          </Text>
          {error ? (
            <View style={[styles.errorBox, { backgroundColor: c.dangerSoft }]}>
              <Icon name="alert-circle-outline" size={16} color={c.danger} />
              <Text style={[styles.errorText, { color: c.danger }]}>{error}</Text>
            </View>
          ) : null}
          {input('Temporary password (the one you were sent)', current, setCurrent, 'password')}
          {input('New password', next, setNext, 'password-new')}
          {input('New password again', again, setAgain, 'password-new')}
          <TouchableOpacity activeOpacity={0.85} disabled={busy} onPress={save}
            style={[styles.btn, { backgroundColor: c.primary, opacity: busy ? 0.6 : 1 }]}>
            <Text style={styles.btnText}>{busy ? 'Saving…' : 'Save and continue'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={logout} style={styles.link}>
            <Text style={{ color: c.textMuted }}>Sign out</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 40, maxWidth: 520, width: '100%', alignSelf: 'center' },
  h1: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginTop: 22 },
  sub: { fontSize: 15, marginTop: 6, marginBottom: 18, lineHeight: 21 },
  field: { marginBottom: 14 },
  label: { fontSize: 15, fontWeight: '500', marginBottom: 8 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, borderRadius: 14, borderWidth: 1, paddingHorizontal: 16 },
  input: { flex: 1, fontSize: 16, paddingVertical: 12, ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : null) },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10, marginBottom: 14 },
  errorText: { flex: 1, fontSize: 13.5, fontWeight: '500' },
  btn: { height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  btnText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  link: { alignSelf: 'center', marginTop: 20, padding: 6 },
});
