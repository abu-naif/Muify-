/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: 'rgb(var(--canvas) / <alpha-value>)',
        side: 'rgb(var(--chrome) / <alpha-value>)',
        card: 'rgb(var(--surface) / <alpha-value>)',
        raised: 'rgb(var(--raised) / <alpha-value>)',
        player: 'rgb(var(--player) / <alpha-value>)',
        hero: 'rgb(var(--raised) / <alpha-value>)',
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)',
        gold: 'rgb(var(--highlight-rgb) / <alpha-value>)',
        mist: 'rgb(var(--muted-rgb) / <alpha-value>)',
        lavender: 'rgb(var(--secondary-text) / <alpha-value>)',
        paper: '#FFFFFF',
      },
      fontFamily: {
        sans: ['Outfit', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        lift: '0 18px 40px rgba(0, 0, 0, 0.28)',
      },
    },
  },
  plugins: [],
}
