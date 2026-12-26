import type { ClinicTestId, Lang, EyeTrace } from './types';

export const colours = {
  ink: '#12373B',
  muted: '#516970',
  primary: '#006B65',
  soft: '#E1F4EF',
  border: '#D6E4E3',
  background: '#F4F8F8',
  danger: '#AC2B3E',
  petrol: '#0A4246',
  left: '#007A72',
  right: '#9C4E0C',
  target: '#657683',
} as const;

// Miniatures are illustrations for navigation, never measurement targets.
type TestArt = {
  ink: string;
  wash: string;
  line: string;
  dotted?: string;
  dot: [number, number];
  caption: [string, string];
};
export const testArt: Record<ClinicTestId, TestArt> = {
  'smooth-pursuit': {
    ink: '#006F66',
    wash: '#DFF4ED',
    line: 'M5 25C15 25 15 9 27 9S40 39 52 39S63 23 75 23',
    dot: [27, 9],
    caption: ['Follow a moving dot', 'Nhìn theo chấm chuyển động'],
  },
  'horizontal-saccades': {
    ink: '#295D9A',
    wash: '#E6F0FE',
    line: 'M9 24H71 M19 14 9 24 19 34 M61 14 71 24 61 34',
    dot: [41, 24],
    caption: ['Shift left and right', 'Đổi hướng nhìn trái và phải'],
  },
  'vertical-saccades': {
    ink: '#67539D',
    wash: '#F0ECFB',
    line: 'M40 5V43 M31 14 40 5 49 14 M31 34 40 43 49 34',
    dot: [40, 24],
    caption: ['Shift up and down', 'Đổi hướng nhìn lên và xuống'],
  },
  'anti-saccade': {
    ink: '#96511B',
    wash: '#FDF0DF',
    line: 'M36 24H9 M20 13 9 24 20 35',
    dotted: 'M39 24H68',
    dot: [69, 24],
    caption: ['Look in the opposite direction', 'Nhìn về hướng ngược lại'],
  },
  'gaze-nystagmus': {
    ink: '#28687D',
    wash: '#E0F1F7',
    line: 'M9 24H22 M58 24H71 M40 4V11 M40 37V44 M28 24a12 12 0 1 0 24 0a12 12 0 1 0 -24 0',
    dot: [40, 24],
    caption: ['Hold each gaze position', 'Giữ mắt ở từng vị trí'],
  },
  okn: {
    ink: '#526935',
    wash: '#EDF4DF',
    line: 'M20 9V39 M30 9V39 M40 9V39 M50 9V39 M60 9V39',
    dot: [0, 0],
    caption: ['Track moving stripes', 'Nhìn theo các vạch trôi'],
  },
  npc: {
    ink: '#14615C',
    wash: '#DDF2ED',
    line: 'M5 24H29 M20 15 29 24 20 33 M75 24H51 M60 15 51 24 60 33',
    dot: [40, 24],
    caption: ['Near point of convergence', 'Điểm gần hội tụ'],
  },
};

export function testCaption(lang: Lang, test: ClinicTestId) {
  return testArt[test].caption[lang === 'vi' ? 1 : 0];
}

export const brandShape = 'M5.8 24Q24 2 42.2 24Q24 46 5.8 24Z';

// Split paths at nulls and timestamp gaps. Native summaries are often
// downsampled, so infer the nominal interval from finite forward timestamps.
export function plotTrace(
  points: EyeTrace['points'],
  axis: 'x' | 'y',
  duration: number,
  min = 0,
  max = 1,
) {
  const dt = points
    .slice(1)
    .map((p, i) => p.tMs - points[i].tMs)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const gap = Math.max(45, 2.25 * (dt[Math.floor(dt.length / 2)] ?? 0));
  const parts: { x: number; y: number }[][] = [];
  let previous: number | null = null;
  for (const point of points) {
    const value = point[axis];
    if (value === null || !Number.isFinite(value) || !Number.isFinite(point.tMs)) {
      previous = null;
      continue;
    }
    if (previous === null || point.tMs <= previous || point.tMs - previous > gap) parts.push([]);
    parts.at(-1)!.push({
      x: point.tMs / Math.max(1, duration),
      y: (value - min) / Math.max(0.001, max - min),
    });
    previous = point.tMs;
  }
  return parts;
}

export function tracePath(parts: ReturnType<typeof plotTrace>, width: number, height: number) {
  return parts
    .map((part) =>
      part
        .map(
          ({ x, y }, i) =>
            (i ? 'L' : 'M') + (x * width).toFixed(2) + ' ' + ((1 - y) * height).toFixed(2),
        )
        .join(''),
    )
    .join('');
}

export const dialMarks = Array.from({ length: 72 }, (_, i) => {
  const theta = (i * Math.PI) / 36;
  const a = i % 6 === 0 ? 78 : 83;
  return (
    'M' +
    (100 + a * Math.cos(theta)).toFixed(2) +
    ' ' +
    (100 + a * Math.sin(theta)).toFixed(2) +
    'L' +
    (100 + 87 * Math.cos(theta)).toFixed(2) +
    ' ' +
    (100 + 87 * Math.sin(theta)).toFixed(2)
  );
}).join('');
