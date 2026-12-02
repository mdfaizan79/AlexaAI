import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LEARNING_LANGUAGES,
  SCRIPTS,
  SCRIPT_FONT_MAP,
  allLanguages,
  getLang,
  isRtl,
  langLabel,
  needsRomanization,
} from '../src/lib/languages.js'

const custom = {
  code: 'x-tulu',
  name: 'Tulu',
  native: 'ತುಳು',
  stt: 'kn-IN',
  script: 'Kannada',
  rtl: false,
  font: SCRIPT_FONT_MAP.Kannada,
}

test('allLanguages merges built-ins with customs', () => {
  assert.equal(allLanguages().length, LEARNING_LANGUAGES.length)
  assert.equal(allLanguages([custom]).length, LEARNING_LANGUAGES.length + 1)
  assert.deepEqual(allLanguages([custom]).at(-1), custom)
})

test('getLang finds built-in and custom languages', () => {
  assert.equal(getLang('kn').name, 'Kannada')
  assert.equal(getLang('x-tulu', [custom]).name, 'Tulu')
  assert.equal(getLang('x-tulu'), null, 'customs are opt-in')
  assert.equal(getLang('nope'), null)
})

test('needsRomanization accounts for script and customs', () => {
  assert.equal(needsRomanization('kn'), true)
  assert.equal(needsRomanization('en-IN'), false)
  assert.equal(needsRomanization('x-tulu', [custom]), true)
  const latinCustom = { ...custom, code: 'x-latin', script: 'Latin' }
  assert.equal(needsRomanization('x-latin', [latinCustom]), false)
})

test('isRtl accounts for built-in and custom languages', () => {
  assert.equal(isRtl('ur'), true)
  assert.equal(isRtl('ar'), true)
  assert.equal(isRtl('en-IN'), false)
  assert.equal(isRtl('x-rtl', [{ ...custom, code: 'x-rtl', rtl: true }]), true)
})

test('langLabel shows native name and English name', () => {
  assert.match(langLabel('kn'), /ಕನ್ನಡ/)
  assert.match(langLabel('kn'), /Kannada/)
  assert.match(langLabel('x-tulu', [custom]), /ತುಳು/)
  assert.equal(langLabel('unknown-code'), 'unknown-code')
})

test('every script maps to a font entry', () => {
  for (const script of SCRIPTS) assert.ok(script in SCRIPT_FONT_MAP)
  assert.ok(LEARNING_LANGUAGES.every((l) => SCRIPTS.includes(l.script)))
})
