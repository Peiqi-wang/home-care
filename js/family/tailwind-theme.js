/* 家屬端｜Tailwind 顏色與字型設定
 *
 * 家屬頁用比較溫暖的米色、棕色系，和護理師端／培雅端的藍色系分開。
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
      colors: {
        honey:  { 50:'#F4FAFE', 100:'#E6F3FB', 200:'#CCE3F3', 300:'#A9CDE8', 400:'#7FB2DA', 500:'#5C97CB', 600:'#3B7CA8', 700:'#2E6389' },
        walnut: { 50:'#F7F5F2', 100:'#EDE8E1', 200:'#DAD1C4', 300:'#C1B4A0', 400:'#A08E76', 500:'#83705A', 600:'#6B5A47', 700:'#544636', 800:'#3D3226', 900:'#2A2219' },
        plum:   { 50:'#FBF6FA', 100:'#F3E4EF', 200:'#E5C4DC', 300:'#CE96BF', 400:'#B269A2', 500:'#96477F', 600:'#7A3468', 700:'#5F2751', 900:'#3B1832', 950:'#2A1123' }
      },
      fontFamily: { sans: ['Noto Sans TC', 'sans-serif'], display: ['Noto Serif TC', 'serif'] }
    }
  }
};
