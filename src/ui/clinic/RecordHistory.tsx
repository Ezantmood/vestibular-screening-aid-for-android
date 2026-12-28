import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  History,
  LockKeyhole,
  NotebookPen,
  ChevronDown,
  ChevronUp,
} from 'lucide-react-native';
import { t, testInfo } from '../../clinic/copy';
import { nativeTrial, eligibleNativeResult } from '../../clinic/nativeMeasurement';
import { resultQuality } from '../../clinic/reportValues';
import type { Lang, ExamSession } from '../../clinic/types';
import { RowGroup, faces } from './Visual';
import { Choice, Note, Action, s } from './SettingControls';
import { clinicColors as c } from './clinicTheme';
import { useReturnRow } from './navigation';
import { Reveal } from './motion';

type ItemProps = { session: ExamSession; lang: Lang };
type ListProps = {
  history: readonly ExamSession[];
  lang: Lang;
  open: (session: ExamSession) => void;
};

export const initialHistory = { notesOnly: false, limit: 5 };
export type HistoryView = typeof initialHistory;

function dateText(session: ExamSession, lang: Lang, full = false) {
  const date = new Date(session.createdAt);
  if (!Number.isFinite(date.valueOf()))
    return lang === 'vi' ? 'Chưa rõ thời gian' : 'Time unavailable';
  const part = (v: number) => String(v).padStart(2, '0');
  const day = [part(date.getDate()), part(date.getMonth() + 1), date.getFullYear()].join('/');
  const clock = [part(date.getHours()), part(date.getMinutes())];
  if (full) clock.push(part(date.getSeconds()));
  return day + '   ' + clock.join(':');
}

