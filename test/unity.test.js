import test from 'node:test'
import assert from 'node:assert/strict'
import { parse, compare } from '../src/unity.js'
import { format } from '../src/report.js'
import { demo } from '../src/demo.js'

const a = 'a'.repeat(32)
const b = 'b'.repeat(32)
const c = 'c'.repeat(32)
const ref = id => '  item: {fileID: 101, guid: ' + id + ', type: 3}'
const meta = guid => parse('fileFormatVersion: 2\nguid: ' + guid)
const codes = example => compare(example).issues.map(i => i.code)

test('demo points at a single field and traces from a scene to a material', () => {
  const result = compare(demo())
  assert.equal(result.issues.length, 1)
  const issue = result.issues[0]
  assert.equal(issue.code, 'changed-guid')
  assert.equal(issue.guid, a)
  assert.equal(issue.replacement, 'd'.repeat(32))
  assert.deepEqual(issue.scenes, [['Assets/Harbor.unity', 'Assets/Beacon.prefab']])
  assert.deepEqual(issue.references[0], {
    path: 'Assets/Beacon.prefab', asset: 'Assets/Beacon.prefab', line: 8,
    object: 'Lens', localId: '102', field: 'm_Materials', guid: a
  })
  assert.match(format(result), /Beacon.prefab:8  Lens \/ m_Materials/)
})

test('BOM, CRLF, long IDs, forward owners, reordered fields and wrapped references', () => {
  const info = parse([
    '\uFEFF--- !u!114 &-999999999999999991',
    'MonoBehaviour:', '  m_GameObject: {fileID: 1234567890123456789}',
    '  m_Script: {type: 3, fileID: -456,', '    guid: ' + a.toUpperCase() + '}',
    '--- !u!1 &1234567890123456789', 'GameObject:', '  m_Name: "West door"'
  ].join('\r\n'))
  assert.deepEqual(info.refs, [{ line: 4, guid: a, field: 'm_Script', object: 'West door', localId: '-999999999999999991' }])
})

test('ignores nulls, text, comments, local references and custom GUID fields', () => {
  const info = parse([
    '  m_Script: {fileID: 0, guid: ' + a + ', type: 3}',
    '  message: "{fileID: 1, guid: ' + a + '}"', '  m_GameObject: {fileID: 1}',
    '  other: {guid: ' + a + '}', '  # ' + ref(a), ref('0'.repeat(32)),
    '  note: |-', '  ' + ref(c)
  ].join('\n'))
  assert.deepEqual(info.refs, [])
})

test('validates top-level definitions only', () => {
  assert.equal(parse('\uFEFFguid: ' + b + '\n  guid: ' + c).guid, b)
  for (const id of [a + '0', '0'.repeat(32), 'bad', a + '\nguid: ' + a]) assert.equal(meta(id).guid, null)
})

test('GUID-preserving move has no impact', () => {
  const x = demo()
  for (const suffix of ['', '.meta']) {
    const key = 'Assets/Glass.mat' + suffix
    x.after.set('Assets/New name.mat' + suffix, x.before.get(key))
    x.after.delete(key)
  }
  assert.deepEqual(codes(x), [])
})

test('identical content under a new GUID suggests a rename', () => {
  const x = demo()
  for (const suffix of ['', '.meta']) {
    const key = 'Assets/Glass.mat' + suffix
    x.after.set('Assets/New name.mat' + suffix, x.after.get(key))
    x.after.delete(key)
  }
  const [issue] = compare(x).issues
  assert.equal(issue.code, 'lost-guid')
  assert.deepEqual(issue.candidates, ['Assets/New name.mat'])
})

test('updated references and never-local package GUIDs do not produce alerts', () => {
  const x = demo()
  x.after.set('Assets/Beacon.prefab', parse(ref('d'.repeat(32)) + '\n' + ref('9'.repeat(32))))
  assert.deepEqual(codes(x), [])
})

test('an orphaned .meta cannot hide a missing referenced asset', () => {
  const x = demo()
  x.after.set('Assets/Glass.mat.meta', meta(a))
  x.after.delete('Assets/Glass.mat')
  assert.deepEqual(codes(x), ['orphan-meta', 'lost-guid'])
})

test('reports missing pairs and bad metadata, ignores valid empty folder metadata', () => {
  const x = demo()
  x.after = new Map(x.before)
  x.after.set('Assets/A.cs', {})
  x.after.set('Assets/B.png', {})
  x.after.set('Assets/B.png.meta', meta('bad'))
  x.after.set('Assets/Empty.meta', parse('guid: ' + 'f'.repeat(32) + '\nfolderAsset: yes'))
  assert.deepEqual(codes(x), ['missing-meta', 'invalid-meta'])
})

test('duplicate GUIDs are reported once and pre-existing issues are suppressed', () => {
  const x = demo()
  x.after = new Map(x.before)
  x.after.set('Assets/Copy.mat', {})
  x.after.set('Assets/Copy.mat.meta', meta(a))
  assert.deepEqual(codes(x), ['duplicate-guid'])
  x.before = new Map(x.after)
  assert.deepEqual(codes(x), [])
})

test('cycles terminate and shortest scene chain wins', () => {
  const x = demo()
  const d = 'e'.repeat(32)
  x.after.set('Assets/Beacon.prefab', parse(ref(a) + '\n' + ref(d)))
  x.after.set('Assets/Loop.prefab', parse(ref(b)))
  x.after.set('Assets/Loop.prefab.meta', meta(d))
  x.after.set('Assets/Harbor.unity', parse(ref(b) + '\n' + ref(d)))
  x.after.set('Assets/Other.unity', parse(ref(d)))
  x.after.set('Assets/Other.unity.meta', meta('f'.repeat(32)))
  assert.deepEqual(compare(x).issues[0].scenes, [
    ['Assets/Harbor.unity', 'Assets/Beacon.prefab'],
    ['Assets/Other.unity', 'Assets/Loop.prefab', 'Assets/Beacon.prefab']
  ])
})

test('reports unresolved merge markers and suppresses untrusted replacement metadata', () => {
  const x = demo()
  x.after.set('Assets/Glass.mat.meta', parse('<<<<<<< HEAD\nguid: ' + a + '\n=======\nguid: ' + c + '\n>>>>>>> main'))
  assert.deepEqual(codes(x), ['conflict', 'invalid-meta', 'lost-guid'])
})

test('skipped metadata cannot prove a GUID was removed', () => {
  const x = demo()
  x.after.set('Assets/Glass.mat.meta', { reason: 'binary' })
  assert.deepEqual(codes(x), [])
  assert.equal(compare(x).skipped.length, 1)
})

test('plain output cannot embed terminal controls or additional log lines', () => {
  const x = demo()
  x.after.set('Assets/\x1b[1mBad\n::error::a.png', {})
  const s = format(compare(x))
  assert.doesNotMatch(s, /\x1b|\n::error/)
})
