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
