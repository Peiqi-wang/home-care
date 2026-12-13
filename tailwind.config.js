// 護理師頁、培雅頁的 Tailwind 設定：顏色、字型直接讀 js/shared/tailwind-theme.js，只有一份
const fs = require('fs');
const tailwind = {};
eval(fs.readFileSync(__dirname + '/js/shared/tailwind-theme.js', 'utf8'));
module.exports = Object.assign({
  content: ['./nurse.html', './peiya.html', './js/nurse/**/*.js', './js/peiya/**/*.js', './js/shared/**/*.js']
}, tailwind.config);
