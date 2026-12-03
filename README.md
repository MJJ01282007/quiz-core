# quiz-core

**任何刷题 / 考试 / 背题界面都能用的内核：题库校验、单选多选判断判分、解析按选项拆分、从题干和解析里抽关键词、答题统计。不管 UI 长什么样，逻辑这块直接用。**

零依赖、无框架、单文件 UMD，`<script>` 直接引、`require` 直接拿、`import` 直接吃。浏览器和 Node 同一份代码。

![demo](docs/demo-graded.png)

---

## 30 秒上手

### 方式一：`<script>` 直接引（不用装任何东西）

```html
<script src="dist/quiz-core.js"></script>
<script>
  const bank = [
    { id: 'q1', stem: '1+1=?', options: { A: '1', B: '2' }, answer: 'B' }
  ];

  const check = QuizCore.validateBank(bank);
  if (check.ok) {
    const q = check.questions[0];
    console.log(QuizCore.grade(q, 'A'));   // { correct:false, answer:['B'], picked:['A'] }
  }
</script>
```

### 方式二：npm / Node

```bash
npm i quiz-core
```

```js
// CommonJS
const QuizCore = require('quiz-core');

// ESM
import QuizCore from 'quiz-core';

const bank = require('./bank.json');
const { ok, errors, questions } = QuizCore.validateBank(bank);
const result = QuizCore.grade(questions[0], ['B']);
```

---

## API

所有函数都是纯函数，不改入参；选项字母统一大写；判分不依赖 UI。

### `validateBank(bank)`

校验整个题库，返回结构化问题列表（**只报错，不抛异常**）。

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `bank` | `Array` \| `{questions:[...]}` \| `{bank:[...]}` | 题库。也接受已归一化数组 |

**返回** `{ ok, total, valid, errors, questions }`

- `ok`：`true` 表示零问题
- `errors[]`：`{ index, code, msg }`，`index` 是数组下标（**0 基**，打印给人看时 +1）
- `questions[]`：归一化后的题目，可直接拿去判分

错误码：

| code | 含义 |
| --- | --- |
| `NOT_OBJECT` | 单条题目不是对象 |
| `MISSING_STEM` | 缺少题干 |
| `MISSING_ANSWER` | 缺少答案 |
| `TOO_FEW_OPTIONS` | 有效选项不足两个 |
| `ANSWER_OUT_OF_RANGE` | 答案字母不在选项范围 |
| `BAD_TYPE` | 题型不是 `single` / `multiple` / `judge` |
| `TYPE_MISMATCH` | 标了单选/判断却给了多个答案 |
| `DUPLICATE_ID` | id 重复（msg 里写明首次出现的位置） |

```js
QuizCore.validateBank([
  { id: 'a', stem: '题一', options: { A: '甲', B: '乙' }, answer: 'A' },
  { id: 'b', stem: '题二', options: { A: '甲', B: '乙' }, answer: 'E' }
]);
// { ok:false, total:2, valid:1,
//   errors:[{ index:1, code:'ANSWER_OUT_OF_RANGE', msg:'答案不在选项范围内' }],
//   questions:[…] }
```

### `grade(question, selected)`

判一道题。`single` / `multiple` / `judge` 都走同一条「选项字母集合全等」逻辑。

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `question` | `Object` | 已归一化题目，或任意带 `answer` 的对象 |
| `selected` | `string` \| `string[]` | 用户选择，`'B'`、`'AC'`、`['A','C']` 都行 |

**返回** `{ correct, answer, picked, type }`

```js
const q = QuizCore.normalizeQuestion({
  stem: '下列属于混合物的是？',
  options: { A: '蒸馏水', B: '空气' },
  answer: 'B'
}).question;

QuizCore.grade(q, 'B');    // { correct:true,  answer:['B'], picked:['B'], type:'single' }
QuizCore.grade(q, ['A']);  // { correct:false, answer:['B'], picked:['A'], type:'single' }
```

多选要求**完全一致**：漏选算错，多选也算错；顺序无关。

### `splitAnalysis(q)`

