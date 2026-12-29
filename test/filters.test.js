import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compare, parse } from '../src/unity.js'
import { demo } from '../src/demo.js'

test('references in ProjectSettings are traced to their property', () => {
  const x = demo()
  x.after.set('ProjectSettings/GraphicsSettings.asset', parse('  m_Pipeline: {fileID: 1, guid: ' + 'a'.repeat(32) + '}'))
  const refs = compare(x).issues[0].references
  assert.equal(refs.length, 2)
  assert.equal(refs[1].field, 'm_Pipeline')
})

test('an embedded package can supply a previously local GUID', () => {
  const x = demo()
  x.after.set('Packages/com.example.lib/Glass.mat', x.before.get('Assets/Glass.mat'))
  x.after.set('Packages/com.example.lib/Glass.mat.meta', x.before.get('Assets/Glass.mat.meta'))
  assert.deepEqual(compare(x).issues, [])
})

test('only new metadata problems fail the comparison', () => {
  const x = demo()
  x.before.delete('Assets/Harbor.unity.meta')
  x.after.delete('Assets/Harbor.unity.meta')
  assert.deepEqual(compare(x).issues.map(i => i.code), ['changed-guid'])
})
