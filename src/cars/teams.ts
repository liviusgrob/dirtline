// The eight invented teams with their colours. A car may bring its own list.
import type { Livery } from './types.ts';

export const TEAMS: Livery[] = [
  { base: '#e9e6df', second: '#d9480f', accent: '#14303a', number: 7, pattern: 'sweep', sponsors: ['NORDHANG', 'Lindöl', 'KORVA'] },
  { base: '#17406b', second: '#f2b705', accent: '#0c1a2b', number: 21, pattern: 'blocks', sponsors: ['HELMRA', 'Lindöl', 'KORVA'] },
  { base: '#a8161b', second: '#f3efe6', accent: '#1b1b1d', number: 3, pattern: 'split', sponsors: ['KORVA', 'waldtal.', 'NORDHANG'] },
  { base: '#1f6b43', second: '#e9e6df', accent: '#0d2b1c', number: 44, pattern: 'hoops', sponsors: ['waldtal.', 'HELMRA', 'KORVA'] },
  { base: '#f0b400', second: '#17181a', accent: '#17181a', number: 12, pattern: 'sweep', sponsors: ['HELMRA', 'KORVA', 'Lindöl'] },
  { base: '#26282b', second: '#2fa7b8', accent: '#d8dcdd', number: 58, pattern: 'split', sponsors: ['NORDHANG', 'HELMRA', 'waldtal.'] },
  { base: '#e87722', second: '#17324a', accent: '#17324a', number: 9, pattern: 'hoops', sponsors: ['Lindöl', 'NORDHANG', 'HELMRA'] },
  { base: '#c9d4dc', second: '#7a1f4b', accent: '#3a1027', number: 33, pattern: 'blocks', sponsors: ['KORVA', 'Lindöl', 'NORDHANG'] },
];
