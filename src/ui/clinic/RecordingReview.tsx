import { useEvent } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Text, View } from 'react-native';
import { pupilAt, type ReviewClip } from '../../camera/temporaryRecording';
import { t } from '../../clinic/copy';
import type { Lang } from '../../clinic/types';
import { CameraButton } from '../components/CameraUI';

export default function RecordingReview({
  clip,
  lang,
  onClose,
}: {
  clip: ReviewClip;
  lang: Lang;
  onClose: () => void;
}) {
  const player = useVideoPlayer(clip.uri, (instance) => {
    instance.playbackRate = 0.25;
    instance.timeUpdateEventInterval = 0.04;
  });
  const { currentTime } = useEvent(player, 'timeUpdate', {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  return (
    <View>
      <View style={{ width: '100%', aspectRatio: clip.width / clip.height, overflow: 'hidden' }}>
        <VideoView
          player={player}
          style={{ flex: 1 }}
          contentFit="contain"
          surfaceType="textureView"
        />
        {clip.eyes.map((eye) => {
          const point = pupilAt(eye.points, currentTime * 1000);
          return point ? (
            <View
              key={eye.eyeSide}
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: `${point.x! * 100}%`,
                top: `${point.y! * 100}%`,
                marginLeft: -5,
                marginTop: -5,
                width: 10,
                height: 10,
                borderRadius: 5,
                borderWidth: 2,
                borderColor: '#83F4DF',
                backgroundColor: 'transparent',
                boxShadow: '0px 0px 0px 1px #052C2C',
              }}
            />
          ) : null;
        })}
      </View>
      {status === 'error' && <Text>{t(lang, 'failed')}</Text>}
      <CameraButton
        title={t(lang, 'finishPlayback')}
        tone="secondary"
        onPress={() => {
          player.pause();
          onClose();
        }}
      />
    </View>
  );
}
