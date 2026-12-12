/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#000000',
        side: '#0B0810',
        card: '#120E18',
        raised: '#1B1524',
        player: '#140F1A',
        hero: '#1E1122',
        accent: '#FF2E93',
        gold: '#FF7BC0',
        mist: '#CECECE',
        lavender: '#3A2842',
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
