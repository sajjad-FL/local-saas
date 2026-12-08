import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Switch,
  RefreshControl,
  Linking,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useBiz } from '../../context/BizContext';
import { api, rupees, waLink } from '../../api/api';
import { BIZ_CONFIG, tint } from '../../constants/theme';
import Card from '../../components/Card';
import Button from '../../components/Button';
import Icon from '../../components/Icon';
import Avatar from '../../components/Avatar';
import Modal from '../../components/Modal';
import { ScreenSkeleton } from '../../components/Loader';

const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtTime = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const typeLabel = (t) => BIZ_CONFIG[t]?.label || t;

const ACTIONS = {
  suspend_business: 'Paused business',
  resume_business: 'Resumed business',
  note_business: 'Updated note on',
  suspend_owner: 'Paused all businesses of',
  resume_owner: 'Resumed all businesses of',
  reset_password: 'Reset password for',
  disable_write: 'Disabled write access for',
  enable_write: 'Enabled write access for',
  disable_owner_write: 'Disabled write access for all businesses of',
  enable_owner_write: 'Enabled write access for all businesses of',
};

const REASONS = ['Platform fee not paid', 'Requested by the owner', 'Account under review'];

export default function AdminScreen({ navigation }) {
  const { me, logout } = useAuth();
  const { businesses: myBusinesses } = useBiz();
  const { theme, isDark, toggleTheme } = useTheme();
  const c = theme.colors;

  const [tab, setTab] = useState('overview');
  const [stats, setStats] = useState(null);
  const [businesses, setBusinesses] = useState([]);
  const [owners, setOwners] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [writeFilter, setWriteFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const [openBizId, setOpenBizId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [reasonModal, setReasonModal] = useState(null); // { mode: 'biz' | 'owner', id, name }
  const [reasonText, setReasonText] = useState('');
  const [busy, setBusy] = useState(false);

  const fetchAll = useCallback(async (forceFresh = false) => {
    const opts = forceFresh ? { fresh: true } : {};
    const [s, bList, oList, lList] = await Promise.all([
      api('/admin/stats', opts),
      api(`/admin/businesses?${new URLSearchParams({ q, status: statusFilter, write: writeFilter, type: typeFilter })}`, opts),
      api(`/admin/owners?q=${encodeURIComponent(q)}`, opts),
      api('/admin/log', opts),
    ]);
    return {
      s,
      bList: Array.isArray(bList) ? bList : [],
      oList: Array.isArray(oList) ? oList : [],
      lList: Array.isArray(lList) ? lList : [],
    };
  }, [q, statusFilter, writeFilter, typeFilter]);

  const loadAll = useCallback(async (forceFresh = false) => {
    try {
      const data = await fetchAll(forceFresh);
      setStats(data.s);
      setBusinesses(data.bList);
      setOwners(data.oList);
      setLogs(data.lList);
    } catch (err) {
      Alert.alert('Admin error', err.message || 'Failed to load admin data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [fetchAll]);

  useEffect(() => {
    let active = true;
    fetchAll(false)
      .then((data) => {
        if (!active) return;
        setStats(data.s);
        setBusinesses(data.bList);
        setOwners(data.oList);
        setLogs(data.lList);
      })
      .catch((err) => {
        if (active) Alert.alert('Admin error', err.message || 'Failed to load admin data');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => { active = false; };
  }, [fetchAll]);

  const openDetail = async (id, forceFresh = false) => {
    setOpenBizId(id);
    if (!forceFresh) setDetail(null);
    try {
      const d = await api(`/admin/businesses/${id}`, forceFresh ? { fresh: true } : {});
      setDetail(d);
      setNoteDraft(d.adminNote || '');
    } catch (err) {
      Alert.alert('Error', err.message);
      setOpenBizId(null);
    }
  };

  const toggleBizWrite = async (id, currentEnabled) => {
    try {
      await api(`/admin/businesses/${id}/write`, {
        method: 'POST',
        body: { enabled: !currentEnabled, reason: !currentEnabled ? '' : 'Platform fee pending' },
      });
      await loadAll();
      if (openBizId === id) openDetail(id);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  };

  const toggleOwnerWrite = async (id, enable) => {
    try {
      await api(`/admin/owners/${id}/write`, {
        method: 'POST',
        body: { enabled: enable, reason: enable ? '' : 'Platform fee pending' },
      });
      await loadAll();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  };

  const resumeBiz = async (id) => {
    try {
      await api(`/admin/businesses/${id}/resume`, { method: 'POST' });
      await loadAll();
      if (openBizId === id) openDetail(id);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  };

  const resumeOwner = async (id) => {
    try {
      await api(`/admin/owners/${id}/resume`, { method: 'POST' });
      await loadAll();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  };

  const submitPause = async () => {
    if (!reasonModal || reasonText.trim().length < 3) return;
    setBusy(true);
    try {
      const path = reasonModal.mode === 'biz'
        ? `/admin/businesses/${reasonModal.id}/suspend`
        : `/admin/owners/${reasonModal.id}/suspend`;
      await api(path, { method: 'POST', body: { reason: reasonText.trim() } });
      setReasonModal(null);
      setReasonText('');
      await loadAll();
      if (reasonModal.mode === 'biz' && openBizId === reasonModal.id) openDetail(reasonModal.id);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveNote = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      await api(`/admin/businesses/${detail._id}/note`, { method: 'PUT', body: { note: noteDraft } });
      await openDetail(detail._id);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = (owner) => {
    Alert.alert(
      `Reset password for ${owner.name || owner.phone}?`,
      'Their current password will stop working and a temporary password will be generated.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await api(`/admin/owners/${owner._id}/reset-password`, { method: 'POST' });
              Alert.alert(
                'Temporary Password',
                `Phone: ${owner.phone}\nPassword: ${res.tempPassword}`,
                [
                  { text: 'WhatsApp', onPress: () => Linking.openURL(waLink(owner.phone, `Hi ${owner.name || ''}, your LocalSaaS password was reset. Log in with ${owner.phone} and temporary password: ${res.tempPassword}`)) },
                  { text: 'Done' },
                ]
              );
              loadAll();
            } catch (err) {
              Alert.alert('Error', err.message);
            }
          },
        },
      ]
    );
  };

  if (loading && !stats) return <ScreenSkeleton navigation={navigation} />;

  const readOnlyList = businesses.filter((b) => b.writeEnabled === false && b.status !== 'suspended');
  const pausedList = businesses.filter((b) => b.status === 'suspended');

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.safe, { backgroundColor: c.background }]}>
      <View style={[styles.topbar, { backgroundColor: c.card, borderBottomColor: c.border }]}>
        <View style={styles.brandRow}>
          {navigation?.canGoBack?.() && myBusinesses?.length > 0 ? (
            <TouchableOpacity onPress={() => navigation.goBack()} style={[styles.iconBtn, { borderColor: c.border }]}>
              <Icon name="arrow-back" size={18} color={c.text} />
            </TouchableOpacity>
          ) : (
            <View style={[styles.brandMark, { backgroundColor: c.primarySoft }]}>
              <Icon name="shield-checkmark" size={18} color={c.primary} />
            </View>
          )}
          <View>
            <Text style={[styles.brandTitle, { color: c.text }]}>Platform Admin</Text>
            <Text style={[styles.brandSub, { color: c.textMuted }]}>{me?.name || me?.phone}</Text>
          </View>
        </View>
        <View style={styles.topActions}>
          <TouchableOpacity onPress={toggleTheme} style={[styles.iconBtn, { borderColor: c.border }]}>
            <Icon name={isDark ? 'sunny-outline' : 'moon-outline'} size={18} color={c.text} />
          </TouchableOpacity>
          {(!myBusinesses?.length || !navigation?.canGoBack?.()) && (
            <TouchableOpacity onPress={logout} style={[styles.iconBtn, { borderColor: c.border }]}>
              <Icon name="log-out-outline" size={18} color={c.danger} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} style={{ flexGrow: 0 }}>
        {[
          ['overview', 'Overview'],
          ['businesses', 'Businesses'],
          ['owners', 'Owners'],
          ['log', 'Activity'],
        ].map(([k, label]) => {
          const active = tab === k;
          return (
            <TouchableOpacity
              key={k}
              onPress={() => setTab(k)}
              style={[
                styles.tab,
                { backgroundColor: active ? c.primary : c.card, borderColor: active ? c.primary : c.border },
              ]}>
              <Text style={[styles.tabText, { color: active ? '#fff' : c.textMuted, fontWeight: active ? '700' : '500' }]}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(true); }} tintColor={c.primary} />}>

        {tab === 'overview' && stats && (
          <>
            <View style={styles.kpiGrid}>
              <Card style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: c.textMuted }]}>Businesses</Text>
                <Text style={[styles.kpiVal, { color: c.text }]}>{stats.businesses}</Text>
                <Text style={[styles.kpiSub, { color: c.textMuted }]}>{stats.active} running · {stats.readOnly || 0} view-only · {stats.suspended} paused</Text>
              </Card>
              <Card style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: c.textMuted }]}>Owners</Text>
                <Text style={[styles.kpiVal, { color: c.text }]}>{stats.owners}</Text>
                <Text style={[styles.kpiSub, { color: c.textMuted }]}>{stats.users} accounts total</Text>
              </Card>
              <Card style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: c.textMuted }]}>Active members</Text>
                <Text style={[styles.kpiVal, { color: c.text }]}>{stats.activeMembers}</Text>
                <Text style={[styles.kpiSub, { color: c.textMuted }]}>across all businesses</Text>
              </Card>
              <Card style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: c.textMuted }]}>This month</Text>
                <Text style={[styles.kpiVal, { color: c.success }]}>{rupees(stats.receivedThisMonth)}</Text>
                <Text style={[styles.kpiSub, { color: c.textMuted }]}>{stats.paymentsThisMonth} payments</Text>
              </Card>
            </View>

            <Card>
              <Text style={[styles.sectionTitle, { color: c.text }]}>By Business Type (Last 30d: +{stats.newBusinesses30d})</Text>
              <View style={styles.chipWrap}>
                {Object.entries(stats.byType || {}).map(([t, n]) => (
                  <View key={t} style={[styles.badge, { backgroundColor: c.surfaceMuted || c.background }]}>
                    <Text style={[styles.badgeText, { color: c.text }]}>{typeLabel(t)}: {n}</Text>
                  </View>
                ))}
              </View>
            </Card>

            <Card>
              <Text style={[styles.sectionTitle, { color: c.text }]}>View-only businesses ({readOnlyList.length})</Text>
              {readOnlyList.length === 0 ? (
                <Text style={[styles.muted, { color: c.textMuted }]}>None. All active businesses have write access.</Text>
              ) : (
                readOnlyList.map((b) => (
                  <BizRowItem key={b._id} b={b} c={c} isDark={isDark} onPress={() => openDetail(b._id)} onToggleWrite={() => toggleBizWrite(b._id, b.writeEnabled !== false)} />
                ))
              )}
            </Card>

            <Card>
              <Text style={[styles.sectionTitle, { color: c.text }]}>Paused businesses ({pausedList.length})</Text>
              {pausedList.length === 0 ? (
                <Text style={[styles.muted, { color: c.textMuted }]}>None. Every business is running.</Text>
              ) : (
                pausedList.map((b) => (
                  <BizRowItem key={b._id} b={b} c={c} isDark={isDark} onPress={() => openDetail(b._id)} onToggleWrite={() => toggleBizWrite(b._id, b.writeEnabled !== false)} />
                ))
              )}
            </Card>
          </>
        )}

        {tab === 'businesses' && (
          <>
            <View style={[styles.searchBox, { backgroundColor: c.card, borderColor: c.border }]}>
              <Icon name="search-outline" size={16} color={c.textMuted} />
              <TextInput
                style={[styles.searchInput, { color: c.text }]}
                placeholder="Search business, owner or phone"
                placeholderTextColor={c.textMuted}
                value={q}
                onChangeText={setQ}
              />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
              {[
                ['', 'All statuses'],
                ['active', 'Running'],
                ['suspended', 'Paused'],
              ].map(([val, label]) => (
                <TouchableOpacity
                  key={`s-${val}`}
                  onPress={() => setStatusFilter(val)}
                  style={[styles.chip, { backgroundColor: statusFilter === val ? c.primarySoft : c.card, borderColor: statusFilter === val ? c.primary : c.border }]}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: statusFilter === val ? c.primary : c.textMuted }}>{label}</Text>
                </TouchableOpacity>
              ))}
              {[
                ['', 'All access'],
                ['enabled', 'Write ON'],
                ['disabled', 'View-only'],
              ].map(([val, label]) => (
                <TouchableOpacity
                  key={val}
                  onPress={() => setWriteFilter(val)}
                  style={[styles.chip, { backgroundColor: writeFilter === val ? c.primarySoft : c.card, borderColor: writeFilter === val ? c.primary : c.border }]}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: writeFilter === val ? c.primary : c.textMuted }}>{label}</Text>
                </TouchableOpacity>
              ))}
              {[
                ['', 'All types'],
                ['gym', 'Gym'],
                ['tuition', 'Tuition'],
                ['mess', 'Mess'],
                ['hostel', 'Hostel'],
                ['shop', 'Shop'],
              ].map(([val, label]) => (
                <TouchableOpacity
                  key={`t-${val}`}
                  onPress={() => setTypeFilter(val)}
                  style={[styles.chip, { backgroundColor: typeFilter === val ? c.primarySoft : c.card, borderColor: typeFilter === val ? c.primary : c.border }]}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: typeFilter === val ? c.primary : c.textMuted }}>{label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Card>
              <Text style={[styles.muted, { color: c.textMuted, marginBottom: 8 }]}>
                {businesses.length} business{businesses.length === 1 ? '' : 'es'} (toggle switch to allow/block writes)
              </Text>
              {businesses.map((b) => (
                <BizRowItem
                  key={b._id}
                  b={b}
                  c={c}
                  isDark={isDark}
                  onPress={() => openDetail(b._id)}
                  onToggleWrite={() => toggleBizWrite(b._id, b.writeEnabled !== false)}
                />
              ))}
            </Card>
          </>
        )}

        {tab === 'owners' && (
          <>
            <View style={[styles.searchBox, { backgroundColor: c.card, borderColor: c.border }]}>
              <Icon name="search-outline" size={16} color={c.textMuted} />
              <TextInput
                style={[styles.searchInput, { color: c.text }]}
                placeholder="Search name, phone or business"
                placeholderTextColor={c.textMuted}
                value={q}
                onChangeText={setQ}
              />
            </View>
            {owners.map((o) => (
              <Card key={o._id}>
                <View style={styles.ownerHead}>
                  <Avatar name={o.name || o.phone} size={40} />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={[styles.rowTitle, { color: c.text }]}>
                      {o.name || 'No name'} {o.role === 'admin' ? '· Admin' : ''}
                    </Text>
                    <Text style={[styles.muted, { color: c.textMuted }]}>{o.phone} · joined {fmt(o.joinedAt)}</Text>
                    <Text style={[styles.muted, { color: c.text }]}>
                      {o.businesses ? `${o.businesses} business(es): ${o.businessNames.join(', ')}` : 'Staff / No business'}
                    </Text>
                    {o.readOnly > 0 && <Text style={{ fontSize: 12, color: '#D97706', fontWeight: '600' }}>{o.readOnly} view-only</Text>}
                    {o.suspended > 0 && <Text style={{ fontSize: 12, color: c.danger, fontWeight: '600' }}>{o.suspended} paused</Text>}
                  </View>
                </View>
                {o.role !== 'admin' && (
                  <View style={styles.ownerActions}>
                    {o.businesses > 0 && (
                      o.readOnly > 0 ? (
                        <Button title="Allow writes" size="sm" variant="secondary" onPress={() => toggleOwnerWrite(o._id, true)} />
                      ) : (
                        <Button title="View-only" size="sm" variant="secondary" onPress={() => toggleOwnerWrite(o._id, false)} />
                      )
                    )}
                    {o.suspended > 0 ? (
                      <Button title="Resume all" size="sm" variant="secondary" onPress={() => resumeOwner(o._id)} />
                    ) : (
                      o.businesses > 0 && (
                        <Button title="Pause all" size="sm" variant="secondary" onPress={() => { setReasonModal({ mode: 'owner', id: o._id, name: o.name || o.phone }); setReasonText(''); }} />
                      )
                    )}
                    <Button title="Reset pwd" size="sm" variant="secondary" onPress={() => resetPassword(o)} />
                  </View>
                )}
              </Card>
            ))}
          </>
        )}

        {tab === 'log' && (
          <Card>
            <Text style={[styles.sectionTitle, { color: c.text }]}>Admin activity</Text>
            {logs.length === 0 ? (
              <Text style={[styles.muted, { color: c.textMuted }]}>Nothing yet.</Text>
            ) : (
              logs.map((l) => (
                <View key={l._id} style={[styles.logRow, { borderTopColor: c.border }]}>
                  <Text style={[styles.logText, { color: c.text }]}>
                    <Text style={{ fontWeight: '700' }}>{ACTIONS[l.action] || l.action}</Text> {l.business || l.owner}
                    {l.detail ? ` · ${l.detail}` : ''}
                  </Text>
                  <Text style={[styles.muted, { color: c.textMuted }]}>by {l.admin} · {fmtTime(l.at)}</Text>
                </View>
              ))
            )}
          </Card>
        )}
      </ScrollView>

      {/* Business Detail Modal */}
      <Modal
        visible={!!openBizId}
        onClose={() => setOpenBizId(null)}
        title={detail?.name || 'Loading…'}
        subtitle={detail ? `${typeLabel(detail.type)} · since ${fmt(detail.createdAt)}` : ''}>
        {detail && (
          <>
            <View style={[styles.statusBox, { backgroundColor: detail.writeEnabled === false ? tint('#D97706', isDark ? 0.16 : 0.1, c.card) : c.background, borderColor: detail.writeEnabled === false ? '#D97706' : c.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: c.text }]}>
                  {detail.writeEnabled === false ? 'View-only mode (writes blocked)' : 'Write access allowed'}
                </Text>
                <Text style={[styles.muted, { color: c.textMuted }]}>
                  {detail.writeEnabled === false
                    ? 'Owner & staff can view data, but cannot add users, products, payments, or send notifications.'
                    : 'Turn off to restrict this business to view-only mode.'}
                </Text>
              </View>
              <Switch
                value={detail.writeEnabled !== false}
                onValueChange={() => toggleBizWrite(detail._id, detail.writeEnabled !== false)}
                trackColor={{ false: '#EF4444', true: '#16A34A' }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={[styles.statusBox, { backgroundColor: detail.status === 'suspended' ? tint(c.danger, 0.12, c.card) : c.background, borderColor: detail.status === 'suspended' ? c.danger : c.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: c.text }]}>{detail.status === 'suspended' ? 'Service Paused' : 'Service Running'}</Text>
                <Text style={[styles.muted, { color: c.textMuted }]}>
                  {detail.status === 'suspended' ? `Reason: ${detail.suspendedReason}` : 'Pausing blocks login access completely.'}
                </Text>
              </View>
              {detail.status === 'suspended' ? (
                <Button title="Resume" size="sm" onPress={() => resumeBiz(detail._id)} />
              ) : (
                <Button title="Pause" size="sm" variant="secondary" onPress={() => { setReasonModal({ mode: 'biz', id: detail._id, name: detail.name }); setReasonText(''); }} />
              )}
            </View>

            <View style={styles.factsRow}>
              <View style={[styles.factBox, { backgroundColor: c.background }]}>
                <Text style={[styles.muted, { color: c.textMuted }]}>Members</Text>
                <Text style={[styles.kpiVal, { color: c.text, fontSize: 18 }]}>{detail.activeMembers}</Text>
              </View>
              <View style={[styles.factBox, { backgroundColor: c.background }]}>
                <Text style={[styles.muted, { color: c.textMuted }]}>This month</Text>
                <Text style={[styles.kpiVal, { color: c.success, fontSize: 18 }]}>{rupees(detail.receivedThisMonth)}</Text>
              </View>
            </View>

            {detail.owner && (
              <View style={[styles.ownerContact, { borderColor: c.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, { color: c.text }]}>{detail.owner.name || 'Owner'}</Text>
                  <Text style={[styles.muted, { color: c.textMuted }]}>{detail.owner.phone}</Text>
                </View>
                <TouchableOpacity onPress={() => Linking.openURL(`tel:${detail.owner.phone}`)} style={[styles.iconBtn, { borderColor: c.border }]}>
                  <Icon name="call-outline" size={17} color={c.primary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => Linking.openURL(waLink(detail.owner.phone, `Hi ${detail.owner.name || ''}, this is support regarding ${detail.name}.`))} style={[styles.iconBtn, { borderColor: c.border }]}>
                  <Icon name="logo-whatsapp" size={17} color="#16A34A" />
                </TouchableOpacity>
              </View>
            )}

            <Text style={[styles.muted, { color: c.textMuted, marginTop: 10, marginBottom: 4 }]}>Private admin note</Text>
            <TextInput
              style={[styles.noteInput, { color: c.text, borderColor: c.border, backgroundColor: c.background }]}
              value={noteDraft}
              onChangeText={setNoteDraft}
              placeholder="e.g. Pays monthly via UPI"
              placeholderTextColor={c.textMuted}
              multiline
            />
            {noteDraft !== (detail.adminNote || '') && (
              <Button title="Save note" size="sm" loading={busy} onPress={saveNote} style={{ marginTop: 8 }} />
            )}
          </>
        )}
      </Modal>

      {/* Pause Reason Modal */}
      <Modal
        visible={!!reasonModal}
        onClose={() => setReasonModal(null)}
        title={`Pause ${reasonModal?.name || ''}?`}>
        <View style={styles.chipWrap}>
          {REASONS.map((r) => (
            <TouchableOpacity key={r} onPress={() => setReasonText(r)} style={[styles.chip, { borderColor: c.border }]}>
              <Text style={{ fontSize: 12, color: c.text }}>{r}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <TextInput
          style={[styles.noteInput, { color: c.text, borderColor: c.border, backgroundColor: c.background, marginTop: 8 }]}
          value={reasonText}
          onChangeText={setReasonText}
          placeholder="Reason shown to owner (min 3 chars)"
          placeholderTextColor={c.textMuted}
          multiline
        />
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <Button title="Cancel" variant="secondary" size="sm" onPress={() => setReasonModal(null)} />
          <Button title="Pause service" size="sm" loading={busy} disabled={reasonText.trim().length < 3} onPress={submitPause} />
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function BizRowItem({ b, c, isDark, onPress, onToggleWrite }) {
  const writeOn = b.writeEnabled !== false;
  return (
    <View style={[styles.bizRow, { borderTopColor: c.border }]}>
      <TouchableOpacity style={styles.bizRowMain} onPress={onPress} activeOpacity={0.7}>
        <Avatar name={b.name} size={36} />
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={[styles.rowTitle, { color: c.text }]} numberOfLines={1}>{b.name}</Text>
          <Text style={[styles.muted, { color: c.textMuted }]} numberOfLines={1}>
            {typeLabel(b.type)} · {b.owner?.name || b.owner?.phone || 'No owner'}
          </Text>
          <Text style={[styles.muted, { color: b.status === 'suspended' ? c.danger : !writeOn ? '#D97706' : c.success, fontWeight: '600' }]}>
            {b.status === 'suspended' ? 'Paused' : !writeOn ? 'View-only (writes off)' : 'Running · Write ON'} · {b.activeMembers} members
          </Text>
        </View>
      </TouchableOpacity>
      <View style={styles.switchCol}>
        <Switch
          value={writeOn}
          onValueChange={onToggleWrite}
          trackColor={{ false: '#EF4444', true: '#16A34A' }}
          thumbColor="#FFFFFF"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  brandTitle: { fontSize: 16, fontWeight: '700' },
  brandSub: { fontSize: 12 },
  topActions: { flexDirection: 'row', gap: 8 },
  iconBtn: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tabs: { paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  tab: { paddingHorizontal: 14, height: 34, borderRadius: 99, borderWidth: 1, justifyContent: 'center' },
  tabText: { fontSize: 13 },
  scroll: { padding: 16, paddingBottom: 40 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 4 },
  kpiCard: { width: '48.5%', marginBottom: 8 },
  kpiLabel: { fontSize: 12, fontWeight: '500' },
  kpiVal: { fontSize: 22, fontWeight: '700', marginTop: 2 },
  kpiSub: { fontSize: 11.5, marginTop: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginBottom: 10 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, height: 42, marginBottom: 10 },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  filterRow: { gap: 6, paddingBottom: 10 },
  chip: { paddingHorizontal: 12, height: 32, borderRadius: 99, borderWidth: 1, justifyContent: 'center' },
  bizRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: 1 },
  bizRowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  switchCol: { justifyContent: 'center', alignItems: 'center' },
  rowTitle: { fontSize: 14.5, fontWeight: '600' },
  muted: { fontSize: 12 },
  ownerHead: { flexDirection: 'row', alignItems: 'center' },
  ownerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  logRow: { paddingVertical: 8, borderTopWidth: 1 },
  logText: { fontSize: 13 },
  statusBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, marginBottom: 10 },
  factsRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  factBox: { flex: 1, padding: 10, borderRadius: 10 },
  ownerContact: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderTopWidth: 1, borderBottomWidth: 1 },
  noteInput: { borderWidth: 1, borderRadius: 10, padding: 10, minHeight: 64, textAlignVertical: 'top', fontSize: 13.5 },
});
