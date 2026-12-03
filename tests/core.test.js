'use strict';
/* =========================================================================
 * tests/core.test.js — 内核 API 测试
 *
 * 前身为 quiz-engine/tests/core.test.js（42 例），按新 API 重写：
 *   normalizeQuestion / normalizeBank -> validateBank
 *   gradeQuestion                     -> grade
 *   新增 splitAnalysis / keywords / stats
 * 测试对象是打包产物 dist/quiz-core.js，跑之前先 node tools/build.js。
 * ========================================================================= */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const QuizCore = require(path.join(__dirname, '..', 'dist', 'quiz-core.js'));

const {
  normalizeQuestion,
  normalizeBank,
  validateBank,
  grade,
  splitAnalysis,
  keywords,
  tokenizeByKeywords,
  renderKeywordHtml,
  stats,
  escapeHtml,
  uniq,
  sameSet
} = QuizCore;

const ok = (raw) => {
  const r = normalizeQuestion(raw);
  assert.equal(r.ok, true, r.msg);
  return r.question;
};

/* ------------------------------------------------------------------ */
describe('normalizeQuestion', () => {
  test('题干缺失返回 ok:false / MISSING_STEM', () => {
    const r = normalizeQuestion({ options: { A: '甲', B: '乙' }, answer: 'A' });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MISSING_STEM');
    assert.equal(r.msg, '缺少题干');
    assert.equal(r.question, undefined);
  });

  test('题干只有空白也判定缺失', () => {
    const r = normalizeQuestion({ stem: '   ', options: { A: '甲', B: '乙' }, answer: 'A' });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MISSING_STEM');
  });

  test('非对象入参返回 NOT_OBJECT', () => {
    assert.equal(normalizeQuestion(null).code, 'NOT_OBJECT');
    assert.equal(normalizeQuestion('题目').code, 'NOT_OBJECT');
    assert.equal(normalizeQuestion(['题目']).code, 'NOT_OBJECT');
  });

  test('正常单选：题干/选项/答案/type 全部归一', () => {
    const q = ok({
      stem: '钢铁淬火后得到的主要组织是（ ）',
      options: { A: '马氏体', B: '奥氏体', C: '珠光体' },
      answer: 'A',
      analysis: '淬火得到马氏体。'
    });
    assert.equal(q.type, 'single');
    assert.equal(q.stem, '钢铁淬火后得到的主要组织是（ ）');
    assert.deepEqual(q.options, [
      { key: 'A', text: '马氏体' },
      { key: 'B', text: '奥氏体' },
      { key: 'C', text: '珠光体' }
    ]);
    assert.deepEqual(q.answer, ['A']);
    assert.equal(q.analysis, '淬火得到马氏体。');
    assert.equal(typeof q.id, 'string');
    assert.ok(q.id.length > 1);
  });

  test('选项写成 {A:"…"} 对象', () => {
    const q = ok({ stem: '题目', options: { A: '甲', B: '乙' }, answer: 'B' });
    assert.deepEqual(q.options, [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }]);
    assert.deepEqual(q.answer, ['B']);
    assert.equal(q.type, 'single');
  });

  test('选项写成数组 [{key,text}]', () => {
    const q = ok({
      stem: '题目',
      options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }, { key: 'C', text: '丙' }],
      answer: 'B'
    });
    assert.deepEqual(q.options.map((o) => o.key), ['A', 'B', 'C']);
    assert.deepEqual(q.options.map((o) => o.text), ['甲', '乙', '丙']);
    assert.deepEqual(q.answer, ['B']);
  });

  test('选项数组缺 key 时按位置补 A/B/C', () => {
    const q = ok({ stem: '题目', options: ['甲', '乙', '丙'], answer: 'C' });
    assert.deepEqual(q.options, [
      { key: 'A', text: '甲' },
      { key: 'B', text: '乙' },
      { key: 'C', text: '丙' }
    ]);
    assert.deepEqual(q.answer, ['C']);
  });

  test('选项写成 optionA..optionD 扁平字段', () => {
    const q = ok({ stem: '题目', optionA: '甲', optionB: '乙', answer: 'A' });
    assert.deepEqual(q.options, [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }]);
  });

  test('答案 "A" → ["A"]', () => {
    assert.deepEqual(ok({ stem: '题目', options: { A: '甲', B: '乙' }, answer: 'A' }).answer, ['A']);
  });

  test('答案 "ABC" → ["A","B","C"] 且类型为 multiple', () => {
    const q = ok({ stem: '题目', options: { A: '甲', B: '乙', C: '丙', D: '丁' }, answer: 'ABC' });
    assert.deepEqual(q.answer, ['A', 'B', 'C']);
    assert.equal(q.type, 'multiple');
  });

  test('答案 "A、B、C" → ["A","B","C"]', () => {
    const q = ok({ stem: '题目', options: { A: '甲', B: '乙', C: '丙', D: '丁' }, answer: 'A、B、C' });
    assert.deepEqual(q.answer, ['A', 'B', 'C']);
    assert.equal(q.type, 'multiple');
  });

  test('答案数组 ["a","c"] 被归一为大写', () => {
    const q = ok({ stem: '题目', options: { A: '甲', B: '乙', C: '丙' }, answer: ['a', 'c'] });
    assert.deepEqual(q.answer, ['A', 'C']);
  });

  test('type=single 但答案多字母 → 自动纠正为 multiple', () => {
    const q = ok({ stem: '题目', type: 'single', options: { A: '甲', B: '乙', C: '丙' }, answer: 'AC' });
    assert.equal(q.type, 'multiple');
    assert.deepEqual(q.answer, ['A', 'C']);
  });

  test('判断题 "√" → 生成 正确/错误 两选项、答案 A、type judge', () => {
    const q = ok({ stem: '淬火可以提高钢的硬度。', answer: '√' });
    assert.deepEqual(q.options, [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }]);
    assert.deepEqual(q.answer, ['A']);
    assert.equal(q.type, 'judge');
  });

  test('判断题 "对" → 答案为 A', () => {
    const q = ok({ stem: '回火可以消除内应力。', answer: '对' });
    assert.deepEqual(q.options.map((o) => o.text), ['正确', '错误']);
    assert.deepEqual(q.answer, ['A']);
  });

  test('判断题 "错" → 答案为 B', () => {
    const q = ok({ stem: '淬火后不需要回火。', answer: '错' });
    assert.deepEqual(q.options.map((o) => o.text), ['正确', '错误']);
    assert.deepEqual(q.answer, ['B']);
    assert.equal(q.type, 'judge');
  });

  test('答案字母不在选项范围 → ANSWER_OUT_OF_RANGE', () => {
    const r = normalizeQuestion({ stem: '题目', options: { A: '甲', B: '乙' }, answer: 'D' });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'ANSWER_OUT_OF_RANGE');
    assert.equal(r.msg, '答案不在选项范围内');
  });

  test('选项不足两个 → TOO_FEW_OPTIONS', () => {
    const r = normalizeQuestion({ stem: '题目', options: { A: '只有一个' }, answer: 'A' });
    assert.equal(r.code, 'TOO_FEW_OPTIONS');
    assert.equal(r.msg, '选项不足两个');
  });

  test('空选项文本被过滤后只剩一个 → TOO_FEW_OPTIONS', () => {
    const r = normalizeQuestion({ stem: '题目', options: { A: '甲', B: '   ', C: '' }, answer: 'A' });
    assert.equal(r.code, 'TOO_FEW_OPTIONS');
  });

  test('缺答案 → MISSING_ANSWER', () => {
    const r = normalizeQuestion({ stem: '题目', options: { A: '甲', B: '乙' } });
    assert.equal(r.code, 'MISSING_ANSWER');
    assert.equal(r.msg, '缺少答案');
  });

  test('id 稳定：同题重复规范化得到同一个 id', () => {
    const raw = { stem: '同一道题', options: { A: '甲', B: '乙' }, answer: 'A' };
    assert.equal(ok(raw).id, ok(raw).id);
    assert.notEqual(ok(raw).id, ok({ stem: '另一道题', options: { A: '甲', B: '乙' }, answer: 'A' }).id);
  });
});

