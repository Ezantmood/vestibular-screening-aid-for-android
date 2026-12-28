import { colours } from '../../clinic/design';

// The shared Web, report and camera palettes remain independent.
export const clinicColors = {
  ...colours,
  primary: '#2B4289',
  background: '#EDF2FB',
  soft: '#E0E8FF',
  ink: '#152954',
  muted: '#465A7D',
  border: '#D4DEEF',
} as const;
