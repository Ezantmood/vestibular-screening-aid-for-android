import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  ClipboardList,
  FileText,
  LogIn,
  LogOut,
  ShieldCheck,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react-native';
import { t } from '../../clinic/copy';
import { setRole } from '../../clinic/rules';
import { resultDate } from '../../clinic/reportValues';
import type { AuditEvent, ClinicProfile, Lang, Role, VaultData } from '../../clinic/types';
import { Reveal } from './motion';
import { RowGroup } from './Visual';
import { Action, Avatar, Choice, Mark, Note, s } from './SettingControls';
import { useBackGuard, useSettingsTask, type BackGuard, type Commit } from './settingsTask';

type TeamProps = { vault: VaultData; profile: ClinicProfile; lang: Lang };
export function Roles({
  vault,
  profile,
  lang,
  guard,
  commit,
}: TeamProps & { guard: BackGuard; commit: Commit }) {
  const vi = lang === 'vi';
  const task = useSettingsTask(lang);
  const [selected, setSelected] = useState<string | null>(null);
  const [updated, setUpdated] = useState<string | null>(null);
  useBackGuard(guard, () => {
    if (task.pending.current) return true;
    if (!selected) return false;
    setSelected(null);
    return true;
  });
  if (profile.role !== 'admin') return null;
  async function change(item: ClinicProfile, next: Role) {
    if (item.uid === profile.uid || selected !== item.uid || task.pending.current) return;
    const ok = await task.run('role', async () => {
      await commit((data) => {
        const actor = data.profiles.find((p) => p.uid === profile.uid);
        const target = data.profiles.find((p) => p.uid === item.uid);
        if (
          actor?.role !== 'admin' ||
          !target ||
          target.uid === actor.uid ||
          target.role !== item.role ||
          target.email !== item.email
        )
          throw Error('Account changed');
        const changed = setRole(data.profiles, target.uid, next);
        if (changed.find((entry) => entry.uid === target.uid)?.role !== next)
          throw Error('Role unavailable');
        data.profiles = changed;
      });
    });
    if (ok) {
      setSelected(null);
      setUpdated(item.uid);
    }
  }
  return (
    <View style={s.stack}>
      <Note icon={Users}>
        {vi
          ? 'Quyền chỉ áp dụng trên máy này. Quản trị có thể xem hồ sơ của các tài khoản khác.'
          : 'Roles apply to this device. Admins can see other accounts’ records.'}
      </Note>
      {vault.profiles.map((item) => {
        const own = profile.uid === item.uid;
        const admin = item.role === 'admin';
        const current = t(lang, admin ? 'admin' : 'clinician');
        const next = admin ? 'clinician' : 'admin';
        const editing = selected === item.uid;
        return (
          <View key={item.uid} style={s.sheet} testID="role-card">
            <View style={s.inline}>
              <Avatar name={item.name || item.email} />
              <View style={s.flex}>
                <Text style={s.label}>{item.name || item.email}</Text>
                {!!item.name && <Text style={s.detail}>{item.email}</Text>}
              </View>
            </View>
            <View style={s.inline}>
              {admin ? (
                <ShieldCheck size={18} color="#076960" />
              ) : (
                <UserRound size={18} color="#2B4289" />
              )}
              <Text style={[s.link, s.flex]}>
                {current}
                {own ? (vi ? ' (bạn)' : ' (you)') : ''}
              </Text>
            </View>
            {updated === item.uid && (
              <Note kind="success" testID="role-updated">
                {vi ? 'Đã cập nhật vai trò.' : 'Role updated.'}
              </Note>
            )}
            {!own &&
              (editing ? (
                <Reveal scrollIntoView>
                  <View style={s.section}>
                    <Text style={s.label}>
                      {vi
                        ? 'Đổi vai trò của ' + item.email + ' thành ' + t(lang, next) + '?'
                        : 'Change ' + item.email + ' to ' + t(lang, next) + '?'}
                    </Text>
                    {task.error && <Note kind="error">{task.error.message}</Note>}
                    <Action
                      testID="role-confirm"
                      busy={task.blocked}
                      label={vi ? 'Xác nhận đổi' : 'Confirm role change'}
                      onPress={() => void change(item, next)}
                    />
                    <Action
                      testID="role-cancel"
                      tone="plain"
                      disabled={task.blocked}
                      label={vi ? 'Hủy' : 'Cancel'}
                      onPress={() => setSelected(null)}
                    />
                  </View>
                </Reveal>
              ) : (
                <Action
                  testID="role-edit"
                  tone="plain"
                  disabled={task.blocked}
                  label={vi ? 'Đổi thành ' + t(lang, next) : 'Change to ' + t(lang, next)}
                  onPress={() => {
                    task.clear();
                    setUpdated(null);
                    setSelected(item.uid);
                  }}
                />
              ))}
          </View>
        );
      })}
    </View>
  );
}

