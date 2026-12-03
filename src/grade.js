/* =========================================================================
 * grade.js — 判题（single / multiple / judge 统一处理）
 *
 * grade(question, selected) -> { correct, answer, picked, type }
 * ========================================================================= */

/**
 * 判一道题。
 * @param {object} question 规范题对象（normalizeQuestion 的产物），
 *                          只需 `answer` 字段即可工作，类型可选。
 * @param {string|string[]} selected 用户选择，'A' / ['A','C'] / ['a','c'] 均可。
 * @returns {{correct:boolean, answer:string[], picked:string[], type:string}}
 */
function grade(question, selected) {
  var q = question || {};
  var answerRaw = q.answer != null ? q.answer : pick(q, '答案', 'correct', 'standardAnswer');
  var answer = normalizeKeys(answerRaw);
  var picked = normalizeKeys(selected);

  var type = String(q.type || '').toLowerCase().trim();
  if (!type) type = answer.length > 1 ? 'multiple' : 'single';

  return {
    correct: answer.length > 0 && sameSet(picked, answer),
    answer: answer,
    picked: picked,
    type: type
  };
}

/**
 * 判分时给 UI 用的辅助：返回每个选项的状态。
 * 'correct'（正确答案） / 'picked-wrong' / 'missed' / ''（未涉及）
 */
function markOptions(question, selected) {
  var res = grade(question, selected);
  var pickedMap = Object.create(null);
  res.picked.forEach(function (k) { pickedMap[k] = 1; });
  var ansMap = Object.create(null);
  res.answer.forEach(function (k) { ansMap[k] = 1; });

  var out = {};
  var options = (question && question.options) || [];
  options.forEach(function (o) {
    if (ansMap[o.key] && pickedMap[o.key]) out[o.key] = 'correct';
    else if (pickedMap[o.key]) out[o.key] = 'picked-wrong';
    else if (ansMap[o.key]) out[o.key] = 'missed';
    else out[o.key] = '';
  });
  return out;
}
