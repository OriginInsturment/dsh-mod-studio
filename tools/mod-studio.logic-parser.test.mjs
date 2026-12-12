import assert from 'node:assert/strict'
import { test } from 'node:test'
import { logicReferenceMarkdown, parseLogicDesign } from '../design.js'

test('v1 brief: inherited layers, original line numbers and field ownership', () => {
  const text = [
    '# 夜暗逻辑结构',
    '法力与持器的分层设计。',
    '## 一、表现层（UI）',
    '### 法力面板',
    '- **职责**：显示当前法力。',
    '- 依赖：Mana_Service',
    '## （二）逻辑层',
    '### `Mana_Service`',
    '职责：结算费用。',
    '- ManaState：保存三池与当前类型。',
    '接口：IManaService、`I_Switch`',
    '## 3. 数据层',
    '1、**法力仓库**：持久化法力状态。',
    '   - 实现接口：IStore',
    '- 缓存：法力快照',
    'Mana_Service 调用 ManaState。',
    '法力面板 读取 Mana_Service。',
    'Mana_Service → 法力仓库。',
  ].join('\r\n')
  const brief = parseLogicDesign('\uFEFF' + text, { title: '夜暗逻辑结构', path: 'logic.md', sourceFormat: 'md' })
  assert.equal(brief.format, 'mod-studio/logic-brief')
  assert.equal(brief.version, 1)
  assert.equal(brief.parserRevision, 2)
  assert.equal(brief.title, '夜暗逻辑结构')
  assert.equal(brief.sourcePath, 'logic.md')
  assert.equal(brief.sourceFormat, 'md')
  assert.equal(brief.summary, '法力与持器的分层设计。')
  assert.deepEqual(brief.stats, { lines: 18, layers: 3, components: 4, flows: 3, interfaces: 3 })
  assert.deepEqual(brief.components.map(({ name, layer, line }) => [name, layer, line]), [
    ['法力面板', '表现层', 4], ['Mana_Service', '逻辑层', 8], ['ManaState', '逻辑层', 10], ['法力仓库', '数据层', 13],
  ])
  assert.deepEqual(brief.components[0].dependencies, ['Mana_Service'])
  assert.equal(brief.components[1].role, '结算费用。')
  assert.deepEqual(brief.components[1].interfaces, ['IManaService', 'I_Switch'])
  assert.deepEqual(brief.components[2].interfaces, [])
  assert.deepEqual(brief.components[3].interfaces, ['IStore'])
  assert.deepEqual(brief.stores, [{ name: '法力快照', purpose: '' }])
  assert.deepEqual(brief.warnings, [])
  assert.match(logicReferenceMarkdown(brief), /法力面板 → Mana_Service（读取）/)
})

test('Chinese component lists, explicit declarations and typed code retain their own evidence', () => {
  const brief = parseLogicDesign(`## 组件清单
- 法力池（逻辑层）：管理三种法力。
- **切换按钮**（表现层）：选择类型。
## 数据层
### 模块：记录索引
- 主要职责：定位历史记录。
~~~cs
public sealed class Mana_Store {}
public interface IStore {}
public record SaveData(int Count);
public enum Mode { One, Two }
~~~
### 空白服务`)
  assert.deepEqual(brief.components.map(c => [c.name, c.layer, c.line, c.kind]), [
    ['法力池', '逻辑层', 2, 'component'], ['切换按钮', '表现层', 3, 'component'],
    ['记录索引', '数据层', 5, 'component'], ['Mana_Store', '数据层', 8, 'class'],
    ['IStore', '数据层', 9, 'interface'], ['SaveData', '数据层', 10, 'record'],
    ['Mode', '数据层', 11, 'enum'], ['空白服务', '数据层', 13, 'component'],
  ])
  assert.deepEqual(brief.interfaces, ['IStore'])
})

