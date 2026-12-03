/* =========================================================================
 * validate.js — 题目规范化 + 题库校验
 *
 * normalizeQuestion(raw) -> { ok, question?, code?, msg? }
 * normalizeBank(list)    -> { questions, errors }
 * validateBank(bank)     -> { ok, total, valid, errors:[{index,code,msg}], questions }
 * ========================================================================= */

var TYPE_SET = { single: 1, multiple: 1, judge: 1 };

var RE_TRUE = /^(对|正确|是|√|T|TRUE|Y|YES)$/i;
var RE_FALSE = /^(错|错误|否|×|X|F|FALSE|N|NO)$/i;
var RE_TRUE_TEXT = /^(正确|对|是|√|T|TRUE)$/i;
var RE_FALSE_TEXT = /^(错误|错|否|×|F|FALSE)$/i;

function fail(code, msg) {
  return { ok: false, code: code, msg: msg };
}

/** 从各种写法里读出选项表 { A: '文本', ... } */
function readOptionMap(raw) {
  var optMap = Object.create(null);
  var optsRaw = pick(raw, 'options', '选项', 'choices', 'opts');

  if (Array.isArray(optsRaw)) {
    optsRaw.forEach(function (o, i) {
      if (o == null) return;
      if (typeof o === 'string') {
        optMap[LETTERS[i]] = o;
        return;
      }
      if (typeof o !== 'object') return;
      var k = keyOf(pick(o, 'key', 'label', 'letter', 'id')) || LETTERS[i];
      var t = pick(o, 'text', 'content', 'value', 'label');
      optMap[k] = t == null ? '' : String(t);
    });
    return optMap;
  }

  if (optsRaw && typeof optsRaw === 'object') {
    Object.keys(optsRaw).forEach(function (k) {
      var kk = keyOf(k);
      if (!kk) return;
      var v = optsRaw[k];
      if (v && typeof v === 'object') {
        optMap[kk] = trimStr(pick(v, 'text', 'content', 'value'));
      } else {
        optMap[kk] = v == null ? '' : String(v);
      }
    });
    return optMap;
  }

  // optionA / option_A / a / A
  LETTERS.split('').forEach(function (L) {
    var v = pick(raw, 'option' + L, 'option_' + L, L.toLowerCase(), L);
    if (v !== undefined) optMap[L] = String(v);
  });
  return optMap;
}

