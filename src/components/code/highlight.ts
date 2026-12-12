/** A tiny syntax highlighter for the two languages the brain editor shows (Arduino C++ and MicroPython). No dependencies. */
export type TokenKind = 'comment' | 'string' | 'number' | 'keyword' | 'type' | 'call' | 'macro' | 'plain'
export interface Token {
  kind: TokenKind
  text: string
}
export type CodeLang = 'arduino' | 'micropython'

const CPP_KEYWORDS = 'if else for while do return break continue switch case default const static struct enum true false void bool inline sizeof typedef unsigned signed volatile'
const CPP_TYPES = 'int long short char float double byte uint8_t uint16_t uint32_t int8_t int16_t int32_t size_t String word'
const PY_KEYWORDS = 'def return if elif else for while in not and or is import from as class pass break continue try except finally with lambda global nonlocal True False None yield raise'
const PY_TYPES = 'int float str bool list dict tuple set bytes'
const set = (s: string) => new Set(s.split(' '))
const SPECS = {
  arduino: { kw: set(CPP_KEYWORDS), ty: set(CPP_TYPES) },
  micropython: { kw: set(PY_KEYWORDS), ty: set(PY_TYPES) },
}

/** split one line of code into coloured pieces; `inBlock` carries a C-style /* comment across lines */
function line(src: string, lang: CodeLang, inBlock: boolean): { tokens: Token[]; inBlock: boolean } {
  const out: Token[] = []
  const { kw, ty } = SPECS[lang]
  const push = (kind: TokenKind, text: string) => text && out.push({ kind, text })
  let i = 0
  if (inBlock) {
    const end = src.indexOf('*/')
    if (end < 0) return { tokens: [{ kind: 'comment', text: src }], inBlock: true }
    push('comment', src.slice(0, end + 2))
    i = end + 2
    inBlock = false
  }
  while (i < src.length) {
    const rest = src.slice(i)
    const c = src[i] as string
    if (lang === 'arduino' && rest.startsWith('//')) return { tokens: [...out, { kind: 'comment', text: rest }], inBlock }
    if (lang === 'micropython' && c === '#') return { tokens: [...out, { kind: 'comment', text: rest }], inBlock }
    if (lang === 'arduino' && rest.startsWith('/*')) {
      const end = rest.indexOf('*/', 2)
      if (end < 0) return { tokens: [...out, { kind: 'comment', text: rest }], inBlock: true }
      push('comment', rest.slice(0, end + 2))
      i += end + 2
      continue
    }
    if (lang === 'arduino' && c === '#') {
      const m = /^#\s*\w+/.exec(rest)
      push('macro', m?.[0] ?? '#')
      i += m?.[0].length ?? 1
      continue
    }
    if (c === '"' || c === "'") {
      let j = i + 1
      while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1
      push('string', src.slice(i, j + 1))
      i = j + 1
      continue
    }
    const num = /^(0x[0-9a-fA-F]+|\d+(\.\d+)?([eE][-+]?\d+)?)(UL|ul|L|U|f)?/.exec(rest)
    if (num && !/\w/.test(src[i - 1] ?? '')) {
      push('number', num[0])
      i += num[0].length
      continue
    }
    const word = /^[A-Za-z_]\w*/.exec(rest)
    if (word) {
      const w = word[0]
      const next = src[i + w.length]
      push(kw.has(w) ? 'keyword' : ty.has(w) ? 'type' : next === '(' ? 'call' : /^[A-Z][A-Z0-9_]+$/.test(w) ? 'macro' : 'plain', w)
      i += w.length
      continue
    }
    const last = out[out.length - 1]
    if (last?.kind === 'plain') last.text += c
    else push('plain', c)
    i++
  }
  return { tokens: out, inBlock }
}

/** the whole program as lines of tokens */
export function highlight(code: string, lang: CodeLang): Token[][] {
  let inBlock = false
  return code.split('\n').map((l) => {
    const r = line(l, lang, inBlock)
    inBlock = r.inBlock
    return r.tokens
  })
}

export const TOKEN_CLASS: Record<TokenKind, string> = {
  comment: 'text-[#8FA79A] italic',
  string: 'text-[#F6C56B]',
  number: 'text-[#F29E8E]',
  keyword: 'text-[#8FD3FF] font-semibold',
  type: 'text-[#B8A2FF]',
  call: 'text-[#9BE3B5]',
  macro: 'text-[#FFB27A]',
  plain: 'text-[#F2EFE6]',
}
