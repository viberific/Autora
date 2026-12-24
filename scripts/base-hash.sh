#!/usr/bin/env bash
# One hash for everything the prebuilt base image depends on.
#
# The base image (Dockerfile.base) holds the two Rust stages and the five
# npm installs -- 12 of the 15 minutes in a release build. None of that changes
# when the app does, so it is built once per hash of the files below and then
# reused by every release that follows.
#
# The release workflow and the base workflow both call this script, so the two
# can never disagree about which base a commit needs: if this prints a hash and
# an image tagged base-<arch>-<hash> exists, the release uses it; if it does
# not, the release builds the full image instead. Nothing has to be kept in
# step by hand.
#
# What is in the hash, and why:
#   Dockerfile.base                    where those stages are written
#   package.json, package-lock.json    the app's own dependencies (not its version)
#   <editor>/package.json and lock     the four editors' dependencies
#   gdevelop-editor/patches            put on its dependencies as they are installed
#   office/PIN.json, photo/PIN.json    the commits the two Rust programs build from
#   photo/overlay, caret.js            Autora's own part of the picture editor, which
#                                      is compiled into it in the base
#   build-office.mjs, build-photo.mjs  how the two are built
#
# That is every file Dockerfile.base copies, and tests/dockerfiles.test.ts holds
# the two together: one left out here would go into every later release as it was
# the first time. What is deliberately not here is every other source file: src/,
# server/, office/shim/ and the other editors' own code are copied in by the
# release build, not the base, so changing them must not force a base rebuild.
set -euo pipefail
cd "$(dirname "$0")/.."

files=(
  Dockerfile.base
  package.json
  package-lock.json
  spectra-editor/package.json
  spectra-editor/package-lock.json
  opencut-editor/package.json
  opencut-editor/package-lock.json
  gdevelop-editor/package.json
  gdevelop-editor/package-lock.json
  autora-3d/package.json
  autora-3d/package-lock.json
  office/PIN.json
  scripts/build-office.mjs
  scripts/build-photo.mjs
  src/frames/caret.js
)
# Whole folders, in an order that does not depend on the machine's language.
while IFS= read -r f; do files+=("$f"); done < <(find photo gdevelop-editor/patches -type f | LC_ALL=C sort)

for f in "${files[@]}"; do
  if [ ! -f "$f" ]; then
    echo "base-hash: required file missing: $f" >&2
    exit 2
  fi
done

# The app's own version is left out of package.json and package-lock.json.
# Every release raises it, and nothing in the base depends on it: `npm ci`
# installs the same packages whatever the version says. Counted in, it gave
# every release a new hash, so the release looked for a base that did not exist
# yet and built the whole image (30-40 minutes) instead of the 9-minute build
# on a prebuilt base. Every other field, scripts and dependencies included,
# still counts.
without_version() {
  node -e '
    const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    delete j.version;
    if (j.packages && j.packages[""]) delete j.packages[""].version;
    process.stdout.write(JSON.stringify(j) + "\n");
  ' "$1"
}

# One stream in a fixed order: the same content always gives the same hash,
# and appending a file later changes it (which is what should happen).
for f in "${files[@]}"; do
  case "$f" in
    package.json|package-lock.json) without_version "$f" ;;
    *) cat -- "$f" ;;
  esac
done | sha256sum | cut -c1-12
