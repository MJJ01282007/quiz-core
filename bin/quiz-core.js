#!/usr/bin/env node
/* =========================================================================
 * bin/quiz-core.js — 命令行工具
 *
 *   node bin/quiz-core.js validate bank.json     校验题库，有问题退出码 1
 *   node bin/quiz-core.js stats records.json     打印统计摘要
 *   node bin/quiz-core.js keywords bank.json     打印每题抽出的关键词（附赠）
 *
 * 题库文件可以是顶层数组，也可以是 { "questions": [...] }。
 * 记录文件可以是数组，也可以是 { "records": [...] }。
 * ========================================================================= */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const QuizCore = require(path.join(__dirname, '..', 'dist', 'quiz-core.js'));

/* ---------------- 终端排版小工具 ---------------- */

const ANSI = process.stdout.isTTY && !process.env.NO_COLOR;
const c = {
  dim: (s) => (ANSI ? '\x1b[2m' + s + '\x1b[0m' : s),
  bold: (s) => (ANSI ? '\x1b[1m' + s + '\x1b[0m' : s),
  green: (s) => (ANSI ? '\x1b[32m' + s + '\x1b[0m' : s),
  red: (s) => (ANSI ? '\x1b[31m' + s + '\x1b[0m' : s),
  yellow: (s) => (ANSI ? '\x1b[33m' + s + '\x1b[0m' : s)
};

/** 显示宽度：中日韩字符按 2 列算 */
function width(s) {
  let w = 0;
  for (const ch of String(s)) {
    const code = ch.codePointAt(0);
    w += (code >= 0x1100 && (
      code <= 0x115f ||
      code === 0x2329 || code === 0x232a ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6)
    )) ? 2 : 1;
  }
  return w;
}

function pad(s, n) {
  const d = n - width(s);
  return d > 0 ? String(s) + ' '.repeat(d) : String(s);
}

function table(headers, rows) {
  const widths = headers.map((h, i) => Math.max(width(h), ...rows.map((r) => width(r[i]))));
  const line = (cells) => '  ' + cells.map((cell, i) => pad(cell, widths[i])).join('  ');
  const out = [c.dim(line(headers)), c.dim('  ' + widths.map((w) => '-'.repeat(w)).join('  '))];
  rows.forEach((r) => out.push(line(r)));
  return out.join('\n');
}

function pct(n) {
  return (n * 100).toFixed(1) + '%';
}

/* ---------------- 文件读取 ---------------- */

function readJson(file) {
  const abs = path.resolve(process.cwd(), file);
  if (!fs.existsSync(abs)) {
    throw new Error('文件不存在: ' + abs);
  }
  const raw = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '');
  try {
    return { data: JSON.parse(raw), abs };
  } catch (err) {
    throw new Error('JSON 解析失败: ' + err.message);
  }
}

function pickList(data, keys) {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    for (const k of keys) if (Array.isArray(data[k])) return data[k];
  }
  return [];
}

/* ---------------- 子命令 ---------------- */

function cmdValidate(file) {
  const { data, abs } = readJson(file);
  const list = pickList(data, ['questions', 'bank', 'items']);
  const res = QuizCore.validateBank(list);

  console.log('');
  console.log(c.bold('quiz-core validate') + '  ' + c.dim(path.relative(process.cwd(), abs) || abs));
  console.log('');
  console.log('  题目总数    ' + res.total);
  console.log('  合法题目    ' + c.green(String(res.valid)));
  console.log('  问题条数    ' + (res.errors.length ? c.red(String(res.errors.length)) : '0'));
  console.log('');

  if (res.errors.length) {
    const rows = res.errors.map((e) => [
      '第 ' + (e.index + 1) + ' 条',
      e.code,
      e.msg
    ]);
    console.log(table(['位置', '错误码', '说明'], rows));
    console.log('');
    console.log(c.red('✗ 校验未通过') + '（退出码 1）');
    return 1;
  }

  const byType = { single: 0, multiple: 0, judge: 0 };
  res.questions.forEach((q) => { byType[q.type] = (byType[q.type] || 0) + 1; });
  console.log(c.dim('  题型分布    single ' + byType.single
    + ' · multiple ' + byType.multiple
    + ' · judge ' + byType.judge));
  console.log('');
  console.log(c.green('✓ 校验通过') + '（退出码 0）');
  return 0;
}

