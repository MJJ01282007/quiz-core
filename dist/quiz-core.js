/*!
 * quiz-core v1.0.0 — 零依赖题库引擎内核
 * 题库校验 / 判题 / 解析拆分 / 关键词抽取 / 答题统计
 * 浏览器 <script> 全局 QuizCore · CommonJS require · ESM import
 * MIT License · Copyright (c) 2026 MJJ01282007
 * 本文件由 tools/build.js 从 src/ 生成，请勿直接编辑。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else if (typeof define === 'function' && define.amd) define([], factory);
  else root.QuizCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ===== src/util.js ===== */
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

  /* ===== src/validate.js ===== */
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

  /* ===== src/analysis.js ===== */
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

  /* ===== src/keywords.js ===== */
  /* =========================================================================
   * keywords.js — 关键词抽取 + 按关键词分词（用于高亮）
   *
   * keywords(q, opts)               -> string[]   从题干 + 解析里抽关键词
   * tokenizeByKeywords(text, terms) -> [{type,text,term?}]  切成文本/关键词片段
   * renderKeywordHtml(text, terms)  -> string     带 <span class="kw"> 的 HTML
   * ========================================================================= */

  /* 句读切分（保留中英文与数字，其余都是分隔符） */
  var RE_SPLIT = /[^\u4e00-\u9fa5A-Za-z0-9]+/;

  /* 语法虚词：出现在词首/词尾时切掉（不是词就切，保留实词） */
  var CUT_CHARS = '的了着过是在和与及或对为以于就都也而其之把被从到等将很更最又还只但且则即仍再后前里外';
  var CUT_MAP = Object.create(null);
  CUT_CHARS.split('').forEach(function (c) { CUT_MAP[c] = 1; });

  /* 高频无信息词：整词命中就丢 */
  var STOPWORDS = ('我们 你们 他们 她们 它们 自己 大家 什么 怎么 怎样 为什么 因为 所以 但是 可是 '
    + '如果 那么 这样 那样 这个 那个 这些 那些 一个 一种 一些 可以 能够 应该 必须 已经 正在 '
    + '进行 通过 由于 关于 对于 根据 按照 以及 或者 而且 并且 不是 没有 就是 还是 也是 只是 '
    + '这种 那种 其中 以下 以上 下列 如下 上面 下面 主要 一般 通常 往往 可能 需要 表示 属于 '
    + '包括 具有 产生 作用 特点 影响 选项 正确 错误 得到 下列 关于 以及 上述 下面 上面 之后 之前').split(/\s+/);
  var STOP_MAP = Object.create(null);
  STOPWORDS.forEach(function (w) { if (w) STOP_MAP[w] = 1; });

  /* 次级切分点：只在一个块长到不像关键词时才用（"同种均匀介质中沿直线传播" -> 中） */
  var WEAK_CHARS = '中上下内外前后时里能会使让';
  var WEAK_MAP = Object.create(null);
  WEAK_CHARS.split('').forEach(function (c) { WEAK_MAP[c] = 1; });

  /* 词首废话：剥掉之后剩下的才是词（只剥词首，不剥词尾，避免"呼吸作用"变"呼吸"） */
  var LEAD_WORDS = ('下列 以下 如下 上述 上面 下面 这种 那种 这些 那些 这个 那个 一个 一种 一些 '
    + '我们 你们 他们 她们 它们 自己 什么 怎么 可以 能够 应该 必须 已经 正在 进行 通过 由于 '
    + '关于 对于 根据 按照 以及 或者 而且 并且 不是 没有 就是 还是 也是 只是 其中 主要 一般 '
    + '通常 往往 可能 需要 表示 属于 包括 具有 产生 作用 特点 影响 选项 正确 错误 得到 任意 '
    + '所有 每个 本题 题干 所谓 因此 所以 但是 然而 如果 即使 虽然 此外 另外 同时 目前 现在').split(/\s+/)
    .filter(Boolean)
    .sort(function (a, b) { return b.length - a.length; });

  /* 英文停用词 */
  var EN_STOP = ('the and for with that this from are was were not but you all can has have its our out '
    + 'use when which will into than then they their there what how why who whom whose any some such').split(/\s+/);
  var EN_STOP_MAP = Object.create(null);
  EN_STOP.forEach(function (w) { EN_STOP_MAP[w] = 1; });

  function isStopChar(c) {
    return CUT_MAP[c] === 1;
  }

  /**
   * 按给定切割字符集把一段中文切成若干块，丢掉 1 字碎块。
   */
  function splitByChars(s, cutMap) {
    var out = [];
    var buf = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      // 首尾字符不当切点，否则「中国」会被切成「国」
      if (cutMap[c] && i > 0 && i < s.length - 1) {
        if (buf.length >= 2) out.push(buf);
        buf = '';
      } else {
        buf += c;
      }
    }
    if (buf.length >= 2) out.push(buf);
    return out;
  }

  /** 剥掉词首废话，最多剥 3 层 */
  function stripLead(s) {
    for (var k = 0; k < 3; k++) {
      var hit = null;
      for (var i = 0; i < LEAD_WORDS.length; i++) {
        var w = LEAD_WORDS[i];
        if (s.length > w.length && s.indexOf(w) === 0) { hit = w; break; }
      }
      if (!hit) break;
      s = s.slice(hit.length);
    }
    return s;
  }

  function acceptChunk(raw, out, maxLen) {
    var p = stripLead(raw);
    if (p.length < 2 || p.length > maxLen) return;
    if (STOP_MAP[p]) return;
    if (/^[0-9]+$/.test(p)) return;
    out.push(p);
  }

  /**
   * 取一批短句（按标点切开），先按虚词切块；
   * 块太长（不像一个词）再按次级切分点切一次，仍然太长的直接丢。
   * "钢铁淬火后得到的主要组织" -> ["钢铁淬火", "组织"]
   */
  function chunkClause(clause, out, maxLen) {
    var s = clause;
    var guard = 0;
    while (s.length && CUT_MAP[s.charAt(0)] && guard++ < 32) s = s.slice(1);
    guard = 0;
    while (s.length && CUT_MAP[s.charAt(s.length - 1)] && guard++ < 32) s = s.slice(0, -1);
    if (!s) return;

    var parts = splitByChars(s, CUT_MAP);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.length <= maxLen) {
        acceptChunk(p, out, maxLen);
        continue;
      }
      var sub = splitByChars(p, WEAK_MAP);
      for (var j = 0; j < sub.length; j++) acceptChunk(sub[j], out, maxLen);
    }
  }

  /**
   * 从一段文本里抽候选词（含出现次数）。
   * 中文按虚词切块，英文/数字按整词。
   */
  function collectTerms(text, minLen, maxLen) {
    var counts = Object.create(null);
    var chunks = String(text == null ? '' : text).split(RE_SPLIT);

    for (var i = 0; i < chunks.length; i++) {
      var piece = chunks[i];
      if (!piece) continue;

      // 纯英文/数字片段
      if (/^[A-Za-z0-9][A-Za-z0-9_+#.\-]*$/.test(piece)) {
        var low = piece.toLowerCase();
        if (piece.length >= 2 && !/^[0-9]+$/.test(piece) && !EN_STOP_MAP[low]) {
          counts[piece] = (counts[piece] || 0) + 1;
        }
        continue;
      }

      // 中文片段（可能夹杂字母数字，先按虚词切）
      var out = [];
      chunkClause(piece, out, maxLen);
      for (var j = 0; j < out.length; j++) {
        var t = out[j];
        if (t.length < minLen) continue;
        counts[t] = (counts[t] || 0) + 1;
      }
    }
    return counts;
  }

  /**
   * 从题干 + 解析里抽关键词，去停用词。
   *
   * @param {object|string} q 题目对象（用 stem / analysis / optionAnalysis / keywords），
   *                          也可以直接传一段字符串
   * @param {object} [opts]
   * @param {number} [opts.limit=8]      最多返回几个
   * @param {number} [opts.minLength=2]  最短字数
   * @param {number} [opts.maxLength=8]  最长字数（超长块会被截断）
   * @param {boolean} [opts.declared=true] 是否优先带上题目自带的 keywords
   * @returns {string[]}
   */
  function keywords(q, opts) {
    opts = opts || {};
    var limit = opts.limit == null ? 8 : opts.limit;
    var minLen = opts.minLength == null ? 2 : opts.minLength;
    var maxLen = opts.maxLength == null ? 8 : opts.maxLength;
    var useDeclared = opts.declared !== false;

    var src = typeof q === 'string' ? { stem: q } : (q || {});

    var parts = [];
    parts.push(trimStr(pick(src, 'stem', '题干', 'question', 'title', 'content')));
    parts.push(trimStr(pick(src, 'analysis', '解析', 'explain', 'explanation')));

    var sp = splitAnalysis(src);
    sp.perOption.forEach(function (o) { if (o.analysis) parts.push(o.analysis); });

    var fullText = parts.join('\n');
    var counts = collectTerms(fullText, minLen, maxLen);

    // 题目自带的关键词最高优先级
    var declared = [];
    if (useDeclared) {
      asArray(pick(src, 'keywords', '关键词', 'knowledgePoints', 'points')).forEach(function (k) {
        var term = typeof k === 'string' ? k : (k && (k.term || k.word || k.name));
        term = trimStr(term);
        if (term) declared.push(term);
      });
    }

    // 频次按「在全文里真实出现次数」算：分块切出来的「钢铁淬火」里也包含「淬火」，
    // 只看分块自身的计数会把核心词埋掉。
    function countOcc(text, term) {
      var n = 0;
      var from = 0;
      if (!term) return 0;
      for (;;) {
        var at = text.indexOf(term, from);
        if (at === -1) break;
        n++;
        from = at + term.length;
      }
      return n;
    }

    var ranked = Object.keys(counts).map(function (t) {
      var occ = countOcc(fullText, t);
      return { term: t, count: occ, first: fullText.indexOf(t), score: occ * t.length };
    });
    ranked.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      // 同分时短词优先，保证「淬火」先于「钢铁淬火」进入结果，
      // 后面才能用包含关系把啰嗦的长块删掉。
      if (a.term.length !== b.term.length) return a.term.length - b.term.length;
      if (a.first !== b.first) return a.first - b.first;
      return a.term < b.term ? -1 : 1;
    });

    // 包含关系去重：短词证据不弱于长词时，长词是冗余块，丢掉。
    var kept = [];
    ranked.forEach(function (c) {
      for (var i = 0; i < kept.length; i++) {
        var k = kept[i];
        var kInC = c.term.indexOf(k.term) !== -1;
        var cInK = k.term.indexOf(c.term) !== -1;
        if (kInC && k.count >= c.count) return; // 长词 == 短词 + 别的字，丢掉长词
        if (cInK && k.count >= c.count) return; // 短词被长词完全覆盖，丢掉短词
      }
      kept.push(c);
    });

    var out = [];
    var seen = Object.create(null);
    function push(t) {
      if (!t || seen[t]) return;
      seen[t] = 1;
      out.push(t);
    }

    declared.forEach(push);
    for (var i = 0; i < kept.length && out.length < limit; i++) push(kept[i].term);

    return out.slice(0, limit);
  }

  /* ---------------- 按关键词分词（高亮用） ---------------- */

  /**
   * 把文本按关键词切成片段：[{type:'text'|'kw', text, term?}]
   * 纯字符串处理，不生成 HTML，渲染层自行转义。
   * 长词优先匹配，避免「淬火」抢掉「表面淬火」。
   */
  function tokenizeByKeywords(text, terms) {
    var src = String(text == null ? '' : text);
    if (!src) return [];

    var map = Object.create(null); // 匹配串 -> 主 term
    (terms || []).forEach(function (k) {
      var term = typeof k === 'string' ? k : (k && (k.term || k.word));
      if (!term || term.length < 2) return;
      map[term] = term;
      var alias = (k && typeof k === 'object' && k.alias) || [];
      asArray(alias).forEach(function (a) {
        if (a && a.length >= 2 && !map[a]) map[a] = term;
      });
    });

    var list = Object.keys(map).sort(function (a, b) { return b.length - a.length; });
    if (!list.length) return [{ type: 'text', text: src }];

    var out = [];
    var buf = '';
    var i = 0;
    while (i < src.length) {
      var hit = null;
      for (var j = 0; j < list.length; j++) {
        var t = list[j];
        if (src.substr(i, t.length) === t) { hit = t; break; }
      }
      if (hit) {
        if (buf) { out.push({ type: 'text', text: buf }); buf = ''; }
        out.push({ type: 'kw', text: hit, term: map[hit] });
        i += hit.length;
      } else {
        buf += src.charAt(i);
        i++;
      }
    }
    if (buf) out.push({ type: 'text', text: buf });
    return out;
  }

  /** 高亮 HTML：关键词包成 <span class="kw" data-term="..."> */
  function renderKeywordHtml(text, terms) {
    return tokenizeByKeywords(text, terms).map(function (t) {
      if (t.type === 'kw') {
        return '<span class="kw" data-term="' + escapeHtml(t.term) + '" tabindex="0">'
          + escapeHtml(t.text) + '</span>';
      }
      return escapeHtml(t.text);
    }).join('');
  }

  /* ===== src/grade.js ===== */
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

  /* ===== src/stats.js ===== */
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

  return {
    VERSION: VERSION,
    version: version,
    LETTERS: LETTERS,
    escapeHtml: escapeHtml,
    hash: hash,
    uniq: uniq,
    asArray: asArray,
    sameSet: sameSet,
    normalizeQuestion: normalizeQuestion,
    normalizeBank: normalizeBank,
    validateBank: validateBank,
    grade: grade,
    markOptions: markOptions,
    splitAnalysis: splitAnalysis,
    keywords: keywords,
    tokenizeByKeywords: tokenizeByKeywords,
    renderKeywordHtml: renderKeywordHtml,
    stats: stats
  };
});
