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
#   package.json, package-lock.json    the app's own dependencies
#   <editor>/package-lock.json         the four editors' dependencies
#   office/PIN.json, photo/PIN.json    the commits the two Rust programs build from
#
# What is deliberately not: any source file. src/, server/, office/shim/ and the
# editors' own code are copied in by the release build, not the base, so
# changing them must not force a base rebuild.
set -euo pipefail
cd "$(dirname "$0")/.."

files=(
  Dockerfile.base
  package.json
  package-lock.json
  spectra-editor/package-lock.json
  opencut-editor/package-lock.json
  gdevelop-editor/package-lock.json
  autora-3d/package-lock.json
  office/PIN.json
  photo/PIN.json
)

for f in "${files[@]}"; do
  if [ ! -f "$f" ]; then
    echo "base-hash: required file missing: $f" >&2
    exit 2
  fi
done

# cat, not a loop of per-file hashes: the order is fixed above, so the same
# content always gives the same hash, and appending a file later changes it
# (which is what should happen).
cat -- "${files[@]}" | sha256sum | cut -c1-12
