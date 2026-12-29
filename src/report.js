const labels = {
  'lost-guid': 'Referenced asset lost its GUID',
  'changed-guid': 'Referenced asset changed GUID',
  'duplicate-guid': 'GUID belongs to multiple assets',
  'invalid-meta': 'Invalid .meta',
  'missing-meta': 'Missing .meta',
  'orphan-meta': 'Orphan .meta',
  conflict: 'Unresolved merge markers'
}

// Repo paths and object names can contain terminal controls and newlines.
export function safe(value) {
  return String(value).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, c => JSON.stringify(c).slice(1, -1).replace(/[\x7f-\x9f\u2028\u2029]/g, '?'))
}

export function format(report) {
  const lines = []
  const out = (...args) => lines.push(args.map(safe).join(''))
  const short = s => /^[a-f0-9]{40,64}$/.test(s) ? s.slice(0, 10) : s
  out('Unity GUID Diff  |  ', short(report.base), ' -> ', short(report.target))
  for (const issue of report.issues) {
    out()
    out('[', issue.code, '] ', labels[issue.code], '  ', issue.path)
    if (issue.guid) out('  GUID  ', issue.guid, issue.replacement ? ' -> ' + issue.replacement : '')
    for (const path of issue.paths?.slice(1) ?? []) out('  Also  ', path)
    for (const path of issue.candidates ?? []) out('  Identical new file  ', path)
    for (const ref of issue.references?.slice(0, 10) ?? []) {
      out('  Used at  ', ref.path, ':', ref.line, '  ', ref.object ? ref.object + ' / ' : '', ref.field)
    }
    if (issue.references?.length > 10) out('  ... ', issue.references.length - 10, ' more references (see --json)')
    for (const path of issue.scenes?.slice(0, 10) ?? []) out('  Scene  ', [...path, issue.path].join(' -> '))
    if (issue.scenes?.length > 10) out('  ... ', issue.scenes.length - 10, ' more scenes (see --json)')
    out('  ', issue.hint)
  }
  if (report.skipped.length) {
    out()
    out('Incomplete scan. Skipped ', report.skipped.length, ' file occurrence(s) across both snapshots.')
    for (const skip of report.skipped.slice(0, 5)) out('  ', skip.side, '  ', skip.path, ' (', skip.reason, ')')
    if (report.skipped.length > 5) out('  See --json for the full list.')
  }
  out()
  out(report.assets, ' indexed GUID(s), ', report.issues.length, ' new issue(s).')
  return lines.join('\n')
}
