/* =========================================================================
 * stats.js — 答题统计（正确率 / 按章节 / 按题型 / 错题排序）
 *
 * stats(records) -> {
 *   total, answered, correct, wrong, accuracy,
 *   byType: {single, multiple, judge, other},
 *   byCategory: [{category, total, correct, wrong, accuracy}],
 *   wrongList: [{id, stem, category, type, count, picked, answer}]
 * }
 * ========================================================================= */

function emptyBucket() {
  return { total: 0, correct: 0, wrong: 0, accuracy: 0 };
}

function finishBucket(b) {
  b.wrong = b.total - b.correct;
  b.accuracy = b.total ? b.correct / b.total : 0;
  return b;
}

function normalizeType(t) {
  var s = String(t || '').toLowerCase().trim();
  if (s === 'single' || s === 'multiple' || s === 'judge') return s;
  return 'other';
}

/**
 * 统计答题记录。
 *
 * 每条记录支持这些写法（字段越全统计越细）：
 *   { id, stem, type, category, correct: true|false, picked: 'A'|['A','C'] }
 *   { question: <规范题对象>, picked }
 *   { question: <规范题对象>, correct }
 *
 * @param {Array} records
 * @returns {object}
 */
function stats(records) {
  var list = asArray(records);

  var total = 0;
  var correct = 0;
  var byType = { single: emptyBucket(), multiple: emptyBucket(), judge: emptyBucket(), other: emptyBucket() };
  var catMap = Object.create(null);
  var wrongMap = Object.create(null);

  list.forEach(function (rec) {
    if (!rec || typeof rec !== 'object') return;

    var q = rec.question || rec.q || null;
    var type = normalizeType(rec.type || (q && q.type));
    var category = trimStr(rec.category || (q && q.category)) || '未分类';
    var id = String(rec.id || (q && q.id) || '');
    var stem = trimStr(rec.stem || (q && q.stem));

    var answerRaw = rec.answer != null ? rec.answer : (q && q.answer);
    var pickedRaw = rec.picked != null ? rec.picked : rec.selected;

    var ok;
    if (typeof rec.correct === 'boolean') ok = rec.correct;
    else if (answerRaw != null) {
      ok = sameSet(normalizeKeys(pickedRaw), normalizeKeys(answerRaw));
    } else {
      ok = false;
    }

    total++;
    if (ok) correct++;

    var bt = byType[type];
    bt.total++;
    if (ok) bt.correct++;

    if (!catMap[category]) catMap[category] = emptyBucket();
    catMap[category].total++;
    if (ok) catMap[category].correct++;

    if (!ok) {
      var key = id || stem || ('#' + total);
      if (!wrongMap[key]) {
        wrongMap[key] = {
          id: id,
          stem: stem,
          category: category,
          type: type,
          count: 0,
          picked: [],
          answer: normalizeKeys(answerRaw)
        };
      }
      wrongMap[key].count++;
      var p = normalizeKeys(pickedRaw);
      if (p.length) wrongMap[key].picked = p;
    }
  });

  ['single', 'multiple', 'judge', 'other'].forEach(function (k) { finishBucket(byType[k]); });

  var byCategory = Object.keys(catMap).map(function (c) {
    var b = finishBucket(catMap[c]);
    b.category = c;
    return b;
  }).sort(function (a, b) {
    if (b.total !== a.total) return b.total - a.total;
    return a.category < b.category ? -1 : 1;
  });

  var wrongList = Object.keys(wrongMap).map(function (k) { return wrongMap[k]; })
    .sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return a.id < b.id ? -1 : 1;
    });

  return {
    total: total,
    answered: total,
    correct: correct,
    wrong: total - correct,
    accuracy: total ? correct / total : 0,
    byType: byType,
    byCategory: byCategory,
    wrongList: wrongList
  };
}