/* ------------------------------------------------------------------ */
describe('normalizeBank', () => {
  test('过滤非法项并记录错误', () => {
    const { questions, errors } = normalizeBank([
      { stem: '合法题', options: { A: '甲', B: '乙' }, answer: 'A' },
      { options: { A: '甲', B: '乙' }, answer: 'A' }, // 缺题干
      { stem: '选项不足', options: { A: '甲' }, answer: 'A' },
      { stem: '答案越界', options: { A: '甲', B: '乙' }, answer: 'E' },
      { stem: '合法题二', options: { A: '甲', B: '乙' }, answer: 'B' }
    ]);
    assert.equal(questions.length, 2);
    assert.deepEqual(questions.map((q) => q.stem), ['合法题', '合法题二']);
    assert.equal(errors.length, 3);
    assert.equal(errors[0], '第 2 条：缺少题干');
    assert.equal(errors[1], '第 3 条：选项不足两个');
    assert.equal(errors[2], '第 4 条：答案不在选项范围内');
  });

  test('相同 id 去重，只保留第一条', () => {
    const { questions } = normalizeBank([
      { id: 'dup-1', stem: '第一次出现', options: { A: '甲', B: '乙' }, answer: 'A' },
      { id: 'dup-1', stem: '第二次出现应被丢弃', options: { A: '丙', B: '丁' }, answer: 'B' },
      { id: 'uniq-2', stem: '另一题', options: { A: '甲', B: '乙' }, answer: 'A' }
    ]);
    assert.equal(questions.length, 2);
    assert.deepEqual(questions.map((q) => q.id), ['dup-1', 'uniq-2']);
    assert.equal(questions[0].stem, '第一次出现');
  });

  test('非数组入参按单条处理', () => {
    const { questions } = normalizeBank({ stem: '单条', options: { A: '甲', B: '乙' }, answer: 'A' });
    assert.equal(questions.length, 1);
    assert.equal(questions[0].stem, '单条');
  });
});