function Entry({
  session,
  lang,
  open,
  inline = false,
}: ItemProps & { open: ListProps['open']; inline?: boolean }) {
  const row = useReturnRow(session.id);
  const vi = lang === 'vi';
  const { width, fontScale } = useWindowDimensions();
  const verified = eligibleNativeResult(session);
  const trial = nativeTrial(session);
  const label = trial
    ? (vi ? 'Thử nghiệm' : 'Experimental') + ' · ' + session.id.slice(-8)
    : verified
      ? resultQuality(lang, session.quality)
      : vi
        ? 'Chưa xác minh'
        : 'Unverified';
  const title = testInfo(lang, session.testId).title;
  const note = session.clinicianNote?.trim();
  return (
    <Pressable
      android_disableSound
      ref={row}
      testID="session-row"
      accessibilityRole="button"
      accessibilityLabel={[
        title,
        dateText(session, lang, true),
        label,
        note && (vi ? 'Có ghi chú' : 'With a note'),
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={() => open(session)}
      style={({ pressed }) => [styles.row, inline && styles.preview, pressed && s.pressed]}
    >
      <View style={s.inline}>
        {!inline && width / fontScale >= 340 && (
          <View style={[s.mark, styles.icon]}>
            <CalendarDays size={20} color={c.primary} />
          </View>
        )}
        <View style={[s.flex, styles.title]}>
          <Text style={s.label}>{title}</Text>
          <Text style={s.detail}>{dateText(session, lang)}</Text>
        </View>
        <ChevronRight size={19} color={c.primary} />
      </View>
      {!!note && (
        <View style={styles.noteLine}>
          <NotebookPen size={16} color="#076960" />
          <Text style={[s.flex, styles.smallNote]} numberOfLines={2}>
            {note}
          </Text>
        </View>
      )}
      <View style={styles.state}>
        {!verified && !trial && <LockKeyhole size={14} color="#875019" />}
        <Text style={[s.detail, s.flex, !verified && styles.unverified]}>{label}</Text>
      </View>
    </Pressable>
  );
}

export function InlineHistory({
  history,
  lang,
  open,
  activeId,
  change,
}: ListProps & {
  activeId?: string;
  change: (id: string) => void;
}) {
  const vi = lang === 'vi';
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / fontScale < 345;
  if (!history.length)
    return <Text style={s.detail}>{vi ? 'Chưa có lượt nào.' : 'No visits yet.'}</Text>;
  const index = Math.max(
    0,
    history.findIndex((entry) => entry.id === activeId),
  );
  const step = (older: boolean) => {
    const entry = history[index + (older ? 1 : -1)];
    const label = older ? (vi ? 'Cũ hơn' : 'Older') : vi ? 'Mới hơn' : 'Newer';
    const color = entry ? c.primary : c.muted;
    return (
      <Pressable
        android_disableSound
        accessibilityRole="button"
        accessibilityLabel={
          older ? (vi ? 'Lượt cũ hơn' : 'Older visit') : vi ? 'Lượt mới hơn' : 'Newer visit'
        }
        accessibilityState={{ disabled: !entry }}
        disabled={!entry}
        testID={older ? 'visit-older' : 'visit-newer'}
        onPress={() => {
          if (entry) change(entry.id);
        }}
        style={({ pressed }) => [styles.step, !entry && styles.inactive, pressed && s.pressed]}
      >
        {!older && <ChevronLeft size={19} color={color} />}
        {!narrow && <Text style={[s.link, { color }]}>{label}</Text>}
        {older && <ChevronRight size={19} color={color} />}
      </Pressable>
    );
  };
  return (
    <View style={styles.latest}>
      {history.length > 1 && (
        <View style={styles.pager}>
          {step(false)}
          <Text
            style={[s.detail, styles.count]}
            testID="visit-position"
            accessibilityLiveRegion="polite"
          >
            {(narrow ? '' : vi ? 'Lượt ' : 'Visit ') + (index + 1) + ' / ' + history.length}
          </Text>
          {step(true)}
        </View>
      )}
      <Entry session={history[index]} lang={lang} open={open} inline />
    </View>
  );
}

export function RecordHistory({
  history,
  lang,
  open,
  view,
  change,
  anonymous = false,
  identify,
}: ListProps & {
  view: HistoryView;
  change: (next: HistoryView) => void;
  anonymous?: boolean;
  identify?: (s: ExamSession) => string;
}) {
  const vi = lang === 'vi';
  const notes = history.filter((item) => !!item.clinicianNote?.trim());
  const filter = history.length > 1 && notes.length > 0 && notes.length !== history.length;
  const limited = filter && view.notesOnly;
  const visible = limited ? notes : history;
  if (!history.length)
    return (
      <View style={[s.sheet, s.inline]} testID="history-empty">
        <View style={[s.mark, styles.icon]}>
          <History size={21} color={c.primary} />
        </View>
        <Text style={[s.detail, s.flex]}>
          {anonymous
            ? vi
              ? 'Chưa có lượt ẩn danh.'
              : 'No anonymous visits yet.'
            : vi
              ? 'Hồ sơ này chưa có lịch sử.'
              : 'No visits on this record yet.'}
        </Text>
      </View>
    );
  return (
    <View style={s.section}>
      <View style={styles.heading}>
        <History size={20} color={c.primary} />
        <Text style={[s.heading, s.flex]} accessibilityRole="header">
          {anonymous ? (vi ? 'Lượt ẩn danh' : 'Anonymous visits') : t(lang, 'history')}
        </Text>
        <Text style={styles.number}>{history.length}</Text>
      </View>
      {filter && (
        <View style={s.choices}>
          <Choice
            label={vi ? 'Tất cả' : 'All'}
            testID="history-all"
            selected={!limited}
            onPress={() => change(initialHistory)}
          />
          <Choice
            label={(vi ? 'Có ghi chú' : 'With notes') + ' (' + notes.length + ')'}
            testID="history-notes"
            selected={limited}
            onPress={() => {
              if (!limited) change({ ...initialHistory, notesOnly: true });
            }}
          />
        </View>
      )}
      <RowGroup>
        {visible.slice(0, view.limit).map((session, index) => (
          <View key={session.id + '-' + index}>
            {identify && session.trial && <Text style={s.detail}>{identify(session)}</Text>}
            <Entry session={session} open={open} lang={lang} />
          </View>
        ))}
      </RowGroup>
      {visible.length > view.limit && (
        <Action
          testID="history-more"
          tone="plain"
          icon={ChevronDown}
          label={vi ? 'Xem thêm' : 'Show more'}
          onPress={() => change({ ...view, limit: view.limit + initialHistory.limit })}
        />
      )}
    </View>
  );
}

export function EarlierVisit({ session, lang, identity }: ItemProps & { identity?: string }) {
  const vi = lang === 'vi';
  const [why, setWhy] = useState(false);
  return (
    <View style={s.stack} testID="prior-visit">
      <View style={s.sheet}>
        <View style={styles.title}>
          <Text style={s.link}>{identity ?? (vi ? 'Lượt ẩn danh' : 'Anonymous visit')}</Text>
          <Text accessibilityRole="header" style={s.title}>
            {testInfo(lang, session.testId).title}
          </Text>
        </View>
        <View style={styles.heading}>
          <CalendarDays size={18} color={c.muted} />
          <Text style={[s.detail, s.flex]}>{dateText(session, lang, true)}</Text>
        </View>
        <Note testID="native-legacy" kind="warning" icon={LockKeyhole}>
          {vi
            ? 'Thiếu dữ liệu xác minh từng khung hình. Đã ẩn chỉ số, biểu đồ và PDF.'
            : 'Frame verification is missing. Metrics, charts and PDF are unavailable.'}
        </Note>
      </View>
      <View style={s.sheet}>
        <View style={styles.heading}>
          <NotebookPen color="#076960" size={20} />
          <Text style={[s.heading, s.flex]} accessibilityRole="header">
            {t(lang, 'note')}
          </Text>
        </View>
        {session.clinicianNote?.trim() ? (
          <Text style={styles.fullNote} selectable testID="visit-note">
            {session.clinicianNote}
          </Text>
        ) : (
          <Text style={s.detail} testID="visit-note-empty">
            {vi ? 'Lượt này không có ghi chú.' : 'No note on this visit.'}
          </Text>
        )}
      </View>
      <View style={s.section}>
        <Pressable
          android_disableSound
          accessibilityRole="button"
          accessibilityState={{ expanded: why }}
          aria-expanded={why}
          testID="visit-lock-info"
          onPress={() => setWhy(!why)}
          style={({ pressed }) => [styles.why, pressed && s.pressed]}
        >
          <Text style={[s.link, s.flex]}>
            {vi ? 'Vì sao chưa có kết quả?' : 'Why are results unavailable?'}
          </Text>
          {why ? (
            <ChevronUp color={c.primary} size={20} />
          ) : (
            <ChevronDown color={c.primary} size={20} />
          )}
        </Pressable>
        {why && (
          <Reveal scrollIntoView>
            <View style={s.sheet} testID="visit-explanation">
              <Text style={s.detail}>
                {vi
                  ? 'Lượt cũ không đủ bằng chứng để xác nhận 240 khung hình gốc mỗi giây. Ứng dụng giữ nguyên ghi chú và không điền thay số liệu thiếu.'
                  : 'The earlier visit cannot verify 240 original frames per second. Notes stay intact and missing values are left blank.'}
              </Text>
            </View>
          </Reveal>
        )}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    gap: 8,
    paddingHorizontal: 15,
    paddingVertical: 14,
    backgroundColor: 'white',
    minHeight: 56,
  },
  preview: {
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#F3F6FD',
  },
  latest: { gap: 6 },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    marginTop: -6,
  },
  step: {
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 3,
    borderRadius: 12,
    paddingHorizontal: 4,
  },
  count: { flexShrink: 1, textAlign: 'center' },
  inactive: { opacity: 0.62 },
  title: { gap: 3 },
  icon: { backgroundColor: c.soft },
  state: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  noteLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  smallNote: { color: c.ink, fontSize: 14, fontFamily: faces.regular, lineHeight: 21 },
  unverified: { color: '#875019', fontFamily: faces.semi },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  number: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: faces.semi,
    color: c.primary,
    backgroundColor: c.soft,
    borderRadius: 9,
    overflow: 'hidden',
    paddingVertical: 3,
    paddingHorizontal: 9,
  },
  fullNote: { fontSize: 16, fontFamily: faces.regular, lineHeight: 25, color: c.ink },
  why: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 8, paddingHorizontal: 4 },
});
