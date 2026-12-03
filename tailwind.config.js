/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f0f9f4',
          100: '#dcf1e4',
          200: '#bbe3cd',
          300: '#8ccfaa',
          400: '#57b281',
          500: '#329663',
          600: '#237a4e',
          700: '#1d6140',
          800: '#194e36',
          900: '#14402d',
          950: '#09241a',
        },
        ink: {
          50: '#f6f7f8',
          100: '#eceef1',
          200: '#d4d9e0',
          300: '#aab3c1',
          400: '#7a8799',
          500: '#58657a',
          600: '#414e61',
          700: '#2f3a4b',
          800: '#1f2836',
          900: '#131a26',
          950: '#0b101a',
        },
        coral: {
          50: '#fff5f2',
          100: '#ffe8e1',
          200: '#fecfbc',
          300: '#fca98b',
          400: '#f67554',
          500: '#ee4a2b',
          600: '#dc361b',
          700: '#b72715',
        },
        amber2: {
          100: '#fef3c7',
          400: '#fbbf24',
          500: '#f59e0b',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
