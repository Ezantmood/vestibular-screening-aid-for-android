import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import {
  ArchiveRestore,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  NotebookPen,
  PencilLine,
  Trash2,
  Undo2,
} from 'lucide-react-native';
import { displayBirthDate } from '../../clinic/androidRecords';
import { t, fill } from '../../clinic/copy';
import { daysLeft } from '../../clinic/rules';
import type { Lang, Patient } from '../../clinic/types';
import { patientDescription } from './Records';
import { Action, Note, s } from './SettingControls';
import { useBackGuard, type BackGuard } from './settingsTask';
import { Reveal } from './motion';
import { LockedNotice, faces } from './Visual';
import { clinicColors as c } from './clinicTheme';

type Identity = { patient: Patient; owner?: string; lang: Lang };
type ChangeProps = { busy: boolean; onChange: (patient: Patient, restore: boolean) => void };

export function RecordDetails({
  patient,
  owner,
  lang,
  busy,
  edit,
  guard,
  onChange,
  lock,
  children,
}: Identity &
  ChangeProps & {
    edit: () => void;
    guard: BackGuard;
    lock: string | null;
    children: ReactNode;
  }) {
  const vi = lang === 'vi';
  const [confirm, setConfirm] = useState(false);
  const [reading, setReading] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / fontScale < 320;
  const longNote = patient.notes.length > 135 || patient.notes.split('\n').length > 3;
  useBackGuard(guard, () => {
    if (!confirm) return false;
    setConfirm(false);
    return true;
  });
  return (
    <View style={s.stack} testID="record-detail">
      <View style={s.sheet}>
        {(narrow || patient.name.length > 19 || patient.externalId.length > 20) && (
          <Text style={s.heading}>
            {[patient.name, patient.externalId].filter(Boolean).join('  |  ')}
          </Text>
        )}
        <View style={[styles.values, narrow && styles.stack]}>
          <View style={styles.value}>
            <Text style={s.detail}>{vi ? 'Ngày sinh' : 'Date of birth'}</Text>
            <Text style={s.label}>{displayBirthDate(patient.birthDate, lang)}</Text>
          </View>
          <View style={styles.value}>
            <Text style={s.detail}>{vi ? 'Giới tính' : 'Sex'}</Text>
            <Text style={s.label}>{t(lang, patient.sex)}</Text>
          </View>
        </View>
        {!!owner && <Text style={s.detail}>{(vi ? 'Phụ trách  ' : 'Clinician  ') + owner}</Text>}
        {!!patient.notes.trim() && (
          <View style={styles.notes}>
            <View style={s.inline}>
              <NotebookPen color="#076960" size={18} />
              <Text style={[s.label, s.flex]}>{vi ? 'Ghi chú hồ sơ' : 'Record notes'}</Text>
            </View>
            <Text
              style={styles.noteText}
              selectable
              numberOfLines={longNote && !reading ? 3 : undefined}
              testID="record-notes"
            >
              {patient.notes}
            </Text>
            {longNote && (
              <Action
                testID="record-notes-toggle"
                tone="plain"
                icon={reading ? ChevronUp : ChevronDown}
                label={
                  reading ? (vi ? 'Thu gọn' : 'Show less') : vi ? 'Đọc toàn bộ' : 'Read full note'
                }
                onPress={() => setReading(!reading)}
              />
            )}
          </View>
        )}
        <Action
          testID="patient-edit"
          icon={PencilLine}
          label={vi ? 'Sửa hồ sơ' : 'Edit record'}
          onPress={edit}
          disabled={busy}
        />
      </View>
      {lock && <LockedNotice>{lock}</LockedNotice>}
      {children}
      {confirm ? (
        <Reveal scrollIntoView>
          <View style={s.sheet} testID="record-delete-confirmation">
            <View style={s.inline}>
              <Trash2 color="#A52A39" size={21} />
              <Text style={[s.heading, s.flex]} accessibilityRole="header">
                {vi ? 'Xóa hồ sơ này?' : 'Delete this record?'}
              </Text>
            </View>
            <View style={styles.value}>
              <Text style={s.label}>{patient.name}</Text>
              <Text style={s.detail}>{patientDescription(patient, lang, owner)}</Text>
            </View>
            <Note kind="warning">
              {vi
                ? 'Có thể khôi phục hồ sơ cùng lịch sử trong 30 ngày. Sau đó dữ liệu sẽ bị xóa hẳn.'
                : 'You can restore the record and its history for 30 days. After that they are permanently deleted.'}
            </Note>
            <Action
              testID="patient-cancel"
              label={vi ? 'Giữ hồ sơ' : 'Keep record'}
              tone="plain"
              disabled={busy}
              onPress={() => setConfirm(false)}
            />
            <Action
              testID="patient-confirm"
              label={vi ? 'Xóa hồ sơ' : 'Delete record'}
              tone="danger"
              busy={busy}
              onPress={() => onChange(patient, false)}
            />
          </View>
        </Reveal>
      ) : (
        <Action
          testID="patient-remove"
          icon={Trash2}
          label={vi ? 'Xóa hồ sơ' : 'Delete record'}
          tone="remove"
          disabled={busy}
          onPress={() => setConfirm(true)}
        />
      )}
    </View>
  );
}

