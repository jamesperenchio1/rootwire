import { describe, expect, it } from 'vitest'
import { highlight } from './highlight'

const kinds = (code: string, lang: 'arduino' | 'micropython') => highlight(code, lang).map((l) => l.map((t) => t.kind))

describe('highlight', () => {
  it('colours C++ comments, strings, numbers, calls and keywords', () => {
    const [l1, l2] = highlight('const int PIN_A = 5; // pump\nif (x > 3.5) digitalWrite(PIN_A, "hi");', 'arduino')
    expect(l1?.at(-1)).toEqual({ kind: 'comment', text: '// pump' })
    expect(l1?.[0]).toEqual({ kind: 'keyword', text: 'const' })
    expect(l2?.some((t) => t.kind === 'number' && t.text === '3.5')).toBe(true)
    expect(l2?.some((t) => t.kind === 'call' && t.text === 'digitalWrite')).toBe(true)
    expect(l2?.some((t) => t.kind === 'string' && t.text === '"hi"')).toBe(true)
  })
  it('carries block comments over lines and keeps every character', () => {
    const src = '/* a\n b */ int x = 1;\n#include <Wire.h>'
    expect(kinds(src, 'arduino')[1]?.[0]).toBe('comment')
    expect(highlight(src, 'arduino').map((l) => l.map((t) => t.text).join('')).join('\n')).toBe(src)
    expect(kinds(src, 'arduino')[2]?.[0]).toBe('macro')
  })
  it('handles MicroPython', () => {
    const src = 'def run(now):\n    pin.value(1)  # on\n    s = "it\'s"'
    const l = highlight(src, 'micropython')
    expect(l[0]?.[0]).toEqual({ kind: 'keyword', text: 'def' })
    expect(l[1]?.at(-1)?.kind).toBe('comment')
    expect(l.map((x) => x.map((t) => t.text).join('')).join('\n')).toBe(src)
  })
})
