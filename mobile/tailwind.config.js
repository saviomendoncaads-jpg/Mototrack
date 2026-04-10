/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        brand: {
          50:  '#e3f2fd',
          100: '#bbdefb',
          500: '#2979c4',
          600: '#1e6eb5',
          900: '#1a3a5c',
        },
      },
    },
  },
  plugins: [],
}