export function DeletedRecords({
  removed,
  owner,
  lang,
  now,
  busy,
  onChange,
}: ChangeProps & {
  removed: readonly Patient[];
  owner: (patient: Patient) => string | undefined;
  lang: Lang;
  now: number;
}) {
  const vi = lang === 'vi';
  if (!removed.length)
    return (
      <View style={s.sheet} testID="deleted-empty">
        <View style={s.inline}>
          <View style={[s.mark, { backgroundColor: c.soft }]}>
            <ArchiveRestore size={21} color={c.primary} />
          </View>
          <Text style={[s.flex, s.label]}>
            {vi ? 'Không có hồ sơ đã xóa.' : 'No deleted records.'}
          </Text>
        </View>
      </View>
    );
  return (
    <View style={s.stack}>
      <Text style={s.detail}>
        {vi
          ? 'Khôi phục sẽ đưa cả hồ sơ và lịch sử về danh sách.'
          : 'Restoring brings the record and its history back to the list.'}
      </Text>
      {removed.map((patient) => {
        const left = daysLeft(patient, now);
        const detail = patientDescription(patient, lang, owner(patient));
        const label =
          Number.isFinite(left) && left > 0 && left <= 30
            ? fill(t(lang, 'daysLeft'), String(left))
            : vi
              ? 'Chưa rõ thời hạn khôi phục.'
              : 'Restore deadline unavailable.';
        return (
          <View key={patient.id} style={s.sheet} testID="deleted-row">
            <View style={styles.value}>
              <Text style={s.heading}>{patient.name}</Text>
              <Text style={s.detail}>{detail}</Text>
            </View>
            <Note kind={left > 3 && left <= 30 ? 'info' : 'warning'} icon={CalendarDays}>
              {label}
            </Note>
            <Action
              icon={ArchiveRestore}
              tone="plain"
              testID="patient-restore"
              disabled={busy}
              label={t(lang, 'restore')}
              accessibleLabel={[t(lang, 'restore'), patient.name, detail].join(', ')}
              onPress={() => onChange(patient, true)}
            />
          </View>
        );
      })}
    </View>
  );
}

export function RecordNotice({
  lang,
  patient,
  owner,
  busy,
  onChange,
  open,
}: Identity & ChangeProps & { open: () => void }) {
  const vi = lang === 'vi';
  const deleted = patient.deletedAt !== null;
  return (
    <Reveal>
      <View style={styles.notice} testID="record-notice">
        <View style={s.inline}>
          <Check size={20} color="#076960" />
          <Text style={[s.label, s.flex, styles.success]} accessibilityLiveRegion="polite">
            {deleted
              ? vi
                ? 'Đã chuyển vào hồ sơ đã xóa.'
                : 'Moved to deleted records.'
              : vi
                ? 'Đã khôi phục hồ sơ.'
                : 'Record restored.'}
          </Text>
        </View>
        <View style={styles.value}>
          <Text style={s.label}>{patient.name}</Text>
          <Text style={s.detail}>{patientDescription(patient, lang, owner)}</Text>
        </View>
        {deleted ? (
          <Action
            testID="patient-undo"
            label={vi ? 'Hoàn tác' : 'Undo'}
            icon={Undo2}
            tone="plain"
            busy={busy}
            onPress={() => onChange(patient, true)}
          />
        ) : (
          <Action
            testID="patient-restored-open"
            label={vi ? 'Mở hồ sơ' : 'Open record'}
            tone="plain"
            onPress={open}
          />
        )}
      </View>
    </Reveal>
  );
}

const styles = StyleSheet.create({
  values: { flexDirection: 'row', gap: 14, justifyContent: 'space-between' },
  value: { gap: 3, flexShrink: 1 },
  stack: { flexDirection: 'column', gap: 8 },
  notes: { borderTopWidth: 1, borderColor: c.border, paddingTop: 13, gap: 7 },
  noteText: { fontFamily: faces.regular, lineHeight: 23, fontSize: 15, color: c.ink },
  success: { color: '#076960' },
  notice: {
    padding: 14,
    backgroundColor: '#E6F7F2',
    borderRadius: 16,
    borderColor: '#B9DFD5',
    borderWidth: 1,
    gap: 10,
  },
});
