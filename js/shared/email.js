// 把打進來的 Email 整理好：只打 @ 前面當作 Gmail，打完整的照用，常見手誤自動修掉
function tidyEmail(raw) {
  let v = String(raw || "").replace(/[\s　]+/g, "").replace(/＠/g, "@").replace(/。/g, ".").toLowerCase();
  if (!v) return "";
  if (!v.includes("@")) return v + "@gmail.com";
  v = v.replace(/@+/g, "@").replace(/\.+$/, "").replace(/(@gmail\.com)+$/, "@gmail.com");
  if (v.endsWith("@")) return v + "gmail.com";
  // 打成 @gmail、@gmail.con、@gmial.com、@gmail.com.com 這類，都當作 @gmail.com
  return v.replace(/@(gmail|gmial|gamil|gmai|gnail)(\.(com?|con|cmo|om))*$/, "@gmail.com");
}
