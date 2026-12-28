// Lets the tests import app modules that use the "@/" alias and extensionless paths.
import { registerHooks } from 'node:module'

const src = new URL('../src/', import.meta.url)
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context)
    return nextResolve(new URL(`${specifier.slice(2)}.ts`, src).href, context)
  },
})
