'use strict';
/* =========================================================================
 * tests/cli.test.js — CLI 冒烟测试（3 个）
 *
 * 直接 spawn 子进程跑 bin/quiz-core.js，验证退出码与关键输出行。
 * 临时题库写在系统临时目录，不污染仓库。
 * ========================================================================= */

const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'bin', 'quiz-core.js');
const BANK = path.join(ROOT, 'examples', 'bank.json');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-core-cli-'));

const run = (args, opts = {}) => {
  const res = spawnSync(process.execPath, [BIN, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    ...opts
  });
  return {
    code: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || ''
  };
};

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('CLI', () => {
  test('smoke-1：validate 合法题库 → 退出码 0 且输出「校验通过」', () => {
    const r = run(['validate', BANK]);
    assert.equal(r.code, 0, r.stderr || r.stdout);
    assert.match(r.stdout, /校验通过/);
    assert.match(r.stdout, /8/); // 8 道题
  });

  test('smoke-2：validate 坏题库 → 退出码 1 且打印具体错误码', () => {
    const bad = path.join(tmpDir, 'bad-bank.json');
    fs.writeFileSync(bad, JSON.stringify([
      { id: 'ok-1', stem: '合法题', options: { A: '甲', B: '乙' }, answer: 'A' },
      { id: 'bad-1', stem: '答案越界', options: { A: '甲', B: '乙' }, answer: 'E' },
      { id: 'dup', stem: '第一次出现', options: { A: '甲', B: '乙' }, answer: 'A' },
      { id: 'dup', stem: '第二次出现', options: { A: '甲', B: '乙' }, answer: 'B' }
    ], null, 2), 'utf8');

    const r = run(['validate', bad]);
    assert.equal(r.code, 1, '坏题库必须返回非 0 退出码');
    assert.match(r.stdout, /ANSWER_OUT_OF_RANGE/);
    assert.match(r.stdout, /DUPLICATE_ID/);
    assert.match(r.stdout, /校验未通过/);
  });

  test('smoke-3：stats 统计记录 → 退出码 0 且输出正确率与章节', () => {
    const rec = path.join(tmpDir, 'records.json');
    fs.writeFileSync(rec, JSON.stringify([
      { id: 'demo-001', question: { stem: 's', category: '数学', type: 'single', answer: 'A' }, picked: 'A' },
      { id: 'demo-002', question: { stem: 't', category: '数学', type: 'single', answer: 'B' }, picked: 'A' },
      { id: 'demo-003', question: { stem: 'u', category: '物理', type: 'multiple', answer: 'AC' }, picked: ['A', 'C'] }
    ], null, 2), 'utf8');

    const r = run(['stats', rec]);
    assert.equal(r.code, 0, r.stderr || r.stdout);
    assert.match(r.stdout, /正确率/);
    assert.match(r.stdout, /数学/);
    assert.match(r.stdout, /物理/);
  });
});
