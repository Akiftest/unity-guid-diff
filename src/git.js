import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const MiB = 1024 * 1024
const limit = 16 * MiB
const roots = ['Assets', 'Packages', 'ProjectSettings']
const serialized = /\.(unity|prefab|mat|asset|anim|controller|overridecontroller|playable|mask|spriteatlas(?:v2)?|rendertexture|physicmaterial|physicsmaterial2d|guiskin|preset|mixer|flare|lighting|terrainlayer|fontsettings|shadervariants)$/i

// Keep reads local to Git. Never check out files, run a diff driver or smudge LFS.
function reader(cwd) {
  return function git(args, input, allowMissing = false) {
    const result = spawnSync('git', ['--no-replace-objects', ...args], {
      cwd, input, windowsHide: true, maxBuffer: 128 * MiB,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' }
    })
    if (result.error) throw result.error
    if (allowMissing && result.status === 1) return null
    if (result.status !== 0) throw new Error(result.stderr.toString().trim() || 'Git read failed')
    return result.stdout
  }
}

function revision(git, name, optional = false) {
  if (!name || name.startsWith('-')) throw new Error('Expected a Git revision')
  const sha = git(['rev-parse', '--verify', '--quiet', '--end-of-options', name + '^{commit}'], null, true)
  if (!sha && !optional) throw new Error('Cannot resolve revision ' + name + '. Check the name and fetch the required history.')
  if (!sha) {
    // A genuinely unborn branch has no commit yet.
    git(['symbolic-ref', '-q', 'HEAD'])
    return null
  }
  return sha.toString().trim()
}

function listing(git, ref) {
  const files = new Map()
  if (ref === null) return files
  const index = ref === 'index'
  const args = index ? ['ls-files', '--stage', '-z'] : ['ls-tree', '-rz', ref]
  const records = git([...args, '--', ...roots]).toString().split('\0')
  for (const row of records) {
    if (!row) continue
    const tab = row.indexOf('\t')
    const [mode, second, third] = row.slice(0, tab).split(' ')
    const path = row.slice(tab + 1)
    if (index && third !== '0') throw new Error('Resolve the merge conflict first in ' + path)
    if (path.includes('\uFFFD')) throw new Error('Cannot safely decode a Git path as UTF-8')
    if (!mode.startsWith('100')) continue
    if (path.split('/').some(p => p.startsWith('.') || p === 'CVS' || /(?:~|\.tmp)(?:\.meta)?$/i.test(p))) continue
    files.set(path, index ? second : third)
  }
  return files
}

function batches(git, ids, consume) {
  const info = git(['cat-file', '--batch-check'], ids.join('\n') + '\n').toString().trimEnd()
  let group = []
  let total = 0
  function flush() {
    if (!group.length) return
    const data = git(['cat-file', '--batch'], group.join('\n') + '\n')
    let offset = 0
    for (const id of group) {
      const end = data.indexOf(10, offset)
      const [key, type, size] = data.toString('ascii', offset, end).split(' ')
      if (id !== key || type !== 'blob' || end < 0 || data[end + 1 + Number(size)] !== 10) {
        throw new Error('Incomplete Git blob ' + id)
      }
      consume(id, data.subarray(end + 1, end + 1 + Number(size)))
      offset = end + 2 + Number(size)
    }
    total = 0
    group = []
  }
  for (const line of info.split('\n')) {
    const [id, type, bytes] = line.split(' ')
    if (type !== 'blob') throw new Error('Missing Git blob ' + id + '. Fetch the full history first.')
    if (Number(bytes) > limit) {
      consume(id, null)
      continue
    }
    if (total + Number(bytes) > 32 * MiB || group.length >= 4096) flush()
    total += Number(bytes)
    group.push(id)
  }
  flush()
}

export function snapshots({ project = '.', base = 'HEAD', target = 'index' }, parse) {
  const git = reader(resolve(project))
  git(['rev-parse', '--show-toplevel'])
  const old = revision(git, base, base === 'HEAD' && target === 'index')
  const next = target === 'index' ? target : revision(git, target)
  const before = listing(git, old)
  const after = listing(git, next)
  if (![...before.keys(), ...after.keys()].some(p => p.startsWith('Assets/'))) {
    throw new Error('No tracked Assets/ files in either snapshot. Run from a Unity project or pass --project DIR.')
  }

  // Each unique blob is read once even when present in both snapshots.
  const needed = new Set()
  for (const files of [before, after]) {
    for (const [path, id] of files) {
      if (path.endsWith('.meta') || serialized.test(path)) needed.add(id)
    }
  }
  const cache = new Map()
  if (needed.size) batches(git, [...needed], (id, bytes) => {
    let reason
    if (!bytes) reason = 'larger than 16 MiB'
    else if (bytes.includes(0)) reason = 'binary'
    else if (bytes.subarray(0, 50).toString().startsWith('version https://git-lfs.github.com/spec/')) reason = 'Git LFS pointer'
    cache.set(id, reason ? { reason } : parse(bytes.toString('utf8')))
  })
  function snapshot(files) {
    return new Map([...files].map(([path, id]) => [
      path, { id, ...((path.endsWith('.meta') || serialized.test(path)) && cache.get(id)) }
    ]))
  }
  return { base: old ?? 'empty', target: next, before: snapshot(before), after: snapshot(after) }
}
