/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#170D19',
        side: '#210F20',
        card: '#38253E',
        raised: '#2C1A31',
        player: '#30232F',
        accent: '#FF941F',
        gold: '#FFC580',
        mist: '#B7A7BB',
        lavender: '#675369',
        paper: '#F8F3F7',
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
