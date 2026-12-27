# Releasing PACT

This checklist is for cutting a tagged PACT release and verifying it after
publication. It covers the current pre-1.0 line, starting with `v0.1.0`.

## Versioning policy

- While on `0.1.x`, releases are fixes only: bug fixes, documentation, tests and
  release or CI maintenance that do not change the plan format or add user-facing
  capabilities.
- Substantive new capabilities or compatibility-affecting changes go to a later
  `0.x` minor release (`0.2.0`, and so on), with the plan schema kept readable
  and any migration noted in the changelog and release notes.
- Tags are annotated and named `vMAJOR.MINOR.PATCH`. Do not move or replace a
  published tag.

## Before tagging

### 1. Confirm a clean, green main

- Fetch `origin/main`, check out `main`, and fast-forward to the commit you
  intend to release. `git status --short` must be empty.
- Confirm the required CI checks are green on that exact commit. Do not tag a
  branch, an unmerged pull request or a commit that is not the tip of `main`.

### 2. Check CI on Node 24 and the current LTS

- Confirm the test workflow ran on Node 24 and the current LTS, and every
  required job passed.
- Confirm the browser-measured tests executed rather than skipped. Inspect the
  job output for browser test names and for any skip message about missing
  Chrome or Chromium. A skipped browser test is not a pass.

### 3. Check plan schema compatibility

- Open a plan saved by the previous release with the release candidate. For
  `0.1.0`, use the seeded plan and the plan fixtures as the baseline; for later
  releases use a plan saved by the previous tagged release.
- Confirm the plan loads, validates, edits and saves without unknown-field
  refusals or lost records. Run `node --test test/plan.test.mjs test/config.test.mjs`.
- If the plan shape changed, verify the previous shape is still read or migrated,
  and add the compatibility note to the changelog.

### 4. Check documentation and Help links

- Run `node --test test/docs.test.mjs test/help.test.mjs`. These check the README
  links and anchors, the docs index, page frontmatter, and the Help documents
  and their links.
- Fix any dead link or missing page before proceeding. A full `node --test` run
  must also be green.

### 5. Run the fresh-clone smoke test

- Clone the release commit into a fresh temporary directory outside your working
  checkout. Do not reuse an existing local clone.
- Start it with `node server.mjs` (set `PORT` if needed and `PACT_DATA` if you
  want a throwaway plan file). Open the printed URL.
- Confirm the seeded plan renders, the reports calculate, Help opens and its
  search works, a small edit saves, Undo still works, and no tracked file in the
  clone changes. Stop the server.

### 6. Run the secrets, personal-data and privacy scan

- Check the tracked tree and the diff since the previous release for secrets,
  tokens, credentials, private keys, email addresses, real people or project
  data, local machine paths and private service addresses. Also confirm no
  `data/*.json`, `*.pact.json`, `config.json`, `.env` or credential files are
  tracked. Tokens and names in test fixtures are synthetic.
- Check images included in the release. The README screenshots have been
  confirmed synthetic; any new or updated screenshot must also show synthetic
  data only.
- Reconfirm the privacy statements still hold: local-first data, no telemetry,
  no cloud dependency, and Azure DevOps calls only on explicit operations.
- Keep personal and rollout details out of the changelog, release notes and any
  new documentation.

### 7. Set the changelog date and prepare release notes

- Replace `YYYY-MM-DD` in the `[0.1.0]` heading of [CHANGELOG.md](CHANGELOG.md)
  with the release date, and review that the section lists only user-facing
  capabilities and fixes, with no internal task ids or pull request numbers.
- If the date update creates a new commit, merge it to `main` and repeat steps
  1 and 2 before tagging.
- Draft curated release notes from the `[0.1.0]` section. The notes must describe
  only the `0.1.0` release: no future plans, no unreleased changes and no
  internal identifiers.

## Tag and publish

### 8. Create the annotated tag

- Check out the clean release commit on `main` and confirm `git rev-parse HEAD`
  is the commit whose CI is green.
- Create the annotated tag:

  ```
  git tag -a v0.1.0 -m "PACT 0.1.0"
  ```

- Confirm `git cat-file -t v0.1.0` prints `tag` and `git rev-parse v0.1.0^{}`
  equals the release commit.

### 9. Push the tag

- Push only the tag:

  ```
  git push origin v0.1.0
  ```

- Never force-push or replace a published tag. If the tag is wrong, stop and
  decide with the repository owner before publishing a corrected version.

### 10. Publish the GitHub Release

- Create a GitHub Release from the existing `v0.1.0` tag, titled `PACT 0.1.0`,
  with the curated release notes. Publish it as a normal release, not a draft or
  prerelease.
- Read the published release back and confirm the notes describe only `0.1.0`
  and are complete.

## After publishing

### 11. Verify the remote tag, source archive and fresh clone

- Verify the remote tag and peeled commit:

  ```
  git ls-remote origin refs/tags/v0.1.0 'refs/tags/v0.1.0^{}'
  ```

  The tag ref must exist, be annotated, and peel to the green `main` commit.
- Download the source archive for the tag from GitHub, extract it in a fresh
  temporary directory, and run `node server.mjs`. Confirm the app serves the
  plan, reports and Help without missing files.
- Make a fresh clone at the tag (`git clone --branch v0.1.0 --depth 1 <url>`),
  start it with `node server.mjs`, repeat the smoke check, and confirm no tracked
  files change.
- Confirm the GitHub Release is published, points at `v0.1.0`, and its notes
  match the `0.1.0` changelog entry.
