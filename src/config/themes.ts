import type { ColorThemeId } from '@/types';

export interface ColorThemeDefinition {
  id: ColorThemeId;
  label: string;
  mood: string;
  lightBg: string;
  lightSurface: string;
  lightSecondary: string;
  lightAccent: string;
  darkBg: string;
  darkSurface: string;
  darkSecondary: string;
  darkAccent: string;
}

export const COLOR_THEMES: ColorThemeDefinition[] = [
  {
    id: 'fawn',
    label: 'Fawn & Sky',
    mood: 'Cream, espresso & baby blue',
    lightBg: '#f2e8da',
    lightSurface: '#faf5ee',
    lightSecondary: '#3b2418',
    lightAccent: '#8ec5ff',
    darkBg: '#120c09',
    darkSurface: '#241711',
    darkSecondary: '#3b2418',
    darkAccent: '#8ec5ff',
  },
  {
    id: 'sorrel',
    label: 'Sorrel & Terracotta',
    mood: 'Off-white, sage & vermilion',
    lightBg: '#eff2ea',
    lightSurface: '#f7f5ef',
    lightSecondary: '#9caf88',
    lightAccent: '#e8412c',
    darkBg: '#0b0e0a',
    darkSurface: '#192117',
    darkSecondary: '#9caf88',
    darkAccent: '#f05642',
  },
  {
    id: 'pace',
    label: 'Pace & Chronometer',
    mood: 'Silver, graphite & gold',
    lightBg: '#e4e6ea',
    lightSurface: '#f3f4f6',
    lightSecondary: '#2b2d31',
    lightAccent: '#ffc93c',
    darkBg: '#16171a',
    darkSurface: '#232529',
    darkSecondary: '#d9dadc',
    darkAccent: '#ffc93c',
  },
  {
    id: 'champagne',
    label: 'Travertine & Bronze',
    mood: 'Roman stone & aged brass',
    lightBg: '#ede7dd',
    lightSurface: '#f8f5ef',
    lightSecondary: '#211e1a',
    lightAccent: '#9a6b32',
    darkBg: '#0c0b09',
    darkSurface: '#1c1915',
    darkSecondary: '#ede7dd',
    darkAccent: '#d9ae6a',
  },
  {
    id: 'bordeaux',
    label: 'Cashmere & Bordeaux',
    mood: 'Warm cashmere & oxblood',
    lightBg: '#efeae4',
    lightSurface: '#f9f6f2',
    lightSecondary: '#26181b',
    lightAccent: '#8e2438',
    darkBg: '#0e090b',
    darkSurface: '#211317',
    darkSecondary: '#efeae4',
    darkAccent: '#e56b81',
  },
  {
    id: 'nord',
    label: 'Fjord & Copper',
    mood: 'Nordic mist, navy & sienna',
    lightBg: '#e7edf2',
    lightSurface: '#f4f7fa',
    lightSecondary: '#16222d',
    lightAccent: '#c85a32',
    darkBg: '#080d12',
    darkSurface: '#131e29',
    darkSecondary: '#dae3eb',
    darkAccent: '#ee845a',
  },
  {
    id: 'slate',
    label: 'Classic Slate',
    mood: 'Architectural studio stone',
    lightBg: '#eceff4',
    lightSurface: '#f7f9fc',
    lightSecondary: '#334155',
    lightAccent: '#0f172a',
    darkBg: '#090a0f',
    darkSurface: '#141720',
    darkSecondary: '#9da1b2',
    darkAccent: '#f8f9fb',
  },
  {
    id: 'ocean',
    label: 'Nordic Ocean',
    mood: 'Coastal mist & deep cobalt',
    lightBg: '#e4effa',
    lightSurface: '#f3f8fe',
    lightSecondary: '#1e3a5f',
    lightAccent: '#1d4ed8',
    darkBg: '#080c12',
    darkSurface: '#12243b',
    darkSecondary: '#29476e',
    darkAccent: '#60a5fa',
  },
  {
    id: 'sage',
    label: 'Botanical Sage',
    mood: 'Celadon mist & forest calm',
    lightBg: '#e4f0e8',
    lightSurface: '#f3f9f5',
    lightSecondary: '#2d523f',
    lightAccent: '#1b6b4a',
    darkBg: '#080e0b',
    darkSurface: '#12291f',
    darkSecondary: '#284e3d',
    darkAccent: '#52b788',
  },
  {
    id: 'sand',
    label: 'Warm Espresso',
    mood: 'Soft parchment & roast',
    lightBg: '#efe5d6',
    lightSurface: '#faf5ed',
    lightSecondary: '#4a3320',
    lightAccent: '#8c4a19',
    darkBg: '#0e0b08',
    darkSurface: '#281d15',
    darkSecondary: '#4a3729',
    darkAccent: '#e09f5a',
  },
  {
    id: 'indigo',
    label: 'Royal Iris',
    mood: 'Soft silk & deep focus',
    lightBg: '#eae8f9',
    lightSurface: '#f6f5fe',
    lightSecondary: '#2b2559',
    lightAccent: '#4338ca',
    darkBg: '#090914',
    darkSurface: '#1a183b',
    darkSecondary: '#36336b',
    darkAccent: '#818cf8',
  },
  {
    id: 'teal',
    label: 'Harbor Teal',
    mood: 'Sea-glass mist & emerald',
    lightBg: '#e1f0f0',
    lightSurface: '#f1f9f9',
    lightSecondary: '#164547',
    lightAccent: '#0d6e66',
    darkBg: '#070f11',
    darkSurface: '#10292e',
    darkSecondary: '#244f58',
    darkAccent: '#2dd4bf',
  },
  {
    id: 'rose',
    label: 'Dusty Rosewood',
    mood: 'Blush linen & berry ink',
    lightBg: '#f4e4ea',
    lightSurface: '#fcf4f7',
    lightSecondary: '#4a2030',
    lightAccent: '#a32a50',
    darkBg: '#10090c',
    darkSurface: '#2e1821',
    darkSecondary: '#562e3f',
    darkAccent: '#f47296',
  },
  {
    id: 'plum',
    label: 'Velvet Plum',
    mood: 'Orchid mist & aubergine',
    lightBg: '#ede4f7',
    lightSurface: '#f8f4fd',
    lightSecondary: '#381f57',
    lightAccent: '#6b26c4',
    darkBg: '#0c0913',
    darkSurface: '#24173b',
    darkSecondary: '#452e6e',
    darkAccent: '#b388ff',
  },
  {
    id: 'olive',
    label: 'Matcha & Moss',
    mood: 'Linen moss & grounded olive',
    lightBg: '#e9f0dc',
    lightSurface: '#f6f9ef',
    lightSecondary: '#2d3b18',
    lightAccent: '#44611b',
    darkBg: '#090d07',
    darkSurface: '#1c2914',
    darkSecondary: '#364e27',
    darkAccent: '#a3c962',
  },
];

export const COLOR_THEME_IDS: ColorThemeId[] = COLOR_THEMES.map((t) => t.id);

export function getColorThemeMeta(id?: string): ColorThemeDefinition {
  return COLOR_THEMES.find((t) => t.id === id) || COLOR_THEMES[0];
}

export function getNextColorThemeId(currentId?: string): ColorThemeId {
  const idx = COLOR_THEMES.findIndex((t) => t.id === currentId);
  if (idx === -1) return COLOR_THEMES[0].id;
  return COLOR_THEMES[(idx + 1) % COLOR_THEMES.length].id;
}