/* ------------------------------------------------------------------ */
describe('validateBank', () => {
  const good = { id: 'g1', stem: '合法题', options: { A: '甲', B: '乙' }, answer: 'A' };

  test('全合法时 ok:true 且 errors 为空', () => {
    const r = validateBank([good, { id: 'g2', stem: '题二', options: ['甲', '乙'], answer: 'B' }]);
    assert.equal(r.ok, true);
    assert.deepEqual(r.errors, []);
    assert.equal(r.total, 2);
    assert.equal(r.valid, 2);
  });

  test('错误带 0 基 index 与 code', () => {
    const r = validateBank([
      good,
      { id: 'b1', options: { A: '甲', B: '乙' }, answer: 'A' },
      { id: 'b2', stem: '越界', options: { A: '甲', B: '乙' }, answer: 'Z' }
    ]);
    assert.equal(r.ok, false);
    assert.equal(r.errors.length, 2);
    assert.deepEqual(r.errors[0], { index: 1, code: 'MISSING_STEM', msg: '缺少题干' });
    assert.equal(r.errors[1].index, 2);
    assert.equal(r.errors[1].code, 'ANSWER_OUT_OF_RANGE');
  });

  test('题型不合法 → BAD_TYPE', () => {
    const r = validateBank([{ id: 'x', stem: '简答题', type: 'essay', options: { A: '甲', B: '乙' }, answer: 'A' }]);
    assert.equal(r.ok, false);
    assert.equal(r.errors[0].code, 'BAD_TYPE');
  });

  test('标 single 却多答案 → TYPE_MISMATCH', () => {
    const r = validateBank([{
      id: 'x', stem: '矛盾题', type: 'single',
      options: { A: '甲', B: '乙', C: '丙' }, answer: 'AB'
    }]);
    assert.equal(r.errors[0].code, 'TYPE_MISMATCH');
  });

  test('重复 id → DUPLICATE_ID，并指出首次出现位置', () => {
    const r = validateBank([
      { id: 'same', stem: '第一题', options: { A: '甲', B: '乙' }, answer: 'A' },
      { id: 'same', stem: '第二题', options: { A: '甲', B: '乙' }, answer: 'B' }
    ]);
    assert.equal(r.ok, false);
    assert.equal(r.errors.length, 1);
    assert.equal(r.errors[0].code, 'DUPLICATE_ID');
    assert.equal(r.errors[0].index, 1);
    assert.match(r.errors[0].msg, /第 1 条/);
  });

  test('接受 { questions: [...] } 包装', () => {
    const r = validateBank({ questions: [good] });
    assert.equal(r.ok, true);
    assert.equal(r.total, 1);
  });

  test('非数组 / 空值 → total 0 且 ok:true', () => {
    assert.equal(validateBank(null).total, 0);
    assert.equal(validateBank({}).ok, true);
  });
});