function cmdStats(file) {
  const { data, abs } = readJson(file);
  const list = pickList(data, ['records', 'answers', 'items']);
  const s = QuizCore.stats(list);

  console.log('');
  console.log(c.bold('quiz-core stats') + '  ' + c.dim(path.relative(process.cwd(), abs) || abs));
  console.log('');
  console.log('  记录数      ' + s.total);
  console.log('  正确        ' + c.green(String(s.correct)));
  console.log('  错误        ' + (s.wrong ? c.red(String(s.wrong)) : '0'));
  console.log('  正确率      ' + (s.accuracy >= 0.6 ? c.green(pct(s.accuracy)) : c.yellow(pct(s.accuracy))));

  const types = Object.keys(s.byType).filter((k) => s.byType[k].total > 0);
  if (types.length) {
    console.log('');
    console.log(c.bold('  按题型'));
    types.forEach((k) => {
      const b = s.byType[k];
      console.log('    ' + pad(k, 10) + pad(b.correct + '/' + b.total, 8) + pct(b.accuracy));
    });
  }

  if (s.byCategory.length) {
    console.log('');
    console.log(c.bold('  按章节'));
    s.byCategory.forEach((b) => {
      console.log('    ' + pad(b.category, 16) + pad(b.correct + '/' + b.total, 8) + pct(b.accuracy));
    });
  }

  if (s.wrongList.length) {
    console.log('');
    console.log(c.bold('  错题（按错误次数排序）'));
    s.wrongList.forEach((w) => {
      const stem = w.stem && w.stem.length > 24 ? w.stem.slice(0, 24) + '…' : (w.stem || w.id);
      console.log('    ' + c.red('x' + w.count) + '  ' + c.dim('[' + w.type + ']')
        + ' ' + stem
        + c.dim('  选:' + (w.picked.join('') || '-') + ' 答:' + w.answer.join('')));
    });
  }

  console.log('');
  return 0;
}

function cmdKeywords(file) {
  const { data, abs } = readJson(file);
  const list = pickList(data, ['questions', 'bank', 'items']);
  const res = QuizCore.validateBank(list);

  console.log('');
  console.log(c.bold('quiz-core keywords') + '  ' + c.dim(path.relative(process.cwd(), abs) || abs));
  console.log('');
  res.questions.forEach((q, i) => {
    console.log('  ' + (i + 1) + '. ' + q.stem);
    console.log('     ' + c.dim('→ ') + QuizCore.keywords(q).join(' / '));
  });
  if (res.errors.length) console.log(c.yellow('\n  跳过 ' + res.errors.length + ' 条非法题目'));
  console.log('');
  return res.errors.length ? 1 : 0;
}

/* ---------------- 入口 ---------------- */

const HELP = `
quiz-core — 零依赖题库引擎内核 v${QuizCore.VERSION}

用法:
  node bin/quiz-core.js validate <bank.json>     校验题库（退出码 0 通过 / 1 有问题）
  node bin/quiz-core.js stats <records.json>     打印答题统计摘要
  node bin/quiz-core.js keywords <bank.json>     打印每题抽出的关键词

选项:
  -h, --help       显示帮助
  -v, --version    显示版本

题库格式: 顶层数组 或 { "questions": [...] }
记录格式: 顶层数组 或 { "records": [...] }
`;

function main(argv) {
  const [cmd, file] = argv;

  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    console.log(HELP.trim());
    return 0;
  }
  if (cmd === '-v' || cmd === '--version') {
    console.log(QuizCore.VERSION);
    return 0;
  }
  if (!file) {
    console.error('缺少文件参数。用法: node bin/quiz-core.js ' + cmd + ' <file.json>');
    return 2;
  }

  try {
    if (cmd === 'validate') return cmdValidate(file);
    if (cmd === 'stats') return cmdStats(file);
    if (cmd === 'keywords') return cmdKeywords(file);
    console.error('未知命令: ' + cmd + '\n');
    console.log(HELP.trim());
    return 2;
  } catch (err) {
    console.error(c.red('错误: ') + err.message);
    return 2;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { main };
