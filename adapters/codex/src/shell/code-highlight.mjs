// Static syntax highlighting for the read-only code reader (代码结构 → 文件).
//
// The reader shows project files up to 512 KB, so this module keeps the model
// deliberately small: a stateful line scanner per language family, then one
// markup string for the whole file. Building the spans as a string (instead of
// tens of thousands of React elements) keeps opening a large file responsive.
//
// It never interprets the text: every token is HTML-escaped before it is emitted.

const CS_KEYWORDS = new Set(`abstract as base break case catch checked class const continue default delegate do else enum
event explicit extern finally fixed for foreach goto if implicit in interface internal is lock nameof namespace new operator
out override params private protected public readonly record ref return sealed sizeof stackalloc static struct switch this
throw try typeof unchecked unsafe using virtual volatile while yield async await when where global partial required scoped
file init with null true false` .split(/\s+/).filter(Boolean))

const CS_TYPES = new Set('bool byte char decimal double float int long object sbyte short string uint ulong ushort void dynamic var nint nuint'.split(' '))

// Keywords that introduce a type name, so `List<int>` / `class Foo` / `new Foo`
// can be coloured like a compiler would instead of guessing from capitalisation.
// `:` is handled separately: it introduces a base type in a declaration, but it is
// also the ternary separator, so it only counts when the line declares a type.
const CS_TYPE_INTRODUCERS = new Set(['new', 'class', 'interface', 'enum', 'struct', 'record', 'namespace', 'typeof', 'is', 'as', 'out', 'in', 'ref', 'delegate', 'event', 'using', 'global', 'where'])
const CS_TYPE_DECLARATION = /\b(?:class|struct|interface|enum|record|where)\b/

export const HIGHLIGHT_LIMITS = { maxChars: 300000, maxLines: 8000 }

export function detectLanguage(file) {
  const name = String(file || '').toLowerCase()
  if (/\.(cs|csx)$/.test(name)) return 'csharp'
  if (/\.(json|jsonc)$/.test(name)) return 'json'
  if (/\.(xml|csproj|props|targets|xaml|svg|resx|config|nuspec)$/.test(name)) return 'xml'
  return 'plain'
}

function escapeHtml(value) {
  return value.replace(/[&<>]/g, ch => ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : '&gt;')
}

function createState(language) {
  if (language === 'csharp') return { block: false, verbatim: false, attr: 0 }
  if (language === 'xml') return { comment: false }
  return {}
}

const NUMBER = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)[fFdDmMuUlL]*/
const IDENT = /^@?[A-Za-z_][A-Za-z0-9_]*/
const DIRECTIVE = /^#[A-Za-z]+/

function scanQuoted(line, start) {
  let index = start + 1
  while (index < line.length) {
    if (line[index] === '\\') { index += 2; continue }
    if (line[index] === '"') return index + 1
    index += 1
  }
  return line.length
}

function scanChar(line, start) {
  let index = start + 1
  while (index < line.length) {
    if (line[index] === '\\') { index += 2; continue }
    if (line[index] === "'") return index + 1
    index += 1
  }
  return line.length
}

// Consumes a verbatim string body (@"...", $@"..."). Returns the end index and
// whether the closing quote was found on this line.
function scanVerbatim(line, start) {
  let index = start
  while (index < line.length) {
    if (line[index] === '"') {
      if (line[index + 1] === '"') { index += 2; continue }
      return { end: index + 1, closed: true }
    }
    index += 1
  }
  return { end: line.length, closed: false }
}

function nextSignificant(line, from) {
  let index = from
  while (index < line.length && (line[index] === ' ' || line[index] === '\t')) index += 1
  return line[index]
}

