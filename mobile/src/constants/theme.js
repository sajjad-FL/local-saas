// Design System — 100% parity with web client (styles.css & ui.jsx)

export const BIZ_CONFIG = {
  mess: {
    label: 'Mess / Tiffin',
    desc: 'Monthly meals & food subscriptions',
    icon: 'restaurant-outline',
    badge: 'MESS',
    softLight: '#FFF7ED',
    accentLight: '#EA580C',
    softDark: 'rgba(234, 88, 12, 0.16)',
    accentDark: '#FB923C',
    gradient: ['#F97316', '#DC2626'],
  },
  tuition: {
    label: 'Tuition / Batch',
    desc: 'Academic batches & student fees',
    icon: 'school-outline',
    badge: 'TUITION',
    softLight: '#EFF6FF',
    accentLight: '#2563EB',
    softDark: 'rgba(37, 99, 235, 0.16)',
    accentDark: '#60A5FA',
    gradient: ['#3B82F6', '#6366F1'],
  },
  gym: {
    label: 'Gym & Fitness',
    desc: 'Membership passes & workout plans',
    icon: 'barbell-outline',
    badge: 'GYM & FITNESS',
    softLight: '#F0FDF4',
    accentLight: '#10B981',
    softDark: 'rgba(16, 185, 129, 0.16)',
    accentDark: '#34D399',
    gradient: ['#10B981', '#059669'],
  },
  hostel: {
    label: 'Hostel & PG',
    desc: 'Rooms, beds, properties & tenants',
    icon: 'business',
    badge: 'HOSTEL',
    softLight: '#F5F3FF',
    accentLight: '#7C3AED',
    softDark: 'rgba(124, 58, 237, 0.16)',
    accentDark: '#A78BFA',
    gradient: ['#8B5CF6', '#6D28D9'],
  },
  shop: {
    label: 'Shop / Retail',
    desc: 'Sales, stock, customers & reviews',
    icon: 'storefront-outline',
    badge: 'SHOP',
    softLight: '#FFF1F2',
    accentLight: '#E11D48',
    softDark: 'rgba(225, 29, 72, 0.16)',
    accentDark: '#FB7185',
    gradient: ['#F43F5E', '#BE123C'],
  },
};

