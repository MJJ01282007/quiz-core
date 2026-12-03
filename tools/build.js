#!/usr/bin/env node
/* =========================================================================
 * tools/build.js — 零依赖打包脚本
 *
 * 把 src/ 下的裸函数模块拼成两个产物：
 *   dist/quiz-core.js   UMD（<script> -> window.QuizCore / CommonJS / AMD）
 *   dist/quiz-core.mjs  ESM（import QuizCore from 'quiz-core' / 具名导入）
 *
 * 不做压缩、不做混淆、不做 tree-shaking —— 产物就是源码按顺序拼接，
 * 出问题能直接对着 dist 里的行号看。
 *
 * 用法：node tools/build.js
 * ========================================================================= */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const manifest = require(path.join(SRC, 'index.js'));

const BANNER = [
  '/*!',
  ' * quiz-core v' + pkg.version + ' — 零依赖题库引擎内核',
  ' * 题库校验 / 判题 / 解析拆分 / 关键词抽取 / 答题统计',
  ' * 浏览器 <script> 全局 QuizCore · CommonJS require · ESM import',
  ' * MIT License · Copyright (c) 2026 MJJ01282007',
  ' * 本文件由 tools/build.js 从 src/ 生成，请勿直接编辑。',
  ' */'
].join('\n');

/** 读一个模块，去掉模块级的 'use strict' 指令（外层统一加一次） */
function readModule(name) {
  const file = path.join(SRC, name + '.js');
  if (!fs.existsSync(file)) throw new Error('模块不存在: ' + file);
  return fs.readFileSync(file, 'utf8')
    .replace(/^\s*['"]use strict['"];\s*$/gm, '')
    .replace(/^\s*module\.exports[\s\S]*$/m, '')
    .trimEnd();
}

function buildBody() {
  return manifest.modules.map(function (name) {
    const code = readModule(name);
    return '  /* ===== src/' + name + '.js ===== */\n'
      + code.split('\n').map(function (l) { return l ? '  ' + l : ''; }).join('\n');
  }).join('\n\n');
}

function indent(list, pad) {
  return list.map(function (n) { return pad + n + ': ' + n; }).join(',\n');
}

function buildUMD(body) {
  return BANNER + '\n'
    + '(function (root, factory) {\n'
    + "  if (typeof module === 'object' && module.exports) module.exports = factory();\n"
    + "  else if (typeof define === 'function' && define.amd) define([], factory);\n"
    + '  else root.QuizCore = factory();\n'
    + "})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {\n"
    + "  'use strict';\n\n"
    + body + '\n\n'
    + '  return {\n'
    + indent(manifest.exports, '    ') + '\n'
    + '  };\n'
    + '});\n';
}

function buildESM(body) {
  const api = '  return {\n' + indent(manifest.exports, '    ') + '\n  };\n';
  return BANNER + '\n'
    + 'const QuizCore = (function () {\n'
    + "  'use strict';\n\n"
    + body + '\n\n'
    + api
    + '})();\n\n'
    + 'export default QuizCore;\n'
    + 'export {\n'
    + manifest.exports.map(function (n) { return '  ' + n; }).join(',\n') + '\n'
    + '};\n';
}

function write(file, content) {
  fs.mkdirSync(DIST, { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
  const kb = (Buffer.byteLength(content, 'utf8') / 1024).toFixed(1);
  console.log('  ' + path.relative(ROOT, file).replace(/\\/g, '/') + '  ' + kb + ' KB');
}

function main() {
  const body = buildBody();
  console.log('quiz-core v' + pkg.version + ' build');
  console.log('  modules: ' + manifest.modules.join(', '));
  console.log('  exports: ' + manifest.exports.length + ' 个');
  write(path.join(DIST, 'quiz-core.js'), buildUMD(body));
  write(path.join(DIST, 'quiz-core.mjs'), buildESM(body));
  console.log('done.');
}

if (require.main === module) main();

module.exports = { main: main, buildUMD: buildUMD };
