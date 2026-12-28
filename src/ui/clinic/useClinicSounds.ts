import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import type { ClinicSettings } from '../../clinic/types';

export type Cue = 'navigationSound' | 'confirmationSound';

// Both cues are short edits of assets/confirm.wav from the approved B + C preview.
// The gain and fade are baked in so replay never needs a JS timer or a volume change.
export function useClinicSounds(settings: ClinicSettings, silent: boolean, inSettings: boolean) {
  const navigation = useAudioPlayer(require('../../../assets/navigate.wav'));
  const confirmation = useAudioPlayer(require('../../../assets/saved.wav'));
  const [unavailable, setUnavailable] = useState(false);
  const foreground = useRef(AppState.currentState === 'active');
  const ready = useRef(false);
  const generation = useRef(0);
  const active = useRef<typeof navigation | null>(null);
  const allowed = useRef({ navigationSound: false, confirmationSound: false });
  const preview = useRef(false);

  const stop = useCallback(() => {
    ++generation.current;
    try {
      if (active.current) {
        active.current.pause();
        // Prevent Android from resuming a paused cue on the next foreground event.
        active.current.muted = true;
      }
    } catch {
      // A player can already have been released when the account is closed.
    }
    active.current = null;
  }, []);

  useLayoutEffect(() => {
    let mounted = true;
    foreground.current = AppState.currentState === 'active';
    void setAudioModeAsync({
      playsInSilentMode: false,
      shouldPlayInBackground: false,
      interruptionMode: 'mixWithOthers',
    })
      .then(() => {
        if (mounted) ready.current = true;
      })
      .catch(() => {
        if (mounted) setUnavailable(true);
      });
    const listener = AppState.addEventListener('change', (state) => {
      foreground.current = state === 'active';
      if (!foreground.current) stop();
    });
    return () => {
      mounted = false;
      ready.current = false;
      foreground.current = false;
      listener.remove();
      stop();
    };
  }, [stop]);

  const play = useCallback(
    (cue: Cue) => {
      if (!foreground.current || !allowed.current[cue]) return;
      stop();
      const ticket = generation.current;
      const player = cue === 'navigationSound' ? navigation : confirmation;
      // A pending seek must not outlive a mute, camera entry or background transition.
      const valid = () =>
        ticket === generation.current && foreground.current && allowed.current[cue];
      void (async () => {
        try {
          // Expo on Android reports a finished clip as loaded in currentStatus
          // even when the plain isLoaded getter is false. A replay starts with a seek.
          if (!ready.current || !player.currentStatus.isLoaded) {
            setUnavailable(true);
            return;
          }
          active.current = player;
          await player.seekTo(0);
          if (!valid() || !active.current) return;
          active.current.muted = false;
          active.current.play();
          setUnavailable(false);
        } catch {
          if (valid()) setUnavailable(true);
        }
      })();
    },
    [confirmation, navigation, stop],
  );

  const nav = settings.navigationSound === true;
  const save = settings.confirmationSound === true;
  useLayoutEffect(() => {
    const previous = allowed.current;
    const demo = inSettings && preview.current;
    preview.current = inSettings && !silent;
    allowed.current = { navigationSound: !silent && nav, confirmationSound: !silent && save };
    if (silent || (previous.navigationSound && !nav) || (previous.confirmationSound && !save)) {
      stop();
      setUnavailable(false);
    } else if (demo && nav && !previous.navigationSound) {
      play('navigationSound');
    } else if (demo && save && !previous.confirmationSound) {
      play('confirmationSound');
    }
  }, [inSettings, nav, save, silent, play, stop]);

  return { play, stop, unavailable };
}