export const getTheme = (isDark = false) => {
  return {
    isDark,
    colors: {
      // Quivom cream & gold theme (same tokens as web styles.css, from design/quivom-assets)
      // Bronze for buttons, links and active items; paid / collected stays success green
      primary: isDark ? '#B36B0B' : '#A8600A',
      primaryHover: isDark ? '#C47C10' : '#8C4F06',
      primaryDark: isDark ? '#F2C56E' : '#7A4405',
      primarySoft: isDark ? 'rgba(217, 138, 11, 0.16)' : '#FBF0DC',
      primaryBorder: isDark ? 'rgba(217, 138, 11, 0.35)' : '#F0D9AE',

      // Amber / Warning / Due soon
      warning: '#F59E0B',
      warningDark: isDark ? '#FBBF24' : '#D97706',
      warningSoft: isDark ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB',
      warningBorder: isDark ? 'rgba(245, 158, 11, 0.3)' : '#FDE68A',

      // Red / Danger / Overdue
      danger: '#EF4444',
      dangerDark: isDark ? '#F87171' : '#DC2626',
      dangerSoft: isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
      dangerBorder: isDark ? 'rgba(239, 68, 68, 0.3)' : '#FECACA',

      // Success
      success: '#1E8E4E',

      // Brand gold + espresso (from design/quivom-assets)
      gold: '#D98A0B',
      goldSoft: isDark ? 'rgba(217, 138, 11, 0.14)' : '#FBEBCB',
      espresso: '#2A1A0B',
      goldGradient: ['#BD720B', '#8E4E05'],
      successDark: isDark ? '#34D399' : '#059669',
      successSoft: isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5',
      successBorder: isDark ? 'rgba(16, 185, 129, 0.3)' : '#A7F3D0',

      // Blue / Info
      info: '#3B82F6',
      infoDark: isDark ? '#60A5FA' : '#2563EB',
      infoSoft: isDark ? 'rgba(59, 130, 246, 0.14)' : '#EFF6FF',
      infoBorder: isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE',

      // Purple
      purple: '#8B5CF6',
      purpleDark: isDark ? '#A78BFA' : '#7C3AED',
      purpleSoft: isDark ? 'rgba(139, 92, 246, 0.14)' : '#F5F3FF',
      purpleBorder: isDark ? 'rgba(139, 92, 246, 0.3)' : '#DDD6FE',

      // WhatsApp
      whatsapp: '#25D366',
      whatsappDark: isDark ? '#4ADE80' : '#128C7E',
      whatsappSoft: isDark ? 'rgba(37, 211, 102, 0.14)' : '#DCF8C6',

      // UPI
      upi: '#5A31F4',

      // money amounts, exactly as the web shows them (--mx-green / --mx-red / --mx-amber)
      moneyGreen: isDark ? '#34D399' : '#066B3F',
      moneyRed: isDark ? '#F87171' : '#B42318',
      moneyAmber: isDark ? '#FBBF24' : '#B45309',

      // Surfaces & Backgrounds matching web styles.css
      // Web Light: --bg: #FDFAF4, --card-bg: #FFFFFF, --bg-subtle: #F7F0E3
      // Web Dark:  --bg: #0F0B07, --card-bg: #1C1917, --bg-subtle: #17110B
      background: isDark ? '#0F0B07' : '#F7F0E3',
      card: isDark ? '#1C1917' : '#FFFFFF',
      cardSubtle: isDark ? '#17110B' : '#FAF5EB',
      surface: isDark ? '#1C1917' : '#FFFFFF',
      surfaceHover: isDark ? '#2E2318' : '#FDFAF4',

      // Borders (Strictly 1px, no heavy shadows)
      border: isDark ? 'rgba(240, 200, 140, 0.10)' : '#EFE4D2',
      borderSubtle: isDark ? 'rgba(240, 200, 140, 0.06)' : '#F3EBDD',
      borderSolid: isDark ? '#44403C' : '#EFE4D2',

      // Typography Colors matching web styles.css
      // Web Light: --text: #1C1917, --text-2: #44403C, --text-3: #78716C, --text-muted: #A8A29E
      // Web Dark:  --text: #FDFAF4, --text-2: #EFE4D2, --text-3: #A8A29E, --text-muted: #78716C
      text: isDark ? '#FDFAF4' : '#1C1917',
      textSecondary: isDark ? '#EFE4D2' : '#44403C',
      textMuted: isDark ? '#A8A29E' : '#78716C',
      textSubtle: isDark ? '#78716C' : '#8F877E',

      // Form inputs
      inputBg: isDark ? '#17110B' : '#FFFFFF',
      inputBorder: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.12)',

      // Bottom Navigation Tab Bar matching web .tabs
      tabBarBg: isDark ? '#1C1917' : '#FFFFFF',
      tabBarBorder: isDark ? 'rgba(240, 200, 140, 0.10)' : 'rgba(0, 0, 0, 0.08)',
      tabActive: isDark ? '#B36B0B' : '#A8600A',
      tabInactive: isDark ? '#A8A29E' : '#78716C',

      // Business Types dictionary configured for current theme
      biz: {
        gym: {
          accent: isDark ? BIZ_CONFIG.gym.accentDark : BIZ_CONFIG.gym.accentLight,
          soft: isDark ? BIZ_CONFIG.gym.softDark : BIZ_CONFIG.gym.softLight,
          label: BIZ_CONFIG.gym.label,
          desc: BIZ_CONFIG.gym.desc,
          icon: BIZ_CONFIG.gym.icon,
          badge: BIZ_CONFIG.gym.badge,
          gradient: BIZ_CONFIG.gym.gradient,
        },
        mess: {
          accent: isDark ? BIZ_CONFIG.mess.accentDark : BIZ_CONFIG.mess.accentLight,
          soft: isDark ? BIZ_CONFIG.mess.softDark : BIZ_CONFIG.mess.softLight,
          label: BIZ_CONFIG.mess.label,
          desc: BIZ_CONFIG.mess.desc,
          icon: BIZ_CONFIG.mess.icon,
          badge: BIZ_CONFIG.mess.badge,
          gradient: BIZ_CONFIG.mess.gradient,
        },
        tuition: {
          accent: isDark ? BIZ_CONFIG.tuition.accentDark : BIZ_CONFIG.tuition.accentLight,
          soft: isDark ? BIZ_CONFIG.tuition.softDark : BIZ_CONFIG.tuition.softLight,
          label: BIZ_CONFIG.tuition.label,
          desc: BIZ_CONFIG.tuition.desc,
          icon: BIZ_CONFIG.tuition.icon,
          badge: BIZ_CONFIG.tuition.badge,
          gradient: BIZ_CONFIG.tuition.gradient,
        },
        hostel: {
          accent: isDark ? BIZ_CONFIG.hostel.accentDark : BIZ_CONFIG.hostel.accentLight,
          soft: isDark ? BIZ_CONFIG.hostel.softDark : BIZ_CONFIG.hostel.softLight,
          label: BIZ_CONFIG.hostel.label,
          desc: BIZ_CONFIG.hostel.desc,
          icon: BIZ_CONFIG.hostel.icon,
          badge: BIZ_CONFIG.hostel.badge,
          gradient: BIZ_CONFIG.hostel.gradient,
        },
        shop: {
          accent: isDark ? BIZ_CONFIG.shop.accentDark : BIZ_CONFIG.shop.accentLight,
          soft: isDark ? BIZ_CONFIG.shop.softDark : BIZ_CONFIG.shop.softLight,
          label: BIZ_CONFIG.shop.label,
          desc: BIZ_CONFIG.shop.desc,
          icon: BIZ_CONFIG.shop.icon,
          badge: BIZ_CONFIG.shop.badge,
          gradient: BIZ_CONFIG.shop.gradient,
        },
      },
    },
    spacing: {
      xs: 4,
      sm: 8,
      md: 12,
      lg: 16,
      xl: 20,
      xxl: 24,
    },
    // Exact radii matching web styles.css
    radius: {
      input: 6,
      btn: 8,
      sm: 6,
      md: 8,
      card: 12,
      lg: 12,
      xl: 16,
      pill: 9999,
      full: 9999,
    },
  };
};

export const COLORS = getTheme(false).colors;

// A colour mixed into a background: the soft card tints the web makes with color-mix().
// tint('#10B981', 0.08, theme.colors.card) -> a card colour with 8% green in it.
export function tint(hex, amount, base) {
  const parse = (c) => {
    if (c.startsWith('#')) return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const m = c.match(/\d+(\.\d+)?/g) || [255, 255, 255];
    return m.slice(0, 3).map(Number);
  };
  const [r1, g1, b1] = parse(hex);
  const [r2, g2, b2] = parse(base);
  const mix = (a, b) => Math.round(a * amount + b * (1 - amount));
  return `rgb(${mix(r1, r2)}, ${mix(g1, g2)}, ${mix(b1, b2)})`;
}

// the card style for a tinted card: soft background, tinted border
export const tinted = (theme, hex, strength = 1) => ({
  backgroundColor: tint(hex, (theme.isDark ? 0.1 : 0.06) * strength, theme.colors.card),
  borderColor: tint(hex, 0.28, theme.colors.card),
});
