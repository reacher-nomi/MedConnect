/** @type {import('tailwindcss').Config} */

/**
 * MedConnect design system.
 *
 * Colour is NOT defined here — it lives as CSS custom properties in
 * src/index.css and is referenced through `rgb(var(--x) / <alpha-value>)`.
 * That indirection is what makes dark mode work without a single `dark:`
 * prefix in component code: `bg-surface-1` resolves differently per theme,
 * and there is no way to forget a variant.
 *
 * Tailwind v3. src/index.css uses the v3 `@tailwind` directives — do not
 * upgrade to v4 without rewriting that file to `@import "tailwindcss";`.
 */

/** Helper so every colour supports opacity modifiers like `bg-surface-1/80`. */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],

  // Class-based rather than media-based: the user gets an explicit choice,
  // not just whatever their OS is set to. ThemeProvider syncs the class.
  darkMode: 'class',

  theme: {
    extend: {
      colors: {
        accent: {
          50: v('accent-50'), 100: v('accent-100'), 200: v('accent-200'),
          300: v('accent-300'), 400: v('accent-400'), 500: v('accent-500'),
          600: v('accent-600'), 700: v('accent-700'), 800: v('accent-800'),
          900: v('accent-900'),
        },
        surface: {
          0: v('surface-0'), 1: v('surface-1'),
          2: v('surface-2'), 3: v('surface-3'),
        },
        fg: {
          DEFAULT: v('fg-default'),
          default: v('fg-default'),
          muted: v('fg-muted'),
          subtle: v('fg-subtle'),
          'on-accent': v('fg-on-accent'),
        },
        line: {
          DEFAULT: v('border-default'),
          strong: v('border-strong'),
        },
        success: { tint: v('success-tint'), solid: v('success-solid') },
        warning: { tint: v('warning-tint'), solid: v('warning-solid') },
        danger:  { tint: v('danger-tint'),  solid: v('danger-solid')  },
        info:    { tint: v('info-tint'),    solid: v('info-solid')    },
      },

      borderColor:     { DEFAULT: 'rgb(var(--border-default) / <alpha-value>)' },
      backgroundColor: { DEFAULT: 'rgb(var(--surface-1) / <alpha-value>)' },

      // 12–16px per the brief. Controls sit at the lower end so buttons don't
      // read as pills; cards and dialogs at the upper end.
      borderRadius: {
        control: '10px',
        card: '14px',
        panel: '16px',
      },

      // Body is 16px deliberately. 14px body text is the most common
      // accessibility failure in health products, and a meaningful share of
      // patients are older, fatigued, or on medication affecting vision.
      fontSize: {
        caption:  ['0.75rem',   { lineHeight: '1.05rem' }],
        footnote: ['0.8125rem', { lineHeight: '1.2rem'  }],
        body:     ['1rem',      { lineHeight: '1.6rem'  }],
        lead:     ['1.0625rem', { lineHeight: '1.7rem'  }],
        title:    ['1.375rem',  { lineHeight: '1.8rem', letterSpacing: '-0.01em' }],
        display:  ['1.75rem',   { lineHeight: '2.2rem', letterSpacing: '-0.02em' }],
      },

      fontWeight: { normal: '400', medium: '500', semibold: '600' },

      // Soft shadows, not heavy elevation. Two levels only — a third tempts
      // people into stacking depth that means nothing.
      boxShadow: {
        card: '0 1px 2px 0 rgb(0 0 0 / 0.04), 0 1px 3px 0 rgb(0 0 0 / 0.06)',
        raised: '0 2px 4px -1px rgb(0 0 0 / 0.06), 0 4px 12px -2px rgb(0 0 0 / 0.08)',
        overlay: '0 8px 24px -4px rgb(0 0 0 / 0.12), 0 2px 8px -2px rgb(0 0 0 / 0.08)',
      },

      // 150–250ms per the brief. Anything faster reads as a jump; slower
      // starts to feel like the app is thinking when it isn't.
      transitionDuration: { DEFAULT: '180ms', calm: '220ms' },
      transitionTimingFunction: { calm: 'cubic-bezier(0.4, 0, 0.2, 1)' },

      keyframes: {
        'overlay-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        // Dialogs are centred with translate(-50%, -50%). A keyframe that sets
        // `transform` replaces that for its whole run, so the old version made
        // every dialog start with its top-left corner at the screen centre and
        // jump into place after 220 ms. Keep the centring inside the keyframes.
        'content-in': {
          from: { opacity: '0', transform: 'translate(-50%, calc(-50% + 6px)) scale(0.985)' },
          to:   { opacity: '1', transform: 'translate(-50%, -50%) scale(1)' },
        },
        'toast-in': {
          from: { opacity: '0', transform: 'translateY(10px)' },
          to:   { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        'overlay-in': 'overlay-in 180ms cubic-bezier(0.4, 0, 0.2, 1)',
        'content-in': 'content-in 220ms cubic-bezier(0.4, 0, 0.2, 1)',
        'toast-in': 'toast-in 220ms cubic-bezier(0.4, 0, 0.2, 1)',
        shimmer: 'shimmer 1.6s infinite',
      },
    },
  },
  plugins: [],
};
