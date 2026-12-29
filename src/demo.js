import { parse } from './unity.js'

// Tiny, synthetic excerpts, independent of the working directory.
export function demo() {
  const material = 'a'.repeat(32)
  const prefab = 'b'.repeat(32)
  const before = new Map()
  const put = (path, body) => before.set('Assets/' + path, { id: body, ...parse(body) })
  put('Glass.mat', 'Material:\n  m_Name: Glass')
  put('Glass.mat.meta', 'guid: ' + material)
  put('Beacon.prefab', [
    '--- !u!1 &101', 'GameObject:', '  m_Name: Lens',
    '--- !u!23 &102', 'MeshRenderer:', '  m_GameObject: {fileID: 101}',
    '  m_Materials:', '  - {fileID: 2100000, guid: ' + material + ', type: 2}'
  ].join('\n'))
  put('Beacon.prefab.meta', 'guid: ' + prefab)
  put('Harbor.unity', [
    '--- !u!1001 &42', 'PrefabInstance:',
    '  m_SourcePrefab: {fileID: 100100000, guid: ' + prefab + ', type: 3}'
  ].join('\n'))
  put('Harbor.unity.meta', 'guid: ' + 'c'.repeat(32))
  const after = new Map(before)
  const changed = 'guid: ' + 'd'.repeat(32)
  after.set('Assets/Glass.mat.meta', { id: changed, ...parse(changed) })
  return { base: 'original', target: 'regenerated', before, after }
}
