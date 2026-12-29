import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('Hardware Garage retains manufacturer and Fanatec settings definitions', () => {
  const source = readFileSync(new URL('../src/V5.jsx', import.meta.url), 'utf8')
  assert.match(source, /const\s+brands\s*=/)
  assert.match(source, /const\s+fan\s*=/)
})
