import { useMemo, useRef, type ReactNode, type RefObject } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { ChevronDown, ChevronRight, ChevronUp, Plus, Search, Trash2, X } from 'lucide-react-native';
import { t } from '../../clinic/copy';
import type { Lang, Patient } from '../../clinic/types';
import { clinicColors as c } from './clinicTheme';
import { faces } from './Visual';
import { useReturnRow } from './navigation';

type RevealRow = (target: RefObject<View | null>) => void;

// Retain the exact calendar day without a Date/time-zone conversion.
export function displayBirthDate(value: string, lang: Lang) {
  return lang === 'vi' ? value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1') : value;
}

export function patientDescription(patient: Patient, lang: Lang, owner?: string, hideId = false) {
  const vi = lang === 'vi';
  return [
    !hideId && patient.externalId && (vi ? 'Mã ' : 'ID ') + patient.externalId,
    (vi ? 'Sinh ' : 'Born ') + displayBirthDate(patient.birthDate, lang),
    t(lang, patient.sex),
    owner && (vi ? 'Phụ trách ' : 'Clinician ') + owner,
  ]
    .filter(Boolean)
    .join('  |  ');
}

// Compare only. Keep the original spelling and codes for display and use the internal ID for selection.
function searchKey(text: string) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/[\s-]/g, '');
}