/* ------------------------------------------------------------------ */
describe('grade', () => {
  const make = (raw) => ok(raw);

  test('单选对：correct=true 且回带 answer/picked', () => {
    const q = make({ stem: '题', options: { A: '甲', B: '乙', C: '丙' }, answer: 'B' });
    const res = grade(q, 'B');
    assert.equal(res.correct, true);
    assert.deepEqual(res.picked, ['B']);
    assert.deepEqual(res.answer, ['B']);
  });

  test('单选错：correct=false 且回带用户选择', () => {
    const q = make({ stem: '题', options: { A: '甲', B: '乙', C: '丙' }, answer: 'B' });
    const res = grade(q, ['A']);
    assert.equal(res.correct, false);
    assert.deepEqual(res.picked, ['A']);
  });

  test('多选全对', () => {
    const q = make({ stem: '题', options: { A: '甲', B: '乙', C: '丙', D: '丁' }, answer: 'ACD' });
    assert.equal(grade(q, ['A', 'C', 'D']).correct, true);
  });

  test('多选漏选算错', () => {
    const q = make({ stem: '题', options: { A: '甲', B: '乙', C: '丙', D: '丁' }, answer: 'ACD' });
    assert.equal(grade(q, ['A', 'C']).correct, false);
    assert.equal(grade(q, ['A']).correct, false);
  });

  test('多选多选算错', () => {
    const q = make({ stem: '题', options: { A: '甲', B: '乙', C: '丙', D: '丁' }, answer: 'ACD' });
    assert.equal(grade(q, ['A', 'B', 'C', 'D']).correct, false);
  });

  test('选择顺序不同（["C","A"] vs ["A","C"]）判对', () => {
    const q = make({ stem: '题', options: { A: '甲', B: '乙', C: '丙' }, answer: 'AC' });
    const res = grade(q, ['C', 'A']);
    assert.equal(res.correct, true);
    assert.deepEqual(res.picked, ['C', 'A']);
  });

  test('小写字母输入被归一为大写后仍判对', () => {
    const q = make({ stem: '题', options: { A: '甲', B: '乙', C: '丙' }, answer: 'AC' });
    assert.equal(grade(q, ['a', 'c']).correct, true);
  });

  test('未作答（空数组）算错', () => {
    const q = make({ stem: '题', options: { A: '甲', B: '乙' }, answer: 'A' });
    const res = grade(q, []);
    assert.equal(res.correct, false);
    assert.deepEqual(res.picked, []);
  });

  test('判断题：type=judge 时同样按答案集合比对', () => {
    const q = make({ stem: '判断题', answer: '错' });
    assert.equal(q.type, 'judge');
    assert.equal(grade(q, 'B').correct, true);
    assert.equal(grade(q, 'A').correct, false);
  });

  test('答案不是数组的裸对象也能判', () => {
    assert.equal(grade({ answer: 'A' }, 'A').correct, true);
    assert.equal(grade({ answer: 'A' }, 'B').correct, false);
  });
});