把解析拆成「整题」和「每个选项」两段，UI 想在哪显示都行。

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `q` | `Object` | 题目，读 `analysis` 与 `optionAnalysis` |

**返回** `{ whole, perOption, hasWhole, hasPerOption }`

```js
QuizCore.splitAnalysis({
  options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }],
  analysis: '整题解析。',
  optionAnalysis: { A: 'A 为什么对', B: 'B 为什么错' }
});
// {
//   whole: '整题解析。',
//   perOption: [
//     { key:'A', text:'甲', analysis:'A 为什么对' },
//     { key:'B', text:'乙', analysis:'B 为什么错' }
//   ],
//   hasWhole: true, hasPerOption: true
// }
```

`optionAnalysis` 支持 map、`[{key, analysis}]`、字符串三种写法；只写了部分选项时，没写到的项给空串，不会缺行。

### `keywords(q, opts?)`

从题干 + 解析 + 选项解析里抽关键词，自动去停用词（「下列」「属于」「我们」这类）和虚词。

| 参数 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `q` | `Object` \| `string` | — | 题目对象，或直接一段文本 |
| `opts.limit` | `number` | `8` | 最多返回几个 |
| `opts.minLength` | `number` | `2` | 最短词长 |
| `opts.maxLength` | `number` | `8` | 最长词长 |
| `opts.declared` | `boolean` | `true` | 是否把题目自带的 `keywords` 排在最前 |

**返回** `string[]`

```js
QuizCore.keywords({
  stem: '钢铁淬火后得到的主要组织是马氏体。',
  analysis: '淬火是把钢加热到临界温度后快速冷却的热处理工艺。'
});
// [ '马氏体', '淬火', '热处理工艺', '临界温度', … ]
```

配套两个渲染工具：

- `tokenizeByKeywords(text, terms)` → `[{type:'text'|'kw', text, term?}]`，长词优先匹配（`表面淬火` 不会被 `淬火` 抢走）
- `renderKeywordHtml(text, terms)` → 已转义的安全 HTML，关键词包成 `<span class="kw" data-term="…">`

### `stats(records)`

答题统计。

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `records` | `Array` | `{question, picked}` 或 `{id, correct, type, category}` |

**返回**

```js
{
  total, answered, correct, wrong, accuracy,          // accuracy 是 0~1 小数
  byType: { single:{…}, multiple:{…}, judge:{…}, other:{…} },
  byCategory: [{ category, total, correct, wrong, accuracy }],
  wrongList: [{ id, stem, category, type, count, picked, answer }]  // 按错误次数降序
}
```

```js
const s = QuizCore.stats([
  { question: q1, picked: 'A' },   // 对
  { question: q1, picked: 'B' },   // 错
  { question: q2, picked: ['A'] }  // 漏选，错
]);
s.accuracy;        // 0.333…
s.byCategory[0];   // { category:'数学', total:3, correct:1, … }
```

### 其它工具函数

| 函数 | 说明 |
| --- | --- |
| `normalizeQuestion(raw)` | 单题归一：`{ok, question}` 或 `{ok:false, code, msg}` |
| `normalizeBank(list)` | 批量归一：`{questions, errors:[string]}` |
| `markOptions(q, selected)` | 给每个选项标 `correct` / `picked-wrong` / `missed` / `''`，渲染用 |
| `escapeHtml(s)` | HTML 转义，`null` 返回空串 |
| `hash(s)` | djb2 短哈希，用来给无 id 的题生成稳定 id |
| `uniq(arr)` / `asArray(v)` / `sameSet(a,b)` | 小工具 |
| `VERSION` / `version` | 版本号 |

---

## 题库 JSON 字段规范

```json
[
  {
    "id": "demo-001",
    "type": "single",
    "category": "数学",
    "stem": "一个正方形的边长扩大到原来的 3 倍，它的面积扩大到原来的多少倍？",
    "options": { "A": "3 倍", "B": "6 倍", "C": "9 倍", "D": "12 倍" },
    "answer": "C",
    "analysis": "面积与边长的平方成正比，边长 ×3 则面积 ×3²=9。",
    "optionAnalysis": { "A": "边长 ×3 面积 ×3，漏了平方。", "C": "正确。" },
    "keywords": ["面积", "平方关系"]
  }
]
```