function RecordRow({
  patient,
  lang,
  owner,
  expanded,
  toggle,
  reveal,
  details,
  children,
}: {
  patient: Patient;
  lang: Lang;
  owner?: string;
  expanded: boolean;
  toggle: () => void;
  reveal: RevealRow;
  details: () => void;
  children: ReactNode;
}) {
  const row = useReturnRow(patient.id);
  const contents = useRef<View>(null);
  const opening = useRef(false);
  const { width, fontScale } = useWindowDimensions();
  const vi = lang === 'vi';
  const action = expanded ? (vi ? 'Thu gọn' : 'Collapse') : t(lang, 'history');
  const description = patientDescription(patient, lang, owner);
  const Arrow = expanded ? ChevronUp : ChevronDown;
  return (
    <View style={s.row} ref={expanded ? contents : undefined}>
      <Pressable
        android_disableSound
        ref={row}
        accessibilityRole="button"
        testID="patient-row"
        accessibilityLabel={[patient.name, description, action].join(', ')}
        accessibilityState={{ expanded }}
        aria-expanded={expanded}
        onPress={() => {
          opening.current = !expanded;
          toggle();
        }}
        style={({ pressed }) => [s.item, expanded && s.selected, pressed && s.pressed]}
      >
        <View style={s.copy}>
          <View style={s.nameLine}>
            <Text style={s.name}>{patient.name}</Text>
            {!!patient.externalId && (
              <Text style={[s.tag, expanded && s.activeTag]}>{patient.externalId}</Text>
            )}
          </View>
          <Text style={s.detail}>
            {vi ? 'Sinh ngày ' : 'Born '}
            {displayBirthDate(patient.birthDate, lang)}
          </Text>
          {owner && (
            <Text style={s.detail}>
              {vi ? 'Phụ trách ' : 'Clinician '}
              {owner}
            </Text>
          )}
        </View>
        <View style={s.action}>
          {width / fontScale >= 300 && <Text style={s.small}>{action}</Text>}
          <Arrow size={18} color={c.primary} />
        </View>
      </Pressable>
      {expanded && (
        <View
          testID="patient-inline"
          style={s.inline}
          onLayout={() => {
            if (!opening.current) return;
            opening.current = false;
            reveal(contents);
          }}
        >
          {children}
          <Pressable
            android_disableSound
            accessibilityRole="button"
            accessibilityLabel={[
              vi ? 'Chi tiết hồ sơ' : 'Record details',
              patient.name,
              description,
            ].join(', ')}
            testID="patient-details"
            onPress={details}
            style={({ pressed }) => [s.details, pressed && s.pressed]}
          >
            <Text style={s.link}>{vi ? 'Chi tiết hồ sơ' : 'Record details'}</Text>
            <ChevronRight size={18} color={c.primary} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

export function Records({
  patients,
  lang,
  query,
  search,
  owner,
  expandedId,
  expand,
  reveal,
  renderHistory,
  select,
  create,
  showDeleted,
}: {
  patients: readonly Patient[];
  lang: Lang;
  query: string;
  search: (value: string) => void;
  owner: (patient: Patient) => string | undefined;
  expandedId: string | null;
  expand: (id: string | null) => void;
  reveal: RevealRow;
  renderHistory: (patient: Patient) => ReactNode;
  select: (patient: Patient) => void;
  create: () => void;
  showDeleted: () => void;
}) {
  const vi = lang === 'vi';
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 275;
  const addFocus = useReturnRow('patient-new');
  const deletedFocus = useReturnRow('patient-deleted');
  const index = useMemo(
    () =>
      patients.map((patient) => ({
        patient,
        name: searchKey(patient.name),
        code: searchKey(patient.externalId),
      })),
    [patients],
  );
  const term = searchKey(query);
  const filtering = !!query.trim();
  const matches = filtering
    ? index.filter(({ name, code }) => term && (name.includes(term) || code.includes(term)))
    : index;
  const count = filtering
    ? vi
      ? matches.length + ' trong ' + patients.length + ' hồ sơ'
      : matches.length + ' of ' + patients.length + ' records'
    : (vi ? 'Tất cả hồ sơ' : 'All records') + ' (' + patients.length + ')';
  const clear = () => {
    Keyboard.dismiss();
    search('');
  };
  return (
    <View style={s.stack}>
      <View style={s.search}>
        <Search size={20} color={c.muted} />
        <TextInput
          value={query}
          onChangeText={search}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          placeholder={
            compact ? (vi ? 'Tên, mã' : 'Name, ID') : vi ? 'Tên hoặc mã hồ sơ' : 'Name or record ID'
          }
          placeholderTextColor={c.muted}
          accessibilityLabel={t(lang, 'search')}
          testID="patient-search"
          style={s.input}
        />
        {!!query && (
          <Pressable
            android_disableSound
            testID="patient-clear"
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Xóa tìm kiếm' : 'Clear search'}
            onPress={clear}
            style={s.clear}
          >
            <X size={20} color={c.muted} />
          </Pressable>
        )}
      </View>
      <View style={[s.tools, compact && s.vertical]}>
        <Text accessibilityLiveRegion="polite" style={[s.count, !compact && s.copy]}>
          {count}
        </Text>
        <Pressable
          android_disableSound
          ref={addFocus}
          accessibilityRole="button"
          testID="patient-new"
          style={({ pressed }) => [s.action, pressed && s.pressed]}
          onPress={create}
        >
          <Plus size={19} color={c.primary} />
          <Text style={s.link}>{vi ? 'Thêm hồ sơ' : 'Add record'}</Text>
        </Pressable>
      </View>
      {matches.length === 0 ? (
        <View style={s.empty}>
          <Text style={s.name}>
            {filtering
              ? vi
                ? 'Không tìm thấy hồ sơ'
                : 'No matching records'
              : vi
                ? 'Chưa có hồ sơ trên máy'
                : 'No records on this device'}
          </Text>
          {filtering && (
            <Pressable
              android_disableSound
              accessibilityRole="button"
              testID="patient-all"
              style={s.action}
              onPress={clear}
            >
              <Text style={s.link}>{vi ? 'Xem tất cả hồ sơ' : 'Show all records'}</Text>
            </Pressable>
          )}
        </View>
      ) : (
        <View style={s.group}>
          {matches.map(({ patient }) => {
            const expanded = patient.id === expandedId;
            return (
              <RecordRow
                key={patient.id}
                patient={patient}
                lang={lang}
                owner={owner(patient)}
                expanded={expanded}
                reveal={reveal}
                toggle={() => {
                  Keyboard.dismiss();
                  expand(expanded ? null : patient.id);
                }}
                details={() => select(patient)}
              >
                {expanded && renderHistory(patient)}
              </RecordRow>
            );
          })}
        </View>
      )}
      <Pressable
        android_disableSound
        ref={deletedFocus}
        accessibilityRole="button"
        testID="patient-deleted"
        style={({ pressed }) => [s.action, s.deleted, pressed && s.pressed]}
        onPress={showDeleted}
      >
        <Trash2 size={18} color={c.muted} />
        <Text style={s.detail}>{vi ? 'Hồ sơ đã xóa' : 'Deleted records'}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: 4 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 15,
    paddingRight: 5,
    borderRadius: 28,
    backgroundColor: c.background,
    borderColor: c.border,
    borderWidth: 1,
    gap: 8,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    fontFamily: faces.regular,
    fontSize: 16,
    color: c.ink,
    paddingVertical: 8,
  },
  clear: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  tools: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 6,
  },
  vertical: { flexDirection: 'column', alignItems: 'flex-start', paddingTop: 8 },
  count: { fontFamily: faces.semi, fontSize: 13, color: c.muted, lineHeight: 19 },
  link: { fontFamily: faces.semi, color: c.primary, fontSize: 14, flexShrink: 1 },
  action: {
    minHeight: 48,
    minWidth: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  nameLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  name: { fontFamily: faces.semi, color: c.ink, fontSize: 16, lineHeight: 23, flexShrink: 1 },
  tag: {
    fontFamily: faces.semi,
    color: c.primary,
    fontSize: 13,
    lineHeight: 19,
    backgroundColor: c.soft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
    maxWidth: '100%',
  },
  activeTag: { color: 'white', backgroundColor: c.primary },
  small: { fontFamily: faces.semi, color: c.primary, fontSize: 13 },
  detail: {
    fontFamily: faces.regular,
    color: c.muted,
    fontSize: 13,
    lineHeight: 20,
    flexShrink: 1,
  },
  group: {
    borderWidth: 1,
    borderRadius: 16,
    borderColor: c.border,
    overflow: 'hidden',
    gap: 1,
    backgroundColor: c.border,
  },
  row: { backgroundColor: 'white' },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 12,
    minHeight: 66,
    gap: 6,
  },
  selected: { backgroundColor: c.soft },
  inline: {
    paddingHorizontal: 12,
    paddingTop: 10,
    borderLeftWidth: 3,
    borderLeftColor: c.primary,
    gap: 6,
  },
  details: {
    minHeight: 48,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  deleted: { alignSelf: 'flex-start', marginTop: 4, gap: 9 },
  pressed: { opacity: 0.72, backgroundColor: c.background },
  empty: { paddingVertical: 22, alignItems: 'center', gap: 8 },
});
