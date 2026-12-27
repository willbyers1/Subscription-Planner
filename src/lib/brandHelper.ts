export type SubscriptionCategory =
  | 'Developer Tools'
  | 'Utilities'
  | 'Entertainment'
  | 'Fitness'
  | 'Education'
  | 'Productivity'
  | 'Other';

export interface BrandMetadata {
  category: SubscriptionCategory;
  bgColor: string;
  textColor: string;
  shortLabel: string;
  logoType?: 'apple' | 'netflix' | 'microsoft' | 'amazon' | 'strava' | 'nordvpn' | 'text';
}

const BRAND_RULES: Array<{
  pattern: RegExp;
  category: SubscriptionCategory;
  bgColor: string;
  textColor: string;
  shortLabel: string;
  logoType?: BrandMetadata['logoType'];
}> = [
  {
    pattern: /strava/i,
    category: 'Fitness',
    bgColor: '#FC5200',
    textColor: '#FFFFFF',
    shortLabel: 'STRAVA',
    logoType: 'strava',
  },
  {
    pattern: /netflix/i,
    category: 'Entertainment',
    bgColor: '#141414',
    textColor: '#E50914',
    shortLabel: 'N',
    logoType: 'netflix',
  },
  {
    pattern: /(icloud|apple)/i,
    category: 'Utilities',
    bgColor: '#1E2333',
    textColor: '#FFFFFF',
    shortLabel: '',
    logoType: 'apple',
  },
  {
    pattern: /microsoft|office\s*365|azure/i,
    category: 'Productivity',
    bgColor: '#1E2333',
    textColor: '#00A4EF',
    shortLabel: 'M365',
    logoType: 'microsoft',
  },
  {
    pattern: /amazon|prime/i,
    category: 'Entertainment',
    bgColor: '#192231',
    textColor: '#00A8E1',
    shortLabel: 'prime',
    logoType: 'amazon',
  },
  {
    pattern: /nordvpn/i,
    category: 'Utilities',
    bgColor: '#4687FF',
    textColor: '#FFFFFF',
    shortLabel: 'NORD',
    logoType: 'nordvpn',
  },
  {
    pattern: /(claude|anthropic)/i,
    category: 'Developer Tools',
    bgColor: '#D97757',
    textColor: '#FFFFFF',
    shortLabel: 'A\\',
  },
  {
    pattern: /cursor/i,
    category: 'Developer Tools',
    bgColor: '#181E29',
    textColor: '#A0AEC0',
    shortLabel: 'CR',
  },
  {
    pattern: /(chatgpt|openai)/i,
    category: 'Developer Tools',
    bgColor: '#10A37F',
    textColor: '#FFFFFF',
    shortLabel: 'GPT',
  },
  {
    pattern: /figma/i,
    category: 'Productivity',
    bgColor: '#1E2333',
    textColor: '#F24E1E',
    shortLabel: 'Fg',
  },
  {
    pattern: /audible/i,
    category: 'Entertainment',
    bgColor: '#FFA200',
    textColor: '#111827',
    shortLabel: 'AD',
  },
  {
    pattern: /(spotify|music)/i,
    category: 'Entertainment',
    bgColor: '#1DB954',
    textColor: '#000000',
    shortLabel: 'SP',
  },
  {
    pattern: /(github|gitlab)/i,
    category: 'Developer Tools',
    bgColor: '#24292E',
    textColor: '#FFFFFF',
    shortLabel: 'GH',
  },
  {
    pattern: /(nimbus|cloud|aws|google cloud)/i,
    category: 'Developer Tools',
    bgColor: '#2563EB',
    textColor: '#FFFFFF',
    shortLabel: 'NC',
  },
  {
    pattern: /(streamwave|stream|tv|hulu|disney)/i,
    category: 'Entertainment',
    bgColor: '#7C3AED',
    textColor: '#FFFFFF',
    shortLabel: 'SW',
  },
  {
    pattern: /(vpn|security|chronos)/i,
    category: 'Utilities',
    bgColor: '#059669',
    textColor: '#FFFFFF',
    shortLabel: 'VPN',
  },
  {
    pattern: /(duolingo|coursera|udemy|skillshare)/i,
    category: 'Education',
    bgColor: '#58CC02',
    textColor: '#FFFFFF',
    shortLabel: 'ED',
  },
  {
    pattern: /(gym|fitness|peloton|fitbit)/i,
    category: 'Fitness',
    bgColor: '#E11D48',
    textColor: '#FFFFFF',
    shortLabel: 'FIT',
  },
];