function tokenizeCSharpLine(line, state) {
  const tokens = []
  const push = (kind, value) => { if (value) tokens.push(kind ? [kind, value] : [null, value]) }
  let previous = ''
  let lastKind = null
  let dotChain = null
  let index = 0
  const firstSignificant = line.search(/\S/)
  const typeLine = CS_TYPE_DECLARATION.test(line)

  while (index < line.length) {
    if (state.block) {
      const end = line.indexOf('*/', index)
      if (end < 0) { push('tk-c', line.slice(index)); index = line.length; break }
      push('tk-c', line.slice(index, end + 2))
      state.block = false
      index = end + 2
      continue
    }
    if (state.verbatim) {
      const scan = scanVerbatim(line, index)
      push('tk-s', line.slice(index, scan.end))
      state.verbatim = !scan.closed
      index = scan.end
      continue
    }

    const ch = line[index]
    if (ch === ' ' || ch === '\t') {
      let end = index + 1
      while (end < line.length && (line[end] === ' ' || line[end] === '\t')) end += 1
      push(null, line.slice(index, end))
      index = end
      continue
    }
    if (ch === '/' && line[index + 1] === '/') { push('tk-c', line.slice(index)); index = line.length; break }
    if (ch === '/' && line[index + 1] === '*') { state.block = true; push('tk-c', '/*'); index += 2; continue }

    const triple = line.slice(index, index + 3)
    const pair = line.slice(index, index + 2)
    if (triple === '@$"' || triple === '$@"') {
      push('tk-s', triple); index += 3; state.verbatim = true; lastKind = null; dotChain = null; continue
    }
    if (pair === '@"') {
      const scan = scanVerbatim(line, index + 2)
      push('tk-s', line.slice(index, scan.end))
      state.verbatim = !scan.closed
      lastKind = null
      dotChain = null
      index = scan.end
      continue
    }
    if (pair === '$"' || ch === '"') {
      const end = scanQuoted(line, pair === '$"' ? index + 1 : index)
      push('tk-s', line.slice(index, end))
      lastKind = null
      dotChain = null
      index = end
      continue
    }
    if (ch === "'") {
      const end = scanChar(line, index)
      push('tk-s', line.slice(index, end))
      lastKind = null
      dotChain = null
      index = end
      continue
    }

    if (ch === '#' && index === firstSignificant) {
      const match = DIRECTIVE.exec(line.slice(index))
      if (match) { push('tk-p', match[0]); index += match[0].length; lastKind = null; dotChain = null; continue }
    }

    if (ch >= '0' && ch <= '9') {
      const match = NUMBER.exec(line.slice(index))
      push('tk-n', match[0])
      index += match[0].length
      previous = '0'
      lastKind = null
      dotChain = null
      continue
    }

    if (ch === '[' && state.attr === 0) {
      const rest = line.slice(index + 1)
      if (/^[A-Za-z_@]/.test(rest) && index === firstSignificant) {
        state.attr = 1
        push('tk-a', '[')
        index += 1
        lastKind = null
        dotChain = null
        continue
      }
    }

    if (ch === '[' && state.attr > 0) { state.attr += 1; push('tk-a', '['); index += 1; lastKind = null; dotChain = null; continue }
    if (ch === ']' && state.attr > 0) { state.attr -= 1; push('tk-a', ']'); index += 1; lastKind = null; dotChain = null; continue }

    if (ch === '@' || ch === '_' || (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z')) {
      const match = IDENT.exec(line.slice(index))
      const word = match[0]
      const bare = word.startsWith('@') ? word.slice(1) : word
      index += word.length
      const rest = line.slice(index)
      const pascal = /^[A-Z][A-Za-z0-9_]*$/.test(bare)
      let kind = null
      if (state.attr > 0) kind = 'tk-a'
      else if (CS_KEYWORDS.has(bare)) kind = 'tk-k'
      else if (CS_TYPES.has(bare)) kind = 'tk-t'
      else if (CS_TYPE_INTRODUCERS.has(previous)) kind = 'tk-t'
      else if (previous === ':' && typeLine) kind = 'tk-t'
      else if (nextSignificant(line, index) === '(') kind = 'tk-m'
      else if (previous === '.' && dotChain) kind = dotChain
      // `List<int> items` / `Foo Build(...)`: a PascalCase name followed by another
      // identifier and `(`, `,` or `)` is a parameter or return type.
      else if (pascal && /^\s+[A-Za-z_]\w*\s*[,()]/.test(rest)) kind = 'tk-t'
      push(kind, word)
      previous = bare
      lastKind = kind
      continue
    }

    push(null, ch)
    dotChain = ch === '.' ? lastKind : null
    previous = ch
    lastKind = null
    index += 1
  }
  return tokens
}

function tokenizeJsonLine(line) {
  const tokens = []
  const push = (kind, value) => { if (value) tokens.push(kind ? [kind, value] : [null, value]) }
  let index = 0
  while (index < line.length) {
    const ch = line[index]
    if (ch === ' ' || ch === '\t') {
      let end = index + 1
      while (end < line.length && (line[end] === ' ' || line[end] === '\t')) end += 1
      push(null, line.slice(index, end))
      index = end
      continue
    }
    if (ch === '"') {
      const end = scanQuoted(line, index)
      const value = line.slice(index, end)
      const isKey = nextSignificant(line, end) === ':'
      push(isKey ? 'tk-f' : 'tk-s', value)
      index = end
      continue
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const match = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(line.slice(index))
      if (match) { push('tk-n', match[0]); index += match[0].length; continue }
    }
    if (/[A-Za-z]/.test(ch)) {
      const match = /^[A-Za-z]+/.exec(line.slice(index))
      push(['true', 'false', 'null'].includes(match[0]) ? 'tk-k' : null, match[0])
      index += match[0].length
      continue
    }
    push(null, ch)
    index += 1
  }
  return tokens
}

function tokenizeXmlLine(line, state) {
  const tokens = []
  const push = (kind, value) => { if (value) tokens.push(kind ? [kind, value] : [null, value]) }
  let index = 0
  while (index < line.length) {
    if (state.comment) {
      const end = line.indexOf('-->', index)
      if (end < 0) { push('tk-c', line.slice(index)); index = line.length; break }
      push('tk-c', line.slice(index, end + 3))
      state.comment = false
      index = end + 3
      continue
    }
    if (line.startsWith('<!--', index)) { state.comment = true; push('tk-c', '<!--'); index += 4; continue }
    const ch = line[index]
    if (ch === '<') {
      const tag = /^<\/?[A-Za-z_][\w.:-]*|^<\?[A-Za-z_][\w.:-]*/.exec(line.slice(index))
      if (tag) { push('tk-x', tag[0]); index += tag[0].length; continue }
      const decl = /^<![A-Za-z]+/.exec(line.slice(index))
      if (decl) { push('tk-p', decl[0]); index += decl[0].length; continue }
      push(null, ch)
      index += 1
      continue
    }
    if (ch === '"' || ch === "'") {
      const close = line.indexOf(ch, index + 1)
      const end = close < 0 ? line.length : close + 1
      push('tk-s', line.slice(index, end))
      index = end
      continue
    }
    if (ch === '&') {
      const entity = /^&#?\w+;/.exec(line.slice(index))
      if (entity) { push('tk-n', entity[0]); index += entity[0].length; continue }
      push(null, ch)
      index += 1
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      const word = /^[A-Za-z_][\w.:-]*/.exec(line.slice(index))
      // A name directly followed by `=` is an attribute; anything else is text.
      push(nextSignificant(line, index + word[0].length) === '=' ? 'tk-a' : null, word[0])
      index += word[0].length
      continue
    }
    push(null, ch)
    index += 1
  }
  return tokens
}

const TOKENIZERS = { csharp: tokenizeCSharpLine, json: tokenizeJsonLine, xml: tokenizeXmlLine }

// Exposed for tests: returns one array of [class|null, text] tokens per line.
export function highlightLines(text, language) {
  const tokenizer = TOKENIZERS[language]
  const source = String(text ?? '')
  const lines = source.split('\n').map(line => line.endsWith('\r') ? line.slice(0, -1) : line)
  if (!tokenizer) return lines.map(line => (line ? [[null, line]] : []))
  const state = createState(language)
  return lines.map(line => (line ? tokenizer(line, state) : []))
}

// Markup for the reader's <pre>. Every span is `display:block` so line numbers
// line up; token spans stay inline and only carry a colour class.
export function renderCodeHtml(text, file) {
  const source = String(text ?? '')
  const language = detectLanguage(file)
  const lines = source.split('\n').map(line => line.endsWith('\r') ? line.slice(0, -1) : line)
  const tokenizer = TOKENIZERS[language]
  const highlighted = Boolean(tokenizer) && source.length <= HIGHLIGHT_LIMITS.maxChars && lines.length <= HIGHLIGHT_LIMITS.maxLines
  const state = createState(language)
  const output = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    let body = ''
    if (!highlighted) body = escapeHtml(line || ' ')
    else {
      const tokens = line ? tokenizer(line, state) : []
      if (!tokens.length) body = ' '
      else body = tokens.map(([kind, value]) => kind ? `<span class="${kind}">${escapeHtml(value)}</span>` : escapeHtml(value)).join('')
    }
    output.push(`<span class="hl-line" data-n="${index + 1}">${body}</span>`)
  }
  return output.join('')
}
