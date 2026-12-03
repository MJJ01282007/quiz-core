/* =========================================================================
 * util.js — 基础工具（零依赖，纯函数）
 * ========================================================================= */

var VERSION = '1.0.0';
var version = VERSION; // 小写别名，方便 QuizCore.version 这种习惯写法

var LETTERS = 'ABCDEFGHIJKLMNOP';

/** 任意值 -> 去空白字符串 */
function trimStr(v) {
  return String(v == null ? '' : v).trim();
}

/** HTML 转义；null/undefined -> '' */
function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * djb2 -> base36。用于生成稳定 id：
 * 同一道题反复导入 id 不变，刷题记录不会丢。
 */
function hash(str) {
  var h = 5381;
  var s = String(str == null ? '' : str);
  for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** 去空 + 去重，保留首次出现顺序；不碰原型链 */
function uniq(arr) {
  var seen = Object.create(null);
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var v = arr[i];
    if (v == null || v === '') continue;
    if (seen[v]) continue;
    seen[v] = 1;
    out.push(v);
  }
  return out;
}

/** 按优先级取第一个非空字段 */
function pick(obj) {
  for (var i = 1; i < arguments.length; i++) {
    var k = arguments[i];
    if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  return undefined;
}

/** 任何值 -> 数组；null/undefined -> [] */
function asArray(v) {
  if (v == null) return [];
  return Array.isArray(v) ? v.slice() : [v];
}

/** 两个集合是否完全相等（与顺序无关） */
function sameSet(a, b) {
  if (a.length !== b.length) return false;
  var s = Object.create(null);
  for (var i = 0; i < a.length; i++) s[a[i]] = 1;
  for (var j = 0; j < b.length; j++) if (!s[b[j]]) return false;
  return true;
}

/** 答案/选择统一成大写字母数组 */
function normalizeKeys(v) {
  return uniq(asArray(v).map(function (x) {
    return String(x).trim().toUpperCase();
  }).filter(function (x) { return x !== ''; }));
}

/** 选项 key 归一：'a' / 'A.' / 'A、' -> 'A' */
function keyOf(v) {
  var k = String(v == null ? '' : v).toUpperCase().replace(/[^A-H]/g, '');
  return k;
}