/* ------------------------------------------------------------------ */
describe('splitAnalysis', () => {
  test('整题解析 + 每选项解析都被归一', () => {
    const r = splitAnalysis({
      analysis: '整题解析。',
      options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }],
      optionAnalysis: { a: 'A 对', B: 'B 错' }
    });
    assert.equal(r.whole, '整题解析。');
    assert.deepEqual(r.perOption, [
      { key: 'A', text: '甲', analysis: 'A 对' },
      { key: 'B', text: '乙', analysis: 'B 错' }
    ]);
    assert.equal(r.hasWhole, true);
    assert.equal(r.hasPerOption, true);
  });

  test('optionAnalysis 写成数组 [{key,analysis}]', () => {
    const r = splitAnalysis({
      options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }],
      optionAnalysis: [{ key: 'A', analysis: '因为甲' }, { key: 'B', analysis: '因为乙' }]
    });
    assert.equal(r.perOption[0].analysis, '因为甲');
    assert.equal(r.perOption[1].analysis, '因为乙');
    assert.equal(r.hasWhole, false);
    assert.equal(r.hasPerOption, true);
  });

  test('只有选项、没有解析时 perOption 仍列出所有选项', () => {
    const r = splitAnalysis({ options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }] });
    assert.equal(r.perOption.length, 2);
    assert.equal(r.perOption[0].analysis, '');
    assert.equal(r.hasWhole, false);
    assert.equal(r.hasPerOption, false);
  });

  test('只写在 optionAnalysis 里的 key 也会补进 perOption', () => {
    const r = splitAnalysis({
      options: [{ key: 'A', text: '甲' }],
      optionAnalysis: { C: 'C 的解析' }
    });
    assert.deepEqual(r.perOption.map((o) => o.key), ['A', 'C']);
    assert.equal(r.perOption[1].analysis, 'C 的解析');
    assert.equal(r.perOption[1].text, '');
  });

  test('空题目返回空结构', () => {
    const r = splitAnalysis({});
    assert.equal(r.whole, '');
    assert.deepEqual(r.perOption, []);
    assert.equal(r.hasWhole, false);
    assert.equal(r.hasPerOption, false);
  });
});

/* ------------------------------------------------------------------ */
describe('keywords', () => {
  const q = {
    stem: '钢铁淬火后得到的主要组织是马氏体。',
    analysis: '淬火是把钢加热到临界温度后快速冷却的热处理工艺，最终得到马氏体组织。',
    optionAnalysis: { B: '奥氏体是高温相，冷却后不稳定。' }
  };

  test('从题干和解析里抽到核心词', () => {
    const list = keywords(q);
    assert.ok(list.length > 0);
    assert.ok(list.includes('淬火'), '应包含「淬火」，实际：' + list.join(','));
    assert.ok(list.includes('马氏体'), '应包含「马氏体」，实际：' + list.join(','));
  });

  test('去停用词：不出现「我们」「下列」「属于」', () => {
    const list = keywords({ stem: '下列属于我们学习的内容是？', analysis: '这属于基础知识。' });
    assert.ok(!list.includes('下列'));
    assert.ok(!list.includes('我们'));
    assert.ok(!list.includes('属于'));
  });

  test('题目自带 keywords 排在最前', () => {
    const list = keywords({ stem: '光合作用的过程', keywords: ['光合作用', '叶绿体'] });
    assert.equal(list[0], '光合作用');
    assert.equal(list[1], '叶绿体');
  });

  test('limit 生效', () => {
    const long = '光合作用 呼吸作用 蒸腾作用 运输作用 分生组织 输导组织 保护组织 营养组织';
    assert.ok(keywords({ stem: long }, { limit: 3 }).length <= 3);
  });

  test('直接传字符串也能抽', () => {
    const list = keywords('牛顿第一定律也叫惯性定律');
    assert.ok(Array.isArray(list));
    assert.ok(list.length > 0);
  });

  test('结果无重复', () => {
    const list = keywords(q);
    assert.equal(new Set(list).size, list.length);
  });

  test('空输入返回空数组', () => {
    assert.deepEqual(keywords(''), []);
    assert.deepEqual(keywords({}), []);
  });
});

