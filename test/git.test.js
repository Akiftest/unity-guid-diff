import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../cli.js', import.meta.url))
const a = '1'.repeat(32)
const b = '2'.repeat(32)
const c = '3'.repeat(32)
const meta = 'Assets/My Script.cs.meta'
const scene = 'Assets/Room.unity'

function fixture(t, sub = '') {
  const root = mkdtempSync(join(tmpdir(), 'guid diff '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, sub)
  mkdirSync(cwd, { recursive: true })
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' }
  for (const name of ['GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_DIR', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY']) delete env[name]
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Local Test')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'core.autocrlf', 'false')
  const put = (path, value) => {
    const full = join(cwd, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, value)
  }
  const save = () => {
    git('add', '-A')
    git('commit', '-qm', 'Fixture')
  }
  const run = (code, ...args) => {
    const result = spawnSync(process.execPath, [cli, '--project', cwd, ...args], { cwd: root, env, encoding: 'utf8' })
    assert.equal(result.status, code, result.stderr + result.stdout)
    return result.stdout ? JSON.parse(result.stdout) : result.stderr
  }
  const setup = () => {
    put(meta, 'guid: ' + a)
    put('Assets/My Script.cs', 'class Example {}')
    put(scene, '--- !u!114 &102\nMonoBehaviour:\n  m_Script: {fileID: 11500000, guid: ' + a + ', type: 3}')
    put(scene + '.meta', 'guid: ' + b)
    save()
  }
  return { git, put, save, run, setup }
}

test('staging remains separate from the worktree and checks leave Git unchanged', t => {
  const { git, run, put, setup } = fixture(t)
  setup()
  put(meta, 'guid: ' + c)
  assert.deepEqual(run(0, '--json').issues, [])
  git('add', '--', meta)
  put(meta, 'guid: ' + a)
  const status = git('status', '--porcelain')
  const index = git('write-tree')
  const report = run(1, '--json')
  assert.equal(report.issues[0].code, 'changed-guid')
  assert.equal(report.issues[0].references[0].line, 3)
  assert.equal(git('write-tree'), index)
  assert.equal(git('status', '--porcelain'), status)
})

test('committed revisions in a nested project do not mix sibling projects', t => {
  const { git, run, put, setup, save } = fixture(t, 'games/Tiny World')
  setup()
  put('../../Assets/other.cs', 'unrelated')
  put(meta, 'guid: ' + c)
  save()
  const report = run(1, '--base', 'HEAD~1', '--target', 'HEAD', '--json')
  assert.equal(report.issues.length, 1)
  assert.equal(report.issues[0].path, 'Assets/My Script.cs')
  assert.equal(report.target, git('rev-parse', 'HEAD'))
  assert.deepEqual(run(0, '--json').issues, [])
})

test('first commit detects missing metadata and handles non-ASCII names', t => {
  const { git, run, put } = fixture(t)
  put('Assets/Éclair 2.png', 'x')
  git('add', '-A')
  const result = run(1, '--json')
  assert.equal(result.base, 'empty')
  assert.equal(result.issues[0].path, 'Assets/Éclair 2.png')
})

test('supports mixed content and makes incomplete coverage visible', t => {
  const { git, run, put, setup } = fixture(t)
  setup()
  const bodies = [
    Buffer.from([1, 0, 2]),
    'version https://git-lfs.github.com/spec/v1\noid sha256:' + 'a'.repeat(64) + '\nsize 56\n',
    Buffer.alloc(16 * 1024 * 1024 + 1, 65)
  ]
  bodies.forEach((body, i) => {
    put('Assets/data' + i + '.asset', body)
    put('Assets/data' + i + '.asset.meta', 'guid: ' + String(4 + i).repeat(32))
  })
  git('add', '-A')
  const report = run(0, '--json')
  assert.deepEqual(report.skipped.map(s => s.reason), ['binary', 'Git LFS pointer', 'larger than 16 MiB'])
  assert.deepEqual(run(2, '--json', '--strict'), report)
})

test('bad revisions, options and wrong projects fail with a useful diagnostic', t => {
  const { run, git, put } = fixture(t)
  put('notes.txt', 'not a Unity project')
  git('add', '-A')
  assert.match(run(2), /No tracked Assets/)
  assert.match(run(2, '--base', 'missing-ref'), /Git read failed|revision|missing-ref/i)
  assert.match(run(2, '--base=--help'), /Expected a Git revision/)
  assert.match(run(2, '--unknown-flag'), /unknown/i)
})

test('a real unmerged Git index fails instead of pretending to scan', t => {
  const { git, put, run, setup, save } = fixture(t)
  setup()
  git('switch', '-qc', 'other')
  put(meta, 'guid: ' + c)
  save()
  git('switch', '-q', 'main')
  put(meta, 'guid: ' + '4'.repeat(32))
  save()
  assert.throws(() => git('merge', 'other'))
  assert.match(run(2), /Resolve the merge conflict/)
})

test('demo works without any Unity files', () => {
  const report = execFileSync(process.execPath, [cli, '--demo', '--json'], { encoding: 'utf8' })
  assert.equal(JSON.parse(report).issues[0].scenes[0][0], 'Assets/Harbor.unity')
})
