# Contributing to Unity GUID Diff

Use a current Node.js release and Git. No package installation or Unity license is required.

```sh
node --test
node cli.js --demo
```

The parser and reverse reference graph live in `src/unity.js`. Git snapshot and blob reads live in `src/git.js`. The default report is formatted in `src/report.js`.

## Report a missed reference or false alarm

Include your OS, Git and Node versions, Unity version, the command and the expected and actual result. Trim any JSON output to the relevant fields. Replace private names, paths and GUIDs consistently. A tiny before/after pair is more useful than an entire game.

## Send a change

1. Start with a failing case. Parser tests use minimal text excerpts. Git tests build disposable repositories under the system temporary directory.
2. Include a nearby case that must stay quiet. For example, test a move with its original sidecar alongside a move that regenerates its GUID.
3. Preserve the read-only behavior. Use Git arguments as data, keep tests offline and avoid checking in third-party assets.
4. Run the full suite. Explain what changed in the report, including any impact on exit codes or JSON.

Useful contributions include small examples of Unity text layouts the parser misses, tests for other project structures and performance measurements on large repositories. Share only original or appropriately licensed examples.
