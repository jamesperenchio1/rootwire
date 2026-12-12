import { toRules } from '../toRules'
import { arduinoGenerator } from './arduino'
import { micropythonGenerator } from './micropython'
import type { BlockGenerator } from './types'

export type { BlockGenerator } from './types'
export { arduinoGenerator, generateArduino, rulesForBoard, type CodeOptions, type Generated } from './arduino'
export { generateMicroPython, micropythonGenerator } from './micropython'
export { familyOf, LANGS, resolveHardware, type ActuatorHw, type BoardHw, type Family, type PinRef, type SensorHw } from './hw'
export { codeFor, defaultLang, type Lang, type CodeResult, sourceKey } from './codeFor'

/** the rule generator is the reference semantics; the real-code generators below must match it */
export const ruleGenerator: BlockGenerator<ReturnType<typeof toRules>['rules']> = {
  id: 'rules',
  label: 'Simulator rules',
  generate(ws, _garden, boardId) {
    const r = toRules(ws, { boardId })
    return { output: r.rules, issues: r.issues }
  },
}

export const GENERATORS: BlockGenerator<unknown>[] = [ruleGenerator as BlockGenerator<unknown>, arduinoGenerator as BlockGenerator<unknown>, micropythonGenerator as BlockGenerator<unknown>]
