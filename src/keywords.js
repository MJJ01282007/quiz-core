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
