import { StyleSheet, Text, View } from 'react-native';
import { t, testInfo } from '../../clinic/copy';
import { BATTERY, type ClinicTestId, type Lang } from '../../clinic/types';
import { CameraButton, cameraColors as c } from '../components/CameraUI';
import { HoldSketch, TargetSketch } from './bits';
import { faces, HomeAction, LockedNotice, RowGroup, TestTile } from './Visual';

export function Guide({
  lang,
  expanded,
  toggle,
  illustrate,
  lock,
  done,
}: {
  lang: Lang;
  expanded: boolean;
  toggle: () => void;
  illustrate: (id: ClinicTestId) => void;
  lock: string;
  done?: () => void;
}) {
  const vi = lang === 'vi';
  return (
    <View style={s.stack}>
      <LockedNotice>{lock}</LockedNotice>
      <Text style={s.section} accessibilityRole="header">
        {t(lang, 'tutorial')}
      </Text>
      <HoldSketch />
      <Text style={s.body}>{t(lang, 'tutorialHold')}</Text>
      <Text style={s.body}>
        {vi
          ? 'Đưa máy lại gần đến khi thấy trọn mặt và cả hai mắt. Giữ đầu và điện thoại yên.'
          : 'Keep the whole face and both eyes in the frame. Hold the head and phone still.'}
      </Text>
      <Text style={s.body}>{t(lang, 'tutorialLight')}</Text>
      <Text style={s.section} accessibilityRole="header">
        {vi ? 'Minh họa bài kiểm tra' : 'Test illustrations'}
      </Text>
      <RowGroup>
        <HomeAction
          type="set"
          testID="guide-toggle"
          grouped
          expanded={expanded}
          title={t(lang, 'oneTest')}
          detail={vi ? '6 bài vận nhãn' : '6 eye movement tests'}
          onPress={toggle}
        />
        {expanded &&
          BATTERY.map((id) => (
            <TestTile key={id} test={id} lang={lang} onPress={() => illustrate(id)} />
          ))}
      </RowGroup>
      <RowGroup>
        <TestTile test="npc" lang={lang} onPress={() => illustrate('npc')} />
      </RowGroup>
      <Text style={s.body}>{t(lang, 'screening')}</Text>
      {done && <CameraButton testID="tutorial-done" title={t(lang, 'done')} onPress={done} />}
    </View>
  );
}

export function GuideDetail({
  lang,
  test,
  lock,
}: {
  lang: Lang;
  test: ClinicTestId;
  lock: string;
}) {
  const vi = lang === 'vi';
  const info = testInfo(lang, test);
  const instruction =
    test === 'npc'
      ? vi
        ? 'Dùng vật thật và thước. Camera không đo được khoảng cách bằng cm.'
        : 'Use a real target and a ruler. The camera cannot measure centimetres.'
      : info.look;
  return (
    <View style={s.stack} testID="guide-detail">
      <Text accessibilityRole="header" style={s.title}>
        {info.title}
      </Text>
      <Text style={s.body}>{instruction}</Text>
      <TargetSketch key={test} test={test} lang={lang} label={info.steps} />
      <Text style={s.body}>{info.steps}</Text>
      {test === 'anti-saccade' && (
        <Text style={s.body}>
          {vi
            ? 'Vòng tròn rỗng chỉ vị trí cần nhìn sau khi chấm đổi bên.'
            : 'The hollow ring shows where to look after the dot moves.'}
        </Text>
      )}
      <LockedNotice>{lock}</LockedNotice>
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: 12 },
  title: { fontFamily: faces.bold, color: c.ink, fontSize: 24, lineHeight: 34 },
  section: { fontFamily: faces.bold, color: c.ink, fontSize: 18, marginTop: 6 },
  body: { fontFamily: faces.regular, color: c.ink, fontSize: 15, lineHeight: 23 },
});