/* ------------------------------------------------------------------ */
describe('tokenizeByKeywords', () => {
  test('普通文本按关键词切分', () => {
    assert.deepEqual(tokenizeByKeywords('今天学习淬火工艺', ['淬火']), [
      { type: 'text', text: '今天学习' },
      { type: 'kw', text: '淬火', term: '淬火' },
      { type: 'text', text: '工艺' }
    ]);
  });

  test('无关键词时整段作为一个 text token', () => {
    assert.deepEqual(tokenizeByKeywords('纯文本', []), [{ type: 'text', text: '纯文本' }]);
    assert.deepEqual(tokenizeByKeywords('', ['淬火']), []);
  });

  test('长词优先：「表面淬火」整体命中而不是「淬火」', () => {
    assert.deepEqual(tokenizeByKeywords('表面淬火处理', [{ term: '淬火' }, { term: '表面淬火' }]), [
      { type: 'kw', text: '表面淬火', term: '表面淬火' },
      { type: 'text', text: '处理' }
    ]);
  });

  test('alias 别名命中，term 回落为主词', () => {
    assert.deepEqual(tokenizeByKeywords('淬硬性好的钢', [{ term: '淬火', alias: ['淬硬'] }]), [
      { type: 'kw', text: '淬硬', term: '淬火' },
      { type: 'text', text: '性好的钢' }
    ]);
  });

  test('renderKeywordHtml 转义并输出带 data-term 的 span', () => {
    assert.equal(
      renderKeywordHtml('a<b,淬火', [{ term: '淬火' }]),
      'a&lt;b,<span class="kw" data-term="淬火" tabindex="0">淬火</span>'
    );
  });
});

/* ------------------------------------------------------------------ */
describe('stats', () => {
  const q1 = ok({ id: 's1', stem: '题一', category: '数学', options: { A: '甲', B: '乙' }, answer: 'A' });
  const q2 = ok({ id: 's2', stem: '题二', category: '物理', options: { A: '甲', B: '乙', C: '丙' }, answer: 'AC' });

  test('总数 / 正确数 / 正确率', () => {
    const s = stats([
      { question: q1, picked: 'A' },
      { question: q1, picked: 'B' },
      { question: q2, picked: ['A', 'C'] },
      { question: q2, picked: ['A'] }
    ]);
    assert.equal(s.total, 4);
    assert.equal(s.correct, 2);
    assert.equal(s.wrong, 2);
    assert.equal(s.accuracy, 0.5);
  });

  test('按题型分组', () => {
    const s = stats([
      { question: q1, picked: 'A' },
      { question: q2, picked: ['A', 'C'] },
      { question: q2, picked: ['B'] }
    ]);
    assert.equal(s.byType.single.total, 1);
    assert.equal(s.byType.single.correct, 1);
    assert.equal(s.byType.multiple.total, 2);
    assert.equal(s.byType.multiple.correct, 1);
    assert.equal(s.byType.multiple.accuracy, 0.5);
    assert.equal(s.byType.judge.total, 0);
  });

  test('按章节分组', () => {
    const s = stats([
      { question: q1, picked: 'A' },
      { question: q1, picked: 'B' },
      { question: q1, picked: 'A' },
      { question: q2, picked: ['A', 'C'] }
    ]);
    const math = s.byCategory.find((c) => c.category === '数学');
    const phys = s.byCategory.find((c) => c.category === '物理');
    assert.equal(math.total, 3);
    assert.equal(math.correct, 2);
    assert.ok(Math.abs(math.accuracy - 2 / 3) < 1e-9);
    assert.equal(phys.total, 1);
    assert.equal(phys.correct, 1);
  });

  test('错题按错误次数降序', () => {
    const s = stats([
      { question: q1, picked: 'B' },
      { question: q1, picked: 'B' },
      { question: q2, picked: ['B'] }
    ]);
    assert.equal(s.wrongList.length, 2);
    assert.equal(s.wrongList[0].id, 's1');
    assert.equal(s.wrongList[0].count, 2);
    assert.equal(s.wrongList[1].id, 's2');
    assert.equal(s.wrongList[1].count, 1);
  });

  test('显式 correct 字段优先，无需 answer', () => {
    const s = stats([
      { id: 'a', type: 'single', category: '语文', correct: true },
      { id: 'b', type: 'single', category: '语文', correct: false }
    ]);
    assert.equal(s.correct, 1);
    assert.equal(s.byCategory[0].category, '语文');
    assert.equal(s.byCategory[0].accuracy, 0.5);
  });

  test('空记录 → 全部为 0，正确率 0 而不是 NaN', () => {
    const s = stats([]);
    assert.equal(s.total, 0);
    assert.equal(s.accuracy, 0);
    assert.deepEqual(s.byCategory, []);
    assert.deepEqual(s.wrongList, []);
  });

  test('无章节的记录归入「未分类」', () => {
    const s = stats([{ id: 'x', type: 'single', correct: true }]);
    assert.equal(s.byCategory[0].category, '未分类');
  });
});

