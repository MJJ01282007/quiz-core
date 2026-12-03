/* =========================================================================
 * analysis.js — 解析归一：整题解析 + 每选项解析
 *
 * splitAnalysis(q) -> { whole, perOption:[{key,text,analysis}], hasWhole, hasPerOption }
 * ========================================================================= */

/**
 * 把 analysis 与 optionAnalysis 归一成「整题 + 每选项」两段。
 * 兼容 optionAnalysis 写成 {A:'..'} / {a:'..'} / [{key,analysis}] / ['A的解析', ...]。
 *
 * @param {object} q 题目对象（原始或规范化后的都行）
 * @returns {{whole:string, perOption:Array<{key:string,text:string,analysis:string}>,
 *            hasWhole:boolean, hasPerOption:boolean}}
 */
function splitAnalysis(q) {
  var src = q || {};

  var whole = trimStr(pick(src, 'analysis', '解析', 'explain', 'explanation', '整题解析'));

  var rawMap = pick(src, 'optionAnalysis', '选项解析', 'optionAnalysisMap', 'analysisPerOption');
  var map = Object.create(null);

  if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
    Object.keys(rawMap).forEach(function (k) {
      var kk = keyOf(k);
      if (!kk) return;
      var v = rawMap[k];
      var t = v && typeof v === 'object'
        ? trimStr(pick(v, 'analysis', 'text', 'content', 'reason'))
        : trimStr(v);
      if (t) map[kk] = t;
    });
  } else if (Array.isArray(rawMap)) {
    rawMap.forEach(function (item, i) {
      if (item == null) return;
      if (typeof item === 'string') {
        var t0 = trimStr(item);
        if (t0) map[LETTERS[i]] = t0;
        return;
      }
      if (typeof item !== 'object') return;
      var k = keyOf(pick(item, 'key', 'letter', 'option')) || LETTERS[i];
      var t = trimStr(pick(item, 'analysis', 'text', 'content', 'reason'));
      if (k && t) map[k] = t;
    });
  }

  var options = Array.isArray(src.options) ? src.options : [];
  var textOf = Object.create(null);
  var keys = [];
  options.forEach(function (o) {
    if (!o) return;
    var k = keyOf(o.key || o.label);
    if (!k) return;
    textOf[k] = trimStr(o.text != null ? o.text : o.content);
    keys.push(k);
  });
  // 只写在 optionAnalysis 里、选项表里没有的 key 也补上
  Object.keys(map).forEach(function (k) {
    if (keys.indexOf(k) === -1) keys.push(k);
  });
  keys.sort();

  var perOption = keys.map(function (k) {
    return { key: k, text: textOf[k] || '', analysis: map[k] || '' };
  });

  return {
    whole: whole,
    perOption: perOption,
    hasWhole: whole !== '',
    hasPerOption: perOption.some(function (o) { return o.analysis !== ''; })
  };
}