const labels: Record<AuditEvent['action'], [string, string]> = {
  login: ['Đăng nhập', 'Signed in'],
  logout: ['Đăng xuất', 'Signed out'],
  'patient-create': ['Tạo hồ sơ', 'Created record'],
  'patient-edit': ['Sửa hồ sơ', 'Edited record'],
  'patient-delete': ['Xóa hồ sơ', 'Deleted record'],
  'patient-restore': ['Khôi phục hồ sơ', 'Restored record'],
  test: ['Thực hiện bài đo', 'Recorded test'],
  pdf: ['Xuất báo cáo', 'Exported report'],
  wipe: ['Xóa dữ liệu tài khoản trên máy', 'Erased account data on this device'],
};
export function ActivityLog({ profile, vault, lang }: TeamProps) {
  const vi = lang === 'vi';
  const admin = profile.role === 'admin';
  const [mine, setMine] = useState(false);
  const [limit, setLimit] = useState(12);
  const events = vault.audit
    .filter((event) => event.uid === profile.uid || (admin && !mine))
    .reverse();
  const people = new Map(vault.profiles.map((p) => [p.uid, p.name || p.email]));
  return (
    <View style={s.stack}>
      {admin && (
        <View style={s.choices}>
          {[false, true].map((onlyMe) => (
            <Choice
              key={String(onlyMe)}
              testID={onlyMe ? 'log-mine' : 'log-all'}
              label={onlyMe ? (vi ? 'Của tôi' : 'Mine') : vi ? 'Tất cả' : 'All'}
              selected={mine === onlyMe}
              onPress={() => {
                setLimit(12);
                setMine(onlyMe);
              }}
            />
          ))}
        </View>
      )}
      {!events.length ? (
        <Note icon={ClipboardList}>{t(lang, 'noAudit')}</Note>
      ) : (
        <RowGroup>
          {events.slice(0, limit).map((event, index) => {
            const { action, at, uid } = event;
            const icon =
              action === 'login'
                ? LogIn
                : action === 'logout'
                  ? LogOut
                  : action === 'patient-delete' || action === 'wipe'
                    ? Trash2
                    : FileText;
            const actor =
              uid === profile.uid
                ? vi
                  ? 'Bạn'
                  : 'You'
                : (people.get(uid) ?? t(lang, 'clinician'));
            const label = labels[action]?.[vi ? 0 : 1] ?? t(lang, 'audit');
            return (
              <View testID="log-event" key={index + '-' + at} style={[s.inline, style.entry]}>
                <Mark
                  icon={icon}
                  tint={icon === Trash2 ? 'red' : action === 'login' ? 'green' : 'blue'}
                />
                <View style={s.flex}>
                  <Text style={s.label}>{label}</Text>
                  {admin && !mine && <Text style={s.link}>{actor}</Text>}
                  <Text style={s.detail}>
                    {Number.isFinite(Date.parse(at)) ? resultDate(at, lang) : '—'}
                  </Text>
                </View>
              </View>
            );
          })}
        </RowGroup>
      )}
      {events.length > limit && (
        <Action
          testID="log-more"
          tone="plain"
          label={vi ? 'Xem thêm' : 'Show more'}
          onPress={() => setLimit(limit + 12)}
        />
      )}
    </View>
  );
}
const style = StyleSheet.create({ entry: { padding: 14, backgroundColor: 'white' } });