/** 选项解析：{A:'...'} 或 [{key,analysis}] -> {A:'...'} */
function readOptionAnalysis(raw) {
  var rawOa = pick(raw, 'optionAnalysis', '选项解析', 'optionAnalysisMap', 'analysisPerOption');
  var map = Object.create(null);

  if (rawOa && typeof rawOa === 'object' && !Array.isArray(rawOa)) {
    Object.keys(rawOa).forEach(function (k) {
      var kk = keyOf(k);
      var v = rawOa[k];
      if (!kk) return;
      var t = v && typeof v === 'object' ? trimStr(pick(v, 'text', 'analysis', 'content')) : trimStr(v);
      if (t) map[kk] = t;
    });
    return map;
  }

  if (Array.isArray(rawOa)) {
    rawOa.forEach(function (item, i) {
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
  return map;
}

/** 关键词字段归一成 [{term, definition, examPoint, pitfall, extra}] */
function readKeywords(raw) {
  var kwRaw = pick(raw, 'keywords', '关键词', 'knowledgePoints', 'points');
  var list = [];
  asArray(kwRaw).forEach(function (k) {
    if (k == null) return;
    if (typeof k === 'string') {
      var t = k.trim();
      if (t) list.push({ term: t, definition: '', examPoint: '', pitfall: '', extra: '' });
      return;
    }
    if (typeof k !== 'object') return;
    var term = trimStr(pick(k, 'term', 'word', 'name', '关键词', 'title'));
    if (!term) return;
    list.push({
      term: term,
      definition: trimStr(pick(k, 'definition', '释义', 'desc', 'meaning')),
      examPoint: trimStr(pick(k, 'examPoint', '考点', 'point')),
      pitfall: trimStr(pick(k, 'pitfall', '易错点', 'trap', 'warning')),
      extra: trimStr(pick(k, 'extra', '拓展', 'extension', 'more'))
    });
  });

  var seen = Object.create(null);
  list = list.filter(function (k) {
    if (seen[k.term]) return false;
    seen[k.term] = 1;
    return true;
  });
  // 长词优先，避免短词抢长词的匹配位
  list.sort(function (a, b) { return b.term.length - a.term.length; });
  return list;
}

/**
 * 把任意来源的一条数据规范化为标准题目对象。
 * 兼容：stem/题干/question/title；options 数组 / {A:'..'} / optionA..optionH；
 *      answer 支持 'A' / 'ABC' / 'A、B、C' / ['A','B'] / 对 / 错 / √ / ×
 */
function normalizeQuestion(raw, index) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fail('NOT_OBJECT', '不是对象');
  }

  var stem = trimStr(pick(raw, 'stem', '题干', 'question', 'title', 'content', 'body'));
  if (!stem) return fail('MISSING_STEM', '缺少题干');

  var optMap = readOptionMap(raw);
  var options = Object.keys(optMap).sort().filter(function (k) {
    return trimStr(optMap[k]) !== '';
  }).map(function (k) {
    return { key: k, text: trimStr(optMap[k]) };
  });

  var ansRaw = pick(raw, 'answer', '答案', 'correct', 'standardAnswer', 'key');
  var answer = [];
  if (Array.isArray(ansRaw)) {
    answer = ansRaw.map(function (x) { return String(x).trim().toUpperCase(); });
  } else if (ansRaw != null) {
    var s = String(ansRaw).toUpperCase();
    if (/^[A-H][A-H\s,、/;；]*$/.test(s)) answer = s.replace(/[^A-H]/g, '').split('');
    else answer = [s];
  }
  answer = uniq(answer);

  // 判断题自适应：答案为 对/错/√/× 时落到「正确 / 错误」选项上
  var judgeHint = false;
  if (answer.length === 1) {
    var a0 = answer[0];
    var isTrue = RE_TRUE.test(a0);
    var isFalse = RE_FALSE.test(a0);
    if (isTrue || isFalse) {
      judgeHint = true;
      if (options.length === 0) {
        options = [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }];
        answer = [isTrue ? 'A' : 'B'];
      } else {
        var wantKey = null;
        for (var oi = 0; oi < options.length; oi++) {
          var ot = trimStr(options[oi].text);
          if (isTrue && RE_TRUE_TEXT.test(ot)) { wantKey = options[oi].key; break; }
          if (isFalse && RE_FALSE_TEXT.test(ot)) { wantKey = options[oi].key; break; }
        }
        if (wantKey) answer = [wantKey];
      }
    }
  }

  if (options.length < 2) return fail('TOO_FEW_OPTIONS', '选项不足两个');
  if (answer.length === 0) return fail('MISSING_ANSWER', '缺少答案');

  var keys = options.map(function (o) { return o.key; });
  answer = answer.filter(function (a) { return keys.indexOf(a) !== -1; });
  if (answer.length === 0) return fail('ANSWER_OUT_OF_RANGE', '答案不在选项范围内');

  // 题型
  var typeRaw = String(pick(raw, 'type', '题型') || '').toLowerCase().trim();
  var type;
  if (TYPE_SET[typeRaw]) {
    type = typeRaw;
  } else if (answer.length > 1) {
    type = 'multiple';
  } else if (judgeHint) {
    type = 'judge';
  } else if (options.length === 2 &&
      RE_TRUE_TEXT.test(options[0].text) && RE_FALSE_TEXT.test(options[1].text)) {
    type = 'judge';
  } else {
    type = 'single';
  }
  // 自洽：标单选却给了多个答案，按多选处理
  if (type === 'single' && answer.length > 1) type = 'multiple';

  var id = trimStr(pick(raw, 'id')) ||
    'q' + hash(stem + '|' + options.map(function (o) { return o.key + o.text; }).join('|'));

  return {
    ok: true,
    question: {
      id: id,
      type: type,
      stem: stem,
      options: options,
      answer: answer,
      analysis: trimStr(pick(raw, 'analysis', '解析', 'explain', 'explanation', '整题解析')),
      optionAnalysis: readOptionAnalysis(raw),
      keywords: readKeywords(raw),
      tags: asArray(pick(raw, 'tags', '标签')).map(String).filter(Boolean),
      category: trimStr(pick(raw, 'category', '分类', 'chapter', '章节')),
      difficulty: Number(pick(raw, 'difficulty', '难度') || 0) || 0,
      index: index == null ? -1 : index
    }
  };
}