| 字段 | 必填 | 类型 | 说明 |
| --- | --- | --- | --- |
| `id` | 否 | `string` | 不填则按题干哈希生成；重复会被 `DUPLICATE_ID` 拦下 |
| `stem` | **是** | `string` | 题干。别名：`题干` / `question` / `title` / `content` |
| `options` | **是** | `object` \| `array` | `{A:"…"}`、`[{key,text}]`、`["甲","乙"]` 都行，后两种自动补 A/B/C |
| `answer` | **是** | `string` \| `string[]` | `"B"` / `"ACD"` / `["A","C"]`；判断题可用 `"对"/"错"/"√"/"×"` |
| `type` | 否 | `string` | `single`（默认）/ `multiple` / `judge`，多字母答案会自动升级为 `multiple` |
| `analysis` | 否 | `string` | 整题解析。别名：`解析` / `explain` / `explanation` |
| `optionAnalysis` | 否 | `object` \| `array` | 每选项解析，key 大小写不敏感 |
| `category` | 否 | `string` | 章节 / 分类，统计按它分组，缺省进「未分类」 |
| `keywords` | 否 | `string[]` | 自带关键词，`keywords()` 时排最前 |

也支持 `optionA` / `optionB` / `optionC` / `optionD` 的扁平写法，方便从老题库搬。

**判断题可以不写 options**：只给 `"answer": "对"` 就会自动生成「正确 / 错误」两个选项，答案映射为 `A`。

---

## CLI

```bash
# 校验题库，输出问题表；有问题退出码 1
node bin/quiz-core.js validate examples/bank.json

# 答题记录统计
node bin/quiz-core.js stats records.json

# 抽关键词（顺手送的）
node bin/quiz-core.js keywords examples/bank.json --limit 5

node bin/quiz-core.js -h      # 帮助
```

安装后可以直接 `npx quiz-core validate bank.json`（`bin` 已声明）。

`validate` 输出示例：

```
quiz-core validate  examples\bank.json

  题目总数    8
  合法题目    8
  问题条数    0

  题型分布    single 5 · multiple 2 · judge 1

✓ 校验通过（退出码 0）
```

坏题库长这样：

```
  位置     错误码               说明
  -------  -------------------  ------------------
  第 2 条  ANSWER_OUT_OF_RANGE  答案不在选项范围内
  第 4 条  DUPLICATE_ID         重复 id "dup"（首次出现在第 3 条）

✗ 校验未通过（退出码 1）
```

`records.json` 支持两种写法：`{question, picked}` 或 `{id, correct, type, category}`。

---

## 在各种 UI 里怎么接

逻辑内核只管数据，不碰 DOM、不发请求、不带样式。

### 纯 HTML（就是 `demo/index.html` 的做法）

```html
<script src="dist/quiz-core.js"></script>
<script>
  const { questions } = QuizCore.validateBank(window.BANK);

  // 渲染
  document.querySelector('#stem').textContent = q.stem;
  document.querySelector('#opts').innerHTML = q.options
    .map(o => `<button data-key="${o.key}">${o.key}. ${QuizCore.escapeHtml(o.text)}</button>`)
    .join('');

  // 判分
  document.querySelector('#submit').onclick = () => {
    const picked = [...document.querySelectorAll('#opts .on')].map(b => b.dataset.key);
    const r = QuizCore.grade(q, picked);       // ← 就这一行
    document.querySelector('#result').textContent = r.correct ? '答对了' : '答案是 ' + r.answer.join('');
  };
</script>
```

### React

