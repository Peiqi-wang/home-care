// 家屬頁的 Tailwind 設定：顏色、字型讀 js/family/tailwind-theme.js
const fs = require('fs');
const tailwind = {};
eval(fs.readFileSync(__dirname + '/js/family/tailwind-theme.js', 'utf8'));
module.exports = Object.assign({
  content: ['./family.html', './js/family/**/*.js', './js/shared/**/*.js']
}, tailwind.config);