/* ------------------------------------------------------------------ */
// 曾经的真实缺陷，现已修复；保留为回归测试。
describe('回归：原型链 / 判断题映射', () => {
  test('BUG-1 uniq 不会被 Object 原型属性名吞掉', () => {
    assert.deepEqual(uniq(['toString', 'a', 'b', 'a']), ['toString', 'a', 'b']);
    assert.deepEqual(uniq(['constructor', 'valueOf']), ['constructor', 'valueOf']);
  });

  test('BUG-2 validateBank 的 id 撞原型属性名时不算重复', () => {
    const r = validateBank([
      { id: 'toString', stem: '题目一', options: { A: '甲', B: '乙' }, answer: 'A' },
      { id: 'constructor', stem: '题目二', options: { A: '甲', B: '乙' }, answer: 'B' }
    ]);
    assert.equal(r.ok, true);
    assert.equal(r.valid, 2);
  });

  test('BUG-3 显式「正确/错误」选项时 对/错/√/× 映射为 A/B', () => {
    const t1 = normalizeQuestion({ stem: '判断题', options: { A: '正确', B: '错误' }, answer: '√' });
    assert.equal(t1.ok, true);
    assert.deepEqual(t1.question.answer, ['A']);

    const t2 = normalizeQuestion({ stem: '判断题', options: { A: '正确', B: '错误' }, answer: '错' });
    assert.deepEqual(t2.question.answer, ['B']);

    const t3 = normalizeQuestion({ stem: '判断题', options: { A: '错误', B: '正确' }, answer: '对' });
    assert.deepEqual(t3.question.answer, ['B']);
  });

  test('BUG-4 sameSet 与顺序无关、与长度严格相关', () => {
    assert.equal(sameSet(['A', 'B'], ['B', 'A']), true);
    assert.equal(sameSet(['A', 'B'], ['A']), false);
    assert.equal(sameSet(['A', 'A'], ['A', 'B']), false);
  });
});

/* ------------------------------------------------------------------ */
describe('escapeHtml', () => {
  test('<script> 被转义', () => {
    assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  test('& 被转义且不重复转义已转义实体', () => {
    assert.equal(escapeHtml('a & b'), 'a &amp; b');
    assert.equal(escapeHtml('&amp;'), '&amp;amp;');
  });

  test('引号与 null/undefined 处理', () => {
    assert.equal(escapeHtml('"双" \'单\''), '&quot;双&quot; &#39;单&#39;');
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(undefined), '');
    assert.equal(escapeHtml(0), '0');
  });
});
