import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
    "./lib/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#F0FAFB',
          100: '#E0F4F7',
          200: '#C2EAF0',
          300: '#95DCE6',
          400: '#5EC6D6',
          500: '#00A8B5',
          600: '#00929E',
          700: '#007580',
          800: '#065F68',
          900: '#0A4E56',
        },
        relax: {
          bg: '#EAF8FA',
          card: '#FFFFFF',
          sidebar: '#FFFFFF',
          subtle: '#F2FBFD',
          border: '#D8F1F5',
        },
      },
    },
  },
  plugins: [],
};

export default config;

