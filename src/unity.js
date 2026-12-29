// A narrow reader for Unity's serialized object references. We deliberately
// ignore arbitrary GUID strings, internal fileIDs, and registry package IDs.
const zero = '0'.repeat(32)
const header = /^--- !u!\d+ &(-?\d+)/
const fieldStart = /^(\s*)(?:-\s+)?([\w.<>-]+):\s*(.*)$/

export function parse(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const definitions = []
  const objects = new Map()
  const refs = []
  let doc = {}
  let folder = false
  let conflict = false
  let blockIndent = -1
  let listKey = ''
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue
    if (/^(?:<{7}|={7}|>{7})(?: |$)/.test(line)) conflict = true
    if (blockIndent >= 0 && line.search(/\S/) > blockIndent) continue
    blockIndent = -1
    const h = header.exec(line)
    if (h) {
      doc = { id: h[1] }
      objects.set(doc.id, doc)
      listKey = ''
      continue
    }
    if (/^guid:/.test(line)) definitions.push(line.slice(5).trim().toLowerCase())
    if (/^folderAsset:\s*yes\s*$/.test(line)) folder = true
    const field = fieldStart.exec(line)
    if (field && /^[|>][+-]?\d*\s*$/.test(field[3])) {
      blockIndent = field[1].length
      continue
    }
    if (field && !field[3]) {
      if (!field[1]) doc.type = field[2]
      listKey = field[2]
    }
    if (field?.[2] === 'm_Name') doc.name = field[3].trim().replace(/^"(.*)"$/, '$1')
    if (!line.includes('{')) continue
    const key = field ? field[2] : listKey
    const value = field ? field[3] : line.replace(/^\s*-\s+/, '')
    if (!value.startsWith('{')) continue
    // Unity occasionally wraps long references after a comma.
    let flow = value
    for (let n = 1; n <= 3 && i + n < lines.length && !flow.includes('}'); n++) {
      if (!/^\s+(?:guid|type|fileID):/.test(lines[i + n])) break
      flow += ' ' + lines[i + n].trim()
    }
    const close = flow.indexOf('}')
    if (close < 0) continue
    const fields = flow.slice(1, close).split(',').map(part => part.trim())
    const fileID = fields.find(s => /^fileID:\s*-?\d+$/.test(s))?.slice(7).trim()
    if (!fileID || fileID === '0') continue
    const guid = fields.find(s => /^guid:\s*[\da-f]{32}$/i.test(s))?.slice(5).trim().toLowerCase()
    if (!guid && key === 'm_GameObject') doc.owner = fileID
    if (!guid || guid === zero) continue
    refs.push({ guid, line: i + 1, field: key || '(list)', doc })
  }
  const guid = definitions.length === 1 && /^[\da-f]{32}$/.test(definitions[0]) &&
    definitions[0] !== zero ? definitions[0] : null
  return {
    guid, folder, conflict,
    refs: refs.map(({ doc, ...ref }) => ({
      ...ref,
      object: objects.get(doc.owner)?.name || doc.name || doc.type || null,
      localId: doc.id || null
    }))
  }
}

function append(map, key, value) {
  if (!map.has(key)) map.set(key, [])
  map.get(key).push(value)
}

function catalog(files) {
  const assets = new Map()
  const owners = new Map()
  const problems = new Map()
  const unread = new Map()
  const uses = new Map()
  function add(code, path, hint) {
    problems.set(code + '\0' + path, { code, path, hint })
  }
  const directories = new Set()
  for (const path of files.keys()) {
    let i = path.lastIndexOf('/')
    while (i > 0 && !directories.has(path.slice(0, i))) {
      directories.add(path.slice(0, i))
      i = path.lastIndexOf('/', i - 1)
    }
  }
  for (const [path, item] of files) {
    const meta = path.endsWith('.meta')
    const asset = meta ? path.slice(0, -5) : path
    if (item.reason) unread.set(path, item.reason)
    if (item.conflict) add('conflict', path, 'Resolve the merge markers before opening Unity.')
    if (!meta && path.startsWith('Assets/') && !files.has(path + '.meta')) {
      add('missing-meta', path, 'Stage the matching .meta from Unity together with this asset.')
    }
    if (meta) {
      if (!item.folder && !files.has(asset) && !directories.has(asset)) {
        add('orphan-meta', path, 'Check for a missing asset or a rename that left its .meta behind.')
        continue
      }
      if (item.reason) continue
      if (!item.guid || item.conflict) {
        add('invalid-meta', path, 'Recover a clean .meta with exactly one nonzero top-level GUID.')
        continue
      }
      assets.set(asset, item.guid)
      append(owners, item.guid, asset)
    }
    for (const ref of item.refs ?? []) append(uses, ref.guid, { path, asset, ...ref })
  }
  return { assets, owners, uses, problems, unread }
}

// Breadth-first reverse traversal gives one shortest example per affected
// scene. A prefab cycle or many references to the same material cannot loop.
function scenes(guid, current) {
  const queue = [guid]
  const seen = new Set(queue)
  const previous = new Map()
  const paths = new Map()
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]
    for (const ref of current.uses.get(id) ?? []) {
      if (/\.unity$/i.test(ref.asset) && !paths.has(ref.asset)) {
        const path = [ref.asset]
        let cursor = id
        while (previous.has(cursor)) {
          const step = previous.get(cursor)
          path.push(step.asset)
          cursor = step.id
        }
        paths.set(ref.asset, path)
      }
      const parent = current.assets.get(ref.asset)
      if (parent && !seen.has(parent) && current.owners.get(parent).length === 1) {
        seen.add(parent)
        previous.set(parent, { id, asset: ref.asset })
        queue.push(parent)
      }
    }
  }
  return [...paths.values()]
}

export function compare({ base, target, before, after }) {
  const old = catalog(before)
  const current = catalog(after)
  const issues = []
  const skipped = []
  for (const [key, issue] of current.problems) {
    if (!old.problems.has(key)) issues.push(issue)
  }
  for (const [guid, paths] of current.owners) {
    const previous = old.owners.get(guid) ?? []
    if (paths.length > 1 && paths.some(p => !previous.includes(p))) {
      issues.push({ code: 'duplicate-guid', guid, path: paths[0], paths,
        hint: 'Check copied .meta files and keep the original ID on the intended asset.' })
    }
  }
  for (const [guid, paths] of old.owners) {
    const references = current.uses.get(guid)
    if (current.owners.has(guid) || !references?.length) continue
    if (paths.some(p => current.unread.has(p + '.meta'))) continue
    const path = paths[0]
    const replacement = current.assets.get(path) ?? null
    const candidates = []
    if (!after.has(path) && before.has(path)) {
      for (const [candidate, value] of after) {
        if (!before.has(candidate) && value.id === before.get(path).id && current.assets.has(candidate)) {
          candidates.push(candidate)
        }
      }
    }
    issues.push({
      code: replacement ? 'changed-guid' : 'lost-guid',
      path, guid, previousOwners: paths, replacement, candidates, references,
      scenes: scenes(guid, current),
      hint: replacement
        ? 'Compare the old and new .meta. Preserve the original GUID if this is the same asset.'
        : 'Restore the original asset and .meta together, or update the listed references in Unity.'
    })
  }
  for (const [side, data] of [['base', old], ['target', current]]) {
    for (const [path, reason] of data.unread) skipped.push({ side, path, reason })
  }
  return { base, target, assets: current.assets.size, issues, skipped }
}
