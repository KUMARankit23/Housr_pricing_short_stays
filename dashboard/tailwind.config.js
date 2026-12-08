/** Maps Tailwind utilities to the semantic CSS variables in tokens.css.
 *  Theme switching then needs zero `dark:` variants in components.
 *  Use `bg-surface-1 text-ink-primary border-line`, never raw colors. */
const v = (name) => `var(--${name})`;

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    screens: { sm: '640px', md: '768px', lg: '1024px', xl: '1280px', '2xl': '1440px' },
    extend: {
      colors: {
        canvas: v('bg-canvas'),
        surface: {
          1: v('bg-surface-1'), 2: v('bg-surface-2'), 3: v('bg-surface-3'),
          hover: v('bg-hover'), active: v('bg-active'),
          selected: v('bg-selected'), header: v('bg-table-header'), input: v('bg-input'),
        },
        ink: {
          primary: v('text-primary'), secondary: v('text-secondary'),
          muted: v('text-muted'), disabled: v('text-disabled'),
          onAction: v('text-on-action'), onSelected: v('text-on-selected'),
        },
        line: {
          subtle: v('border-subtle'), DEFAULT: v('border-default'),
          control: v('border-control'), strong: v('border-strong'),
        },
        brand: { DEFAULT: v('action-bg'), hover: v('action-bg-hover'), active: v('action-bg-active'), text: v('action-text') },
        focus: v('focus-ring'),
        success: { fg: v('success-fg'), bg: v('success-bg'), border: v('success-border') },
        warning: { fg: v('warning-fg'), bg: v('warning-bg'), border: v('warning-border') },
        danger:  { fg: v('danger-fg'),  bg: v('danger-bg'),  border: v('danger-border'), btn: v('danger-btn-bg') },
        info:    { fg: v('info-fg'),    bg: v('info-bg'),    border: v('info-border') },
        neutral: { fg: v('neutral-fg'), bg: v('neutral-bg'), border: v('neutral-border') },
        chart: { 1: v('chart-1'), 2: v('chart-2'), 3: v('chart-3'), 4: v('chart-4'), 5: v('chart-5'), 6: v('chart-6'), 7: v('chart-7') },
        /* LEGACY ALIASES: Keep unmigrated screens working during transition */
        'surface-panel': v('bg-surface-1'),
        'surface-muted': v('bg-hover'),
        'surface-base': v('bg-canvas'),
        'brand-subtle': v('bg-selected'),
        'semantic-success': v('success-fg'),
        'semantic-warning': v('warning-fg'),
        'semantic-danger': v('danger-fg'),
        'semantic-info': v('info-fg'),
      },
      fontFamily: { sans: v('font-sans').split(','), mono: v('font-mono').split(',') },
      fontSize: {
        xs:   ['12px', '16px'], sm: ['13px', '18px'], base: ['14px', '20px'],
        md:   ['16px', '24px'], lg: ['20px', '28px'], xl: ['24px', '32px'], kpi: ['30px', '36px'],
      },
      borderRadius: { sm: v('radius-sm'), md: v('radius-md'), lg: v('radius-lg') },
      boxShadow: { sm: v('shadow-sm'), md: v('shadow-md'), lg: v('shadow-lg') },
      zIndex: { sticky: '100', dropdown: '200', drawer: '300', modal: '400', toast: '500', tooltip: '600' },
      transitionDuration: { instant: '80ms', fast: '120ms', base: '180ms', slow: '250ms' },
      transitionTimingFunction: { out: 'cubic-bezier(.2,.8,.2,1)' },
      spacing: { header: v('header-h'), sidebar: v('sidebar-w'), 'sidebar-sm': v('sidebar-w-collapsed') },
      maxWidth: { content: v('content-max') },
      minHeight: { touch: v('touch-min') },
    },
  },
  plugins: [],
};