test('tables follow headers, reset independently, and preserve compact rows', () => {
  const brief = parseLogicDesign(`## 核心组件
所属层 | **模块名称** | 接口 | 主要职责 | 依赖
:--- | --- | --- | ---: | ---
表现层 | 法力面板 | - | 显示 A \\| B | ManaService
逻辑层 | \`ManaService\` | IMana | 结算 | 无

| 组件 | 职责 | 层 |
| --- | --- | --- |
| ManaStore | 持久化 | 数据层 |

| ManaQueue | 队列 | 逻辑层 |

| 被调用方 | 关系 | 调用方 |
| --- | --- | --- |
| ManaStore | 写入 | ManaService |`)
  assert.deepEqual(brief.components.map(c => [c.name, c.layer, c.role, c.line]), [
    ['法力面板', '表现层', '显示 A | B', 4], ['ManaService', '逻辑层', '结算', 5],
    ['ManaStore', '数据层', '持久化', 9], ['ManaQueue', '逻辑层', '队列', 11],
  ])
  assert.deepEqual(brief.components[0].dependencies, ['ManaService'])
  assert.deepEqual(brief.components[1].interfaces, ['IMana'])
  assert.deepEqual(brief.flows, [{ from: 'ManaService', to: 'ManaStore', label: '写入', kind: 'data' }])
})

test('each adjacent pair in an arrow chain is emitted once; verbs retain kinds', () => {
  const brief = parseLogicDesign(`## 调用链
- 扣费：**法力面板** → \`Mana_Service.Pay()\` -> ManaStore ⇒ Log
- 法力面板 → Mana_Service.Pay()
- Log -> Log
法力服务调用法力仓库；法力面板 依赖 法力服务。
ManaStore 发布 Changed，Panel 订阅 Changed。
\`\`\`mermaid
A --> B --> C
\`\`\``)
  assert.deepEqual(brief.components, [])
  assert.deepEqual(brief.flows.map(f => [f.from, f.to, f.kind, f.label]), [
    ['法力面板', 'Mana_Service.Pay', 'flow', ''], ['Mana_Service.Pay', 'ManaStore', 'flow', ''],
    ['ManaStore', 'Log', 'flow', ''], ['法力服务', '法力仓库', 'call', '调用'],
    ['法力面板', '法力服务', 'depend', '依赖'], ['ManaStore', 'Changed', 'event', '发布'],
    ['Panel', 'Changed', 'event', '订阅'], ['A', 'B', 'flow', ''], ['B', 'C', 'flow', ''],
  ])
  assert.ok(brief.flows.every(f => f.external === true))
})

test('narrative sections, metadata, non-architecture tables and C# lambdas are not nodes or edges', () => {
  const brief = parseLogicDesign(`# Design
## 分层
### 概述
- 职责：负责读取当前状态。
- 输入：若干数值
- 输出：最终结果
- 版本：1.0
- 接口：暂无
- 设计目标：避免产生依赖环。
- 约束：不要使用全局变量。
| 参数 | 类型 | 描述 |
| --- | --- | --- |
| Count | int | 计数 |
\`\`\`csharp
## 伪装层
- Foo：不是组件
items.Select(item => item.Value);
\`\`\`
Foo
→ Bar`)
  assert.deepEqual(brief.layers, [{ id: 'layer-1', name: '逻辑结构', purpose: '' }])
  assert.deepEqual(brief.components, [])
  assert.deepEqual(brief.flows, [])
  assert.deepEqual(brief.interfaces, [])
  assert.equal(brief.warnings.length, 2)
})

test('long documents are not truncated at the mechanism excerpt limit', () => {
  const brief = parseLogicDesign(`## 逻辑层\n${'一段说明。\n'.repeat(1800)}- TailService：最后一个服务。`)
  assert.equal(brief.components[0].line, 1802)
  assert.equal(brief.components[0].name, 'TailService')
})

test('specific layers and longest component names win over partial matches', () => {
  const brief = parseLogicDesign(`## 架构分层
### 表现分层
- Card：保存牌面。
- CardPanel：显示牌面。
- 法力：存储数值。
- 法力池：汇总多种数值。
### 逻辑层
#### 费用结算

- 职责：令CardPanel展示法力池，忽略 MyCard 与 CardId。
#### Service
- 职责：访问Card的数据。`)
  assert.deepEqual(brief.layers.map(layer => layer.name), ['表现分层', '逻辑层'])
  assert.deepEqual(brief.components.find(c => c.name === '费用结算').dependencies, ['CardPanel', '法力池'])
  assert.deepEqual(brief.components.find(c => c.name === 'Service').dependencies, ['Card'])
})
