import test from 'node:test'
import assert from 'node:assert/strict'
import {detectLanguage, highlightLines, renderCodeHtml, HIGHLIGHT_LIMITS} from '../src/shell/code-highlight.mjs'

const kindsOf = (tokens, value) => tokens.filter(([, text]) => text === value).map(([kind]) => kind)
const reconstructed = (text, language) => highlightLines(text, language).map(tokens => tokens.map(([, value]) => value).join(''))

test('detectLanguage maps the file types the reader can show', () => {
  assert.equal(detectLanguage('Scripts/Cards/Strike.cs'), 'csharp')
  assert.equal(detectLanguage('x\\y\\File.CSX'), 'csharp')
  assert.equal(detectLanguage('localization/zhs/cards.json'), 'json')
  assert.equal(detectLanguage('MyMod.csproj'), 'xml')
  assert.equal(detectLanguage('project.godot'), 'plain')
  assert.equal(detectLanguage('README.md'), 'plain')
  assert.equal(detectLanguage(undefined), 'plain')
})

test('C# keywords, types, strings, numbers, comments and methods get distinct classes', () => {
  const text = [
    'public sealed class Strike : CardModel',
    '{',
    '    private const int Damage = 6; // 基础伤害',
    '    public override void OnPlay(PlayerChoiceContext ctx)',
    '    {',
    '        string msg = "deal 4 damage";',
    '        Program.Log(msg);',
    '    }',
    '}',
  ].join('\n')
  const lines = highlightLines(text, 'csharp')
  assert.deepEqual(kindsOf(lines[0], 'public'), ['tk-k'])
  assert.deepEqual(kindsOf(lines[0], 'class'), ['tk-k'])
  assert.deepEqual(kindsOf(lines[0], 'Strike'), ['tk-t'])
  assert.deepEqual(kindsOf(lines[0], 'CardModel'), ['tk-t'])
  assert.deepEqual(kindsOf(lines[2], 'int'), ['tk-t'])
  assert.deepEqual(kindsOf(lines[2], '6'), ['tk-n'])
  assert.deepEqual(kindsOf(lines[2], '// 基础伤害'), ['tk-c'])
  assert.deepEqual(kindsOf(lines[3], 'void'), ['tk-t'])
  assert.deepEqual(kindsOf(lines[3], 'OnPlay'), ['tk-m'])
  assert.deepEqual(kindsOf(lines[3], 'PlayerChoiceContext'), ['tk-t'])
  assert.deepEqual(kindsOf(lines[5], '"deal 4 damage"'), ['tk-s'])
  assert.deepEqual(kindsOf(lines[6], 'Log'), ['tk-m'])
})

test('C# state survives across lines: block comments, verbatim strings, attributes, directives', () => {
  const text = [
    '#if DEBUG',
    '[RegisterCard(typeof(MyModCardPool), 1)]',
    '/* start',
    '   middle */ var x = @"line one',
    'line two";',
    'var y = 3;',
  ].join('\n')
  const lines = highlightLines(text, 'csharp')
  assert.deepEqual(kindsOf(lines[0], '#if'), ['tk-p'])
  assert.deepEqual(kindsOf(lines[1], 'RegisterCard'), ['tk-a'])
  assert.deepEqual(kindsOf(lines[2], '/*'), ['tk-c'])
  assert.deepEqual(kindsOf(lines[2], ' start'), ['tk-c'])
  assert.deepEqual(kindsOf(lines[3], '   middle */'), ['tk-c'])
  assert.deepEqual(kindsOf(lines[3], 'var'), ['tk-t'])
  // "@\"line one" opens a verbatim string; the next line closes it.
  assert.deepEqual(kindsOf(lines[3], '@"line one'), ['tk-s'])
  assert.deepEqual(kindsOf(lines[4], 'line two"'), ['tk-s'])
  assert.deepEqual(kindsOf(lines[5], '3'), ['tk-n'])
})

test('a long dotted type chain keeps its colour after each dot', () => {
  const tokens = highlightLines('using System.Collections.Generic;', 'csharp')[0]
  assert.deepEqual(kindsOf(tokens, 'System'), ['tk-t'])
  assert.deepEqual(kindsOf(tokens, 'Collections'), ['tk-t'])
  assert.deepEqual(kindsOf(tokens, 'Generic'), ['tk-t'])
})

test('JSON colours keys, strings, numbers and literals separately', () => {
  const text = '{\n  "id": "ExampleProject",\n  "count": 12,\n  "ready": true,\n  "missing": null\n}'
  const lines = highlightLines(text, 'json')
  assert.deepEqual(kindsOf(lines[1], '"id"'), ['tk-f'])
  assert.deepEqual(kindsOf(lines[1], '"ExampleProject"'), ['tk-s'])
  assert.deepEqual(kindsOf(lines[2], '12'), ['tk-n'])
  assert.deepEqual(kindsOf(lines[3], 'true'), ['tk-k'])
  assert.deepEqual(kindsOf(lines[4], 'null'), ['tk-k'])
})

test('XML colours tags, attribute names, values and comments', () => {
  const text = [
    '<Project Sdk="Microsoft.NET.Sdk">',
    '  <!-- 版本 -->',
    '  <PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>',
    '</Project>',
  ].join('\n')
  const lines = highlightLines(text, 'xml')
  assert.deepEqual(kindsOf(lines[0], '<Project'), ['tk-x'])
  assert.deepEqual(kindsOf(lines[0], 'Sdk'), ['tk-a'])
  assert.deepEqual(kindsOf(lines[0], '"Microsoft.NET.Sdk"'), ['tk-s'])
  assert.deepEqual(kindsOf(lines[1], '<!--'), ['tk-c'])
  assert.ok(lines[1].some(([kind, value]) => kind === 'tk-c' && value.includes('版本')))
  assert.deepEqual(kindsOf(lines[2], '<TargetFramework'), ['tk-x'])
})

test('every scanner reproduces the source text exactly', () => {
  const samples = {
    csharp: 'var s = "a\\"b"; // c\n/* d\ne */\n[Attr(1, "x")]\nclass Foo { }',
    json: '{"a": "b\\"c", "n": -1.5e3}\n[]',
    xml: '<a x="1"><b/>text &amp; more</a>\n<!-- c -->',
  }
  for (const [language, text] of Object.entries(samples)) {
    assert.deepEqual(reconstructed(text, language), text.split('\n'), language)
  }
})

test('markup escapes user text and numbers every line', () => {
  const html = renderCodeHtml('<script>&\nsecond', 'plain.cs')
  assert.ok(html.includes('&lt;script&gt;&amp;'))
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('data-n="1"'))
  assert.ok(html.includes('data-n="2"'))
  assert.equal((html.match(/class="hl-line/g) || []).length, 2)
})

test('empty text still renders one numbered line', () => {
  const html = renderCodeHtml('', 'a.cs')
  assert.equal((html.match(/class="hl-line/g) || []).length, 1)
  assert.ok(html.includes('data-n="1"'))
})

test('large files fall back to plain text instead of tokenising', () => {
  const text = 'x'.repeat(HIGHLIGHT_LIMITS.maxChars + 10)
  const html = renderCodeHtml(text, 'a.cs')
  assert.ok(!html.includes('class="tk-'))
  assert.ok(html.includes(`data-n="1"`))
})

test('plain files are never tokenised', () => {
  const html = renderCodeHtml('class Foo { int x = 1; }', 'notes.md')
  assert.ok(!html.includes('class="tk-'))
  assert.ok(html.includes('class Foo'))
})