/**
 * 批量规范化 + 按 id 去重。
 * 返回 { questions, errors }，errors 为人类可读字符串。
 */
function normalizeBank(list) {
  var out = [];
  var errors = [];
  var seen = Object.create(null);

  asArray(list).forEach(function (raw, i) {
    var r = normalizeQuestion(raw, i);
    if (!r.ok) {
      errors.push('第 ' + (i + 1) + ' 条：' + r.msg);
      return;
    }
    if (seen[r.question.id]) return; // 同 id 视为重复题
    seen[r.question.id] = 1;
    out.push(r.question);
  });

  return { questions: out, errors: errors };
}

/**
 * 题库校验。bank 可以是数组，也可以是 { questions: [...] } 或 { bank: [...] }。
 * 返回 { ok, total, valid, errors: [{ index, code, msg }], questions }
 *
 * code 取值：
 *   NOT_OBJECT / MISSING_STEM / TOO_FEW_OPTIONS / MISSING_ANSWER /
 *   ANSWER_OUT_OF_RANGE / BAD_TYPE / TYPE_MISMATCH / DUPLICATE_ID
 */
function validateBank(bank) {
  var list;
  if (Array.isArray(bank)) list = bank;
  else if (bank && typeof bank === 'object') {
    if (Array.isArray(bank.questions)) list = bank.questions;
    else if (Array.isArray(bank.bank)) list = bank.bank;
    else if (Array.isArray(bank.items)) list = bank.items;
    else list = [];
  } else list = [];

  var errors = [];
  var questions = [];
  var seenId = Object.create(null);

  list.forEach(function (raw, i) {
    var r = normalizeQuestion(raw, i);
    if (!r.ok) {
      errors.push({ index: i, code: r.code, msg: r.msg });
      return;
    }
    var q = r.question;

    if (raw && typeof raw === 'object') {
      var typeRaw = String(pick(raw, 'type', '题型') || '').toLowerCase().trim();
      if (typeRaw && !TYPE_SET[typeRaw]) {
        errors.push({
          index: i,
          code: 'BAD_TYPE',
          msg: '题型 "' + typeRaw + '" 不合法（只允许 single / multiple / judge）'
        });
        return;
      }
      if (typeRaw === 'single' && q.answer.length > 1) {
        errors.push({
          index: i,
          code: 'TYPE_MISMATCH',
          msg: '题型为 single，但答案有 ' + q.answer.length + ' 个（' + q.answer.join('') + '）'
        });
        return;
      }
      if (typeRaw === 'judge' && q.answer.length > 1) {
        errors.push({
          index: i,
          code: 'TYPE_MISMATCH',
          msg: '题型为 judge，但答案有 ' + q.answer.length + ' 个（' + q.answer.join('') + '）'
        });
        return;
      }
    }

    if (seenId[q.id]) {
      errors.push({
        index: i,
        code: 'DUPLICATE_ID',
        msg: '重复 id "' + q.id + '"（首次出现在第 ' + seenId[q.id] + ' 条）'
      });
      return;
    }
    seenId[q.id] = i + 1;
    questions.push(q);
  });

  return {
    ok: errors.length === 0,
    total: list.length,
    valid: questions.length,
    errors: errors,
    questions: questions
  };
}
