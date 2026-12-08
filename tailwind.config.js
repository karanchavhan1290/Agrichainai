/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'agrismart': {
          bg: '#08120B',
          card: '#0F1D14',
          cardHover: '#14271B',
          border: '#1A3322',
          borderLight: '#264A32',
          primary: '#22C55E',
          accent: '#4ADE80',
          text: '#F1F5F9',
          muted: '#94A3B8',
          subtle: '#64748B'
        },
        'agri-bg': '#08120B',
        'agri-surface': '#0F1D14',
        'agri-border': '#1A3322',
        'agri-text': '#F1F5F9',
        'agri-muted': '#94A3B8',
        'agri-green': '#22C55E',
        'agri-amber': '#F59E0B',
        'agri-red': '#EF4444',
        'agri-blue': '#3B82F6',
        'agri-mono-bg': '#0B160E'
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
        serif: ['Newsreader', 'Georgia', 'serif'],
      },
      borderRadius: {
        DEFAULT: '12px',
        md: '12px',
        lg: '16px',
        xl: '20px',
        '2xl': '24px'
      },
      boxShadow: {
        sm: '0 1px 3px 0 rgba(0, 0, 0, 0.4)',
        DEFAULT: '0 4px 20px 0 rgba(0, 0, 0, 0.5)',
        glow: '0 0 25px -5px rgba(34, 197, 94, 0.15)',
      }
    },
  },
  plugins: [],
}
