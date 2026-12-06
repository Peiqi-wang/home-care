/* 共用｜Tailwind 顏色與字型設定
 *
 * 護理師端、培雅端共用同一組顏色：
 *   honey  淺霧藍（主色）、plum 靛藍紫（培雅／AI 相關）、walnut 霧藍灰（文字和邊框）。
 * 一定要放在 Tailwind 的 <script> 後面載入。家屬端用的是另一組暖色，寫在 js/family/tailwind-theme.js。
 */

tailwind.config = {
  theme: {
    extend: {
      // 字級：全部乘上 --fs（右上角「字級」按鈕會改），所以一個地方調整就能全站放大
      fontSize: {
        xs:   ['calc(0.875rem * var(--fs, 1))', { lineHeight: '1.45' }],
        sm:   ['calc(1rem * var(--fs, 1))', { lineHeight: '1.5' }],
        base: ['calc(1.0625rem * var(--fs, 1))', { lineHeight: '1.6' }],
        lg:   ['calc(1.1875rem * var(--fs, 1))', { lineHeight: '1.5' }],
        xl:   ['calc(1.375rem * var(--fs, 1))', { lineHeight: '1.4' }],
        '2xl': ['calc(1.625rem * var(--fs, 1))', { lineHeight: '1.3' }],
        '3xl': ['calc(2rem * var(--fs, 1))', { lineHeight: '1.2' }],
        '4xl': ['calc(2.5rem * var(--fs, 1))', { lineHeight: '1.1' }],
      },
      fontFamily: {
        sans: ['"Noto Sans TC"', 'sans-serif'],
        serif: ['"Noto Serif TC"', 'serif'],
      },
      colors: {
        /* 石墨藍 — 主色，低飽和的沉穩藍 */
        honey: { 50: '#F4FAFE', 100: '#E6F3FB', 200: '#CBE6F5', 300: '#A3D0EA', 400: '#72B2DA', 500: '#4F96C4', 600: '#3B7CA8', 700: '#2F6488', 800: '#264E6B', 900: '#1C3B50' },
        /* 靛藍紫 — AI／培雅專屬語氣色（培雅端主色） */
        plum: { 50: '#F4F5FC', 100: '#E5E7F7', 200: '#C9CDEE', 300: '#A7AEE0', 400: '#8189CE', 500: '#5F67B8', 600: '#4C529E', 700: '#3D4280', 800: '#2E3266', 950: '#1D1F3D' },
        /* 霧藍灰 — 中性文字／邊框色 */
        walnut: { 50: '#F5F9FC', 100: '#E5EFF7', 200: '#CCDFEF', 300: '#9FBDD9', 400: '#7793B0', 500: '#5D7A99', 600: '#46617F', 700: '#374E64', 800: '#293848', 900: '#1A232E' },
        peiyaGray: '#7C93AC',
      }
    }
  }
}
