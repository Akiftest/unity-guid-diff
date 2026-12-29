# Unity GUID Diff

[![Tests](https://github.com/Akiftest/unity-guid-diff/actions/workflows/test.yml/badge.svg)](https://github.com/Akiftest/unity-guid-diff/actions/workflows/test.yml) · [MIT](LICENSE) · Node.js 20+ · Git 2.30+

**Find the Unity references your next commit would break.** Check the actual Git staging area, including files you staged and later fixed only on disk. No Unity installation, project upload or npm dependencies required.

A teammate moves a material and Unity regenerates its `.meta`. The scene looks untouched in the diff. Which prefab needs attention?

```text
[changed-guid] Referenced asset changed GUID  Assets/Glass.mat
  GUID  aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa -> dddddddddddddddddddddddddddddddd
  Used at  Assets/Beacon.prefab:8  Lens / m_Materials
  Scene  Assets/Harbor.unity -> Assets/Beacon.prefab -> Assets/Glass.mat
  Compare the old and new .meta. Preserve the original GUID if this is the same asset.
```

The report names the GameObject when available, the serialized field, its line number and one shortest dependency path from each affected scene.

## Try it in a minute

Clone this tool **outside** your Unity project. The demo uses synthetic data in memory.

```sh
git clone https://github.com/Akiftest/unity-guid-diff.git
cd unity-guid-diff
node cli.js --demo
```

After staging changes in a Unity project, point the tool at the folder containing `Assets/`.

```sh
node cli.js --project "../My Game"
```

To check a commit already on your branch, compare it with its parent.

```sh
node cli.js --project "../My Game" --base HEAD~1 --target HEAD
```

The tool reads Git objects and never edits a project, stages files or starts Unity. An unstaged fix won't change the report until you stage it. Run again after staging.

## What gets flagged

| Finding | What to check |
| --- | --- |
| `changed-guid` | The original ID is still referenced. Compare the old and new metadata before restoring the intended ID. |
| `lost-guid` | A referenced ID disappeared. Look for identical new files in the report, or update the listed fields in Unity. |
| `duplicate-guid` | Multiple paths claim one ID. Look for a copied asset with a copied sidecar. |
| `missing-meta` / `orphan-meta` | An asset and its sidecar may have been staged separately. |
| `invalid-meta` / `conflict` | Inspect malformed IDs or leftover merge markers. |

A move that keeps the GUID works. A deliberate removal works when no scanned references remain. Existing metadata issues are compared by kind and path, so an old issue doesn't block an unrelated change.

## Check pull requests

Save the following as `.github/workflows/unity-references.yml` in your Unity repository. The workflow compares the base commit with GitHub's proposed merge result. Full history makes both available. Set `project` to the project directory if it sits below the repository root.

```yaml
name: Unity references
on: pull_request
permissions:
  contents: read
jobs:
  references:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          package-manager-cache: false
      - uses: Akiftest/unity-guid-diff@0c58189de939ec1a7381085fd81624a8c0a74f6a
        with:
          base: ${{ github.event.pull_request.base.sha }}
          target: HEAD
          project: .
```

The composite action needs Bash, Git and Node.js. Set `strict: 'true'` to make skipped files fail the check.

## CLI reference

| Option | Default | Purpose |
| --- | --- | --- |
| `--project DIR` | Current directory | Select one Unity project, including a nested project. |
| `--base REF` | `HEAD` | Start at a local revision. An unborn branch uses an empty baseline for a staged check. |
| `--target REF` | Staged index | Use a second local revision. |
| `--json` | Off | Get all direct references, scene chains, rename candidates and skipped files. |
| `--strict` | Off | Exit with code 2 when a supported file cannot be scanned. |
| `--demo` | Off | Run the example above and exit successfully. |

Exit codes are **0** for no new findings, **1** for findings and **2** for a usage, Git or strict coverage error. Code 2 takes priority. Text output shows the first ten references and scene chains per issue. JSON includes every match. A JSON scene chain ends with the direct consumer. Append the issue's `path` to display the original asset.

## How it works and where it stops

1. Read the two Git listings. Fetch each unique supported blob once using batched Git reads. A clean working directory isn't required.
2. Map top-level `.meta` GUIDs to assets. Parse Unity text references containing a nonzero `fileID` and a GUID. Match components to their GameObjects through local IDs.
3. Look for IDs that resolved in the base and disappeared in the target. Follow remaining references backwards through prefabs and other assets to scenes. Cycles terminate.

**Coverage matters.** The scanner checks tracked files in `Assets`, `Packages` and `ProjectSettings`. Missing sidecar checks apply to asset files under `Assets`. Folder sidecars can exist for empty folders. Hidden paths, ignored temporary names, symlinks and submodule entries are skipped. See the [extension list](src/git.js).

- The reader recognizes common Unity text mappings. It does not evaluate scripts, addressable keys, arbitrary YAML, binary serialization, or changes to subasset file IDs.
- GUIDs absent from both snapshots may belong to external packages. They are intentionally ignored. A new typo pointing at an unknown GUID can therefore go undetected.
- Supported blobs over 16 MiB, binary data containing NUL bytes and Git LFS pointers appear in `skipped`. The comparison sees committed LFS pointers even if the checkout has hydrated files.
- Dependencies are potential impacts. A scene may override a prefab field at runtime. Identical file contents are a rename clue, never a reason to rewrite metadata automatically.

## Contribute

Run `node --test` from this directory. See [contributing](CONTRIBUTING.md) for how to add a small regression case. The [Unity manual on asset metadata](https://docs.unity3d.com/2022.3/Documentation/Manual/AssetMetadata.html) explains why keeping each asset together with its `.meta` matters.

Independent community tool. Licensed under [MIT](LICENSE).
