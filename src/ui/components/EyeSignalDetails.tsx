import { Text } from 'react-native';
import type { Lang } from '../../clinic/types';
import type { EyeDiagnostics, EyePhase } from '../../eyetracking/livePupils';
import { CameraDetails, cameraColors } from './CameraUI';

export default function EyeSignalDetails({ audit, lang }: { audit: EyeDiagnostics; lang: Lang }) {
  const vi = lang === 'vi';
  const phases: [EyePhase, string][] = [
    ['preview', vi ? 'Căn mắt' : 'Framing'],
    ['countdown', vi ? 'Đếm ngược' : 'Countdown'],
    ['recording', vi ? 'Đang quay' : 'Recording'],
  ];
  return (
    <CameraDetails title={vi ? 'Chi tiết theo dõi mắt' : 'Eye tracking details'}>
      {phases.map(([phase, label]) => {
        const { two, one, none, unavailable, maxGapMs, maxLossMs, width, height, failures } =
          audit[phase];
        if (!two && !one && !none && !unavailable)
          return (
            <Text key={phase} style={{ color: cameraColors.ink }}>
              {label}: {vi ? 'Chưa có mẫu' : 'No samples'}
            </Text>
          );
        const mostCommon = Object.entries(failures)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2);
        return (
          <Text key={phase} style={{ color: cameraColors.ink }}>
            {label}: {vi ? '2 mắt' : '2 eyes'} {two}, {vi ? '1 mắt' : '1 eye'} {one},{' '}
            {vi ? 'mất dấu' : 'lost'} {none}, {vi ? 'ảnh bỏ qua' : 'skipped images'} {unavailable}.
            {width > 0 ? ` ${width} x ${height}.` : ''}
            {maxGapMs > 0 ? ` ${vi ? 'Khoảng chờ ảnh' : 'Image gap'} ${maxGapMs} ms.` : ''}
            {maxLossMs > 0 ? ` ${vi ? 'Thời gian bắt lại' : 'Reacquisition'} ${maxLossMs} ms.` : ''}
            {mostCommon.map(([reason, count]) => ` ${reason} (${count}).`).join('')}
          </Text>
        );
      })}
    </CameraDetails>
  );
}
