/* =========================================================================
 * index.js — 模块清单 + 导出表
 *
 * 这个文件同时是 tools/build.js 的构建清单：
 *   modules — 拼接顺序（后面的模块可以调用前面的函数，函数声明整体提升）
 *   exports — 最终挂到 QuizCore 上的名字
 *
 * 注意：src/ 下的模块是「裸函数声明」风格，不带 module.exports。
 *       打包脚本把它们拼进一个 UMD 工厂函数里；测试直接跑 dist。
 * ========================================================================= */

module.exports = {
  version: '1.0.0',
  modules: ['util', 'validate', 'analysis', 'keywords', 'grade', 'stats'],
  exports: [
    'VERSION',
    'version',
    'LETTERS',
    /* 工具 */
    'escapeHtml', 'hash', 'uniq', 'asArray', 'sameSet',
    /* 校验 */
    'normalizeQuestion', 'normalizeBank', 'validateBank',
    /* 判题 */
    'grade', 'markOptions',
    /* 解析拆分 */
    'splitAnalysis',
    /* 关键词 */
    'keywords', 'tokenizeByKeywords', 'renderKeywordHtml',
    /* 统计 */
    'stats'
  ]
};