```jsx
import { useState } from 'react';
import QuizCore from 'quiz-core';

export default function Question({ q }) {
  const [picked, setPicked] = useState([]);
  const [result, setResult] = useState(null);

  const submit = () => setResult(QuizCore.grade(q, picked));   // 纯函数，随便调
  const { perOption } = QuizCore.splitAnalysis(q);             // 选项解析也直接拿

  return (
    <div>
      <p dangerouslySetInnerHTML={{ __html: QuizCore.renderKeywordHtml(q.stem, QuizCore.keywords(q).map(t => ({ term: t }))) }} />
      {q.options.map(o => (
        <label key={o.key}>
          <input
            type={q.type === 'multiple' ? 'checkbox' : 'radio'}
            checked={picked.includes(o.key)}
            onChange={() => setPicked(p => q.type === 'multiple'
              ? (p.includes(o.key) ? p.filter(k => k !== o.key) : [...p, o.key])
              : [o.key])}
          />
          {o.text}
          {result && <em>{perOption.find(p => p.key === o.key)?.analysis}</em>}
        </label>
      ))}
      <button onClick={submit}>提交</button>
    </div>
  );
}
```

> 不需要 hook 包装，不需要 Provider，不需要 `useQuiz()`。它就是个普通函数库。

### Vue 3

```vue
<script setup>
import { ref, computed } from 'vue';
import QuizCore from 'quiz-core';

const props = defineProps({ q: Object });
const picked = ref([]);
const result = ref(null);

const analysis = computed(() => QuizCore.splitAnalysis(props.q));

function toggle(key) {
  if (props.q.type === 'multiple') {
    picked.value = picked.value.includes(key)
      ? picked.value.filter(k => k !== key)
      : [...picked.value, key];
  } else {
    picked.value = [key];
  }
}
</script>

<template>
  <div>
    <h3>{{ q.stem }}</h3>
    <label v-for="o in q.options" :key="o.key">
      <input type="checkbox" :checked="picked.includes(o.key)" @change="toggle(o.key)" />
      {{ o.text }}
      <small v-if="result">{{ analysis.perOption.find(p => p.key === o.key)?.analysis }}</small>
    </label>
    <button @click="result = QuizCore.grade(q, picked)">提交</button>
  </div>
</template>
```

---

## 构建与测试

```bash
npm run build     # node tools/build.js：src/*.js → dist/quiz-core.js + dist/quiz-core.mjs
npm test          # 构建 + 75 个用例（node --test）
```

打包脚本是纯 Node、零依赖的字符串拼接，**不压缩、不混淆**，产出和 `src/` 一一对应，方便你看明白自己引了什么。

`src/` 结构：

| 文件 | 内容 |
| --- | --- |
| `src/util.js` | `VERSION`、转义、哈希、`uniq` / `sameSet` 等基础件 |
| `src/validate.js` | `normalizeQuestion` / `normalizeBank` / `validateBank` |
| `src/grade.js` | `grade` / `markOptions` |
| `src/analysis.js` | `splitAnalysis` |
| `src/keywords.js` | `keywords` / `tokenizeByKeywords` / `renderKeywordHtml` |
| `src/stats.js` | `stats` |
| `src/index.js` | 模块清单 + 导出表（build 的输入） |

---

## 与 quiz-engine 的关系

```
quiz-engine  ── 完整产品：题库编辑、导入导出、答题界面、复习模式、错题本、各项 UI
     │
     └─ 依赖 ──►  quiz-core  ── 内核：校验、判分、解析拆分、关键词、统计
```

- **quiz-core**（本仓库）= 只有逻辑，没有界面、没有存储、没有依赖。任何刷题产品都能搬。
- **quiz-engine** = 完整刷题应用，直接 `require('quiz-core')` 当内核，自己只管界面和存储。

反过来也成立：`quiz-core` 完全不知道 `quiz-engine` 的存在，可以单独发布、单独测试、单独升级——这就是把它抽出来的原因。

---

## 相关项目

同系列的独立小工具，每个都能单独用：

| 项目 | 干什么 |
| --- | --- |
| [quiz-engine](https://github.com/MJJ01282007/quiz-engine) | 题库刷题引擎：导入题库、判分、解析、错题本（纯前端） |

本项目的定位：题库引擎内核：校验/判分/解析拆分/关键词/统计。

## License

MIT © 2026 MJJ01282007
