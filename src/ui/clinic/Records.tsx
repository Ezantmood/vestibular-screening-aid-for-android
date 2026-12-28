import { Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { ChevronRight, Search, X } from 'lucide-react-native';
import { t } from '../../clinic/copy';
import type { Lang, Patient } from '../../clinic/types';
import { CameraButton, cameraColors as c } from '../components/CameraUI';
import { faces, HomeAction, RowGroup } from './Visual';
import { useReturnRow } from './navigation';

export function patientDescription(patient: Patient, lang: Lang, owner?: string, hideId = false) {
  const vi = lang === 'vi';
  return [
    !hideId && patient.externalId && (vi ? 'Mã ' : 'ID ') + patient.externalId,
    (vi ? 'Sinh ' : 'Born ') + patient.birthDate,
    t(lang, patient.sex),
    owner && (vi ? 'Phụ trách ' : 'Clinician ') + owner,
  ]
    .filter(Boolean)
    .join('  |  ');
}

function RecordRow({
  patient,
  description,
  select,
}: {
  patient: Patient;
  description: string;
  select: () => void;
}) {
  const row = useReturnRow(patient.id);
  return (
    <Pressable
      ref={row}
      accessibilityRole="button"
      testID="patient-row"
      accessibilityLabel={patient.name + ', ' + description}
      onPress={select}
      style={({ pressed }) => [s.item, pressed && s.pressed]}
    >
      <View style={s.copy}>
        <Text style={s.name}>{patient.name}</Text>
        <Text style={s.detail}>{description}</Text>
      </View>
      <ChevronRight size={20} color={c.muted} />
    </Pressable>
  );
}

export function Records({
  patients,
  lang,
  query,
  search,
  describe,
  select,
  create,
  showDeleted,
}: {
  patients: readonly Patient[];
  lang: Lang;
  query: string;
  search: (value: string) => void;
  describe: (patient: Patient) => string;
  select: (patient: Patient) => void;
  create: () => void;
  showDeleted: () => void;
}) {
  const vi = lang === 'vi';
  const { width, fontScale } = useWindowDimensions();
  const placeholder =
    width / fontScale < 270 ? (vi ? 'Tên hoặc mã' : 'Name or ID') : t(lang, 'search');
  return (
    <View style={s.stack}>
      <View style={s.search}>
        <Search size={19} color={c.muted} />
        <TextInput
          value={query}
          onChangeText={search}
          autoCorrect={false}
          returnKeyType="search"
          placeholder={placeholder}
          placeholderTextColor={c.muted}
          accessibilityLabel={t(lang, 'search')}
          testID="patient-search"
          style={s.input}
        />
        {!!query && (
          <Pressable
            testID="patient-clear"
            accessibilityRole="button"
            style={s.clear}
            accessibilityLabel={vi ? 'Xóa tìm kiếm' : 'Clear search'}
            onPress={() => search('')}
          >
            <X size={20} color={c.ink} />
          </Pressable>
        )}
      </View>
      <CameraButton
        title={vi ? 'Thêm hồ sơ' : 'Add record'}
        testID="patient-new"
        onPress={create}
      />
      {patients.length === 0 ? (
        <Text style={s.message} accessibilityLiveRegion="polite">
          {query.trim()
            ? vi
              ? 'Không tìm thấy hồ sơ. Thử tên hoặc mã khác.'
              : 'No matching records. Try a different name or ID.'
            : vi
              ? 'Chưa có hồ sơ trên máy.'
              : 'No records on this device yet.'}
        </Text>
      ) : (
        <RowGroup>
          {patients.map((patient) => (
            <RecordRow
              key={patient.id}
              patient={patient}
              description={describe(patient)}
              select={() => select(patient)}
            />
          ))}
        </RowGroup>
      )}
      <RowGroup>
        <HomeAction
          testID="patient-deleted"
          type="deleted"
          grouped
          title={vi ? 'Hồ sơ đã xóa' : 'Deleted records'}
          onPress={showDeleted}
        />
      </RowGroup>
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: 12 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    paddingLeft: 14,
    paddingRight: 5,
    gap: 9,
    borderRadius: 14,
    borderColor: c.border,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 50,
    color: c.ink,
    fontFamily: faces.regular,
    fontSize: 16,
    paddingVertical: 11,
  },
  clear: { alignItems: 'center', justifyContent: 'center', minWidth: 48, minHeight: 48 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    gap: 12,
    padding: 15,
    minHeight: 64,
  },
  pressed: { backgroundColor: c.soft },
  name: { fontFamily: faces.semi, fontSize: 16, lineHeight: 24, color: c.ink },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  detail: { fontFamily: faces.regular, fontSize: 13, lineHeight: 20, color: c.muted },
  message: {
    fontFamily: faces.regular,
    fontSize: 15,
    lineHeight: 23,
    color: c.muted,
    paddingVertical: 12,
  },
});
