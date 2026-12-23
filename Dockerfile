# Base images come through Google's pull-through mirror of Docker Hub's official images
# (mirror.gcr.io/library/<name>), the same images and tags. GitHub's shared runners were being
# refused by Docker Hub itself ("429 Too Many Requests", then a 504 from its login service),
# which failed every release before a line of Autora was built. The mirror needs no login.
# ── stage 0: the Office tools' spreadsheet engine ────────────────────────────
# The Word and PowerPoint half of the Office tools is JavaScript and is built in
# the next stage like everything else. The spreadsheet half is a Rust program
# (GenOffice's, pinned in office/PIN.json) with a C compression library in it,
# so it is built here, on the build machine, for both CPUs the image runs on,
# static against musl: `cargo zigbuild` brings the C cross-compiler (Zig), so
# there is no emulated arm64 build to wait hours for. Only the pin and the
# script are copied in, so this layer is rebuilt when the pin changes and not
# when the app does. It is optional: if it fails to build the image still
# builds, and only the Excel tools are missing (the script says so).
FROM --platform=$BUILDPLATFORM mirror.gcr.io/library/rust:1-bookworm AS office-engine
WORKDIR /build
RUN (apt-get update \
 && apt-get install -y --no-install-recommends python3-pip nodejs git ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && pip install --break-system-packages ziglang \
 && cargo install cargo-zigbuild --locked) \
 || echo "the Office tools' spreadsheet engine could not be set up; the image will build without it"
COPY office/PIN.json office/PIN.json
COPY scripts/build-office.mjs scripts/build-office.mjs
# The folder is made first so the copy out of this stage has something to copy
# even when the engine could not be built.
RUN mkdir -p dist/office/native \
 && node scripts/build-office.mjs --only-sidecar --targets=x86_64-unknown-linux-musl,aarch64-unknown-linux-musl

# ── stage 0b: Autora Photo (PhotoCraft's editor and command line) ───────────
# PhotoCraft is a Rust image editor (photo/PIN.json). Two things come out of it:
# its editor, WebAssembly (the same bytes on either CPU, built once with trunk),
# and its headless command line, which the agent's photo_* tools run, built
# static against musl for both CPUs the image runs on, the same way as the
# Office engine above. Only the pin, the overlay and the script are copied in,
# so this layer is rebuilt when they change and not when the app does. It is
# optional: if it fails to build the image still builds, without Autora Photo.
FROM --platform=$BUILDPLATFORM rust:1-bookworm AS photo
WORKDIR /build
ARG TRUNK_VERSION=0.21.14
RUN (apt-get update \
 && apt-get install -y --no-install-recommends python3-pip nodejs git ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && pip install --break-system-packages ziglang \
 && cargo install cargo-zigbuild --locked \
 && cargo install trunk --locked --version "$TRUNK_VERSION") \
 || echo "Autora Photo's toolchain could not be set up; the image will build without it"
COPY photo/ photo/
COPY src/frames/caret.js src/frames/caret.js
COPY scripts/build-photo.mjs scripts/build-photo.mjs
# The folder is made first so the copy out of this stage has something to copy
# even when the build failed.
RUN mkdir -p dist/photo \
 && node scripts/build-photo.mjs --targets=x86_64-unknown-linux-musl,aarch64-unknown-linux-musl

# ── stage 1: build ───────────────────────────────────────────────────────────
# The app is a Vite bundle and an esbuild'd Express server. Both come out of
# `npm run build` into dist/, so one build stage produces everything the
# runtime needs and none of the toolchain that produced it.
#
# On the machine doing the build, not the one the image is for. Everything it
# produces is JavaScript -- the bundle, and dependencies that are pure JS --
# so an amd64 build is the same bytes as an arm64 one, and running `npm ci`
# and the typecheck under arm64 emulation took minutes when it worked and
# hung the release for hours when it did not.
FROM --platform=$BUILDPLATFORM mirror.gcr.io/library/node:22-alpine AS builder
WORKDIR /build
# git, for the Office tools: they are built from a pinned commit of GenOffice.
RUN apk add --no-cache git

# Dependencies first, from the lockfile alone: this layer is then reused on
# every build that did not change what we depend on, which is most of them.
COPY package.json package-lock.json ./
RUN npm ci
# Spectra's editor, the PDF window's renderer, is a sub-project with its own
# dependencies, installed the same way and for the same reason: a project of
# its own (its own React, Tailwind and pdf.js), pinned by its own lockfile,
# built into dist/spectra-editor. Its source is Spectra's, fetched from the
# commit in spectra/PIN.json and patched by spectra-editor/overlay -- which
# `npm run build` does first (scripts/prepare-spectra-editor.mjs).
COPY spectra-editor/package.json spectra-editor/package-lock.json spectra-editor/
RUN npm --prefix spectra-editor ci
# OpenCut's editor, the video window's, the same way: its own project and
# lockfile, built into dist/opencut-editor from the commit in opencut/PIN.json
# (scripts/prepare-opencut-editor.mjs), with Autora's overlay laid over it.
COPY opencut-editor/package.json opencut-editor/package-lock.json opencut-editor/
RUN npm --prefix opencut-editor ci
# GDevelop's editor, the game window's: the same again -- its own project and lockfile (a copy of GDevelop's, with its
# patches to its dependencies, applied after the install), built into dist/gdevelop-editor from the commit in gdevelop/PIN.json
# (scripts/prepare-gdevelop-editor.mjs), with Autora's overlay laid over it.
COPY gdevelop-editor/package.json gdevelop-editor/package-lock.json gdevelop-editor/
COPY gdevelop-editor/patches gdevelop-editor/patches
RUN npm --prefix gdevelop-editor ci
# Autora 3D (the 3D modelling window and the agent's cad_* tools) is a sub-project too: its source is a copy of
# the standalone 3D-Modeling repository (scripts/sync-autora-3d.mjs), built into dist/autora-3d (the page) and
# dist/autora-3d-engine (the headless model the server runs the tools on).
COPY autora-3d/package.json autora-3d/package-lock.json autora-3d/
RUN npm --prefix autora-3d ci

COPY tsconfig.json tsconfig.server.json tsconfig.test.json eslint.config.js vite.config.ts index.html ./
# Copied as before (the build reads tsconfig.json and vite.config.ts); they stay in this stage.
COPY tests/ tests/
COPY public/ public/
COPY src/ src/
COPY server.ts ./
COPY server/ server/
COPY spectra-editor/ spectra-editor/
COPY autora-3d/ autora-3d/
COPY spectra/PIN.json spectra/PIN.json
COPY scripts/spectra-checkout.mjs scripts/prepare-spectra-editor.mjs scripts/
COPY opencut-editor/ opencut-editor/
COPY opencut/PIN.json opencut/PIN.json
COPY scripts/opencut-checkout.mjs scripts/prepare-opencut-editor.mjs scripts/typecheck-opencut-editor.mjs scripts/
COPY gdevelop-editor/ gdevelop-editor/
COPY gdevelop/PIN.json gdevelop/PIN.json
COPY scripts/gdevelop-checkout.mjs scripts/prepare-gdevelop-editor.mjs scripts/build-gdevelop-editor.mjs scripts/
# The delegate wrappers (server/delegates/, copied to dist/delegates/ by `npm run build`).
COPY scripts/build-delegates.mjs scripts/

# Build only. The typecheck and ESLint (`npm run lint`, about two minutes of
# every release) run in check.yml on each pull request and on main, before and
# beside this build; running them here again only made every release wait for
# them a second time (the person chose to drop it, 2026-12-11).
RUN npm run build

# The Office tools' command line (Word, PowerPoint and Excel documents, read and
# edited without a window), the three editors' windows and the engines behind the
# PowerPoint and Excel ones, from the commit pinned in office/PIN.json. After the
# build, which empties dist/. It is JavaScript, so this one build serves both
# CPUs; the spreadsheet engine comes from the first stage. If this fails the
# image still builds, without the Office tools -- see scripts/build-office.mjs.
COPY office/ office/
COPY scripts/build-office.mjs scripts/build-office.mjs
RUN node scripts/build-office.mjs --no-sidecar

# The PDF engine (Spectra-PDF's): Python, so nothing is compiled -- the package
# is copied from the pinned commit, and its dependencies are installed into a
# venv beside it by the stage that runs it. Not here: this stage is built for
# the runner's arch whatever arch the image is for, so a venv made here would
# be the wrong one in an arm64 image.
COPY spectra/PIN.json spectra/PIN.json
COPY scripts/build-spectra.mjs scripts/build-spectra.mjs
RUN node scripts/build-spectra.mjs --no-deps

# The runtime needs express, ws, the Gemini SDK and the Playwright driver --
# not vite, esbuild or typescript. Pruning here rather than reinstalling in the
# next stage keeps it to one npm run and one lockfile.
#
# `playwright-core` survives the prune because it is an optional dependency
# rather than a dev one: it is the driver, it downloads nothing, and it is a
# couple of megabytes. The browser it drives is the system package installed
# below.
#
# Then what nothing loads. pdf.js's optional native canvas is for drawing
# pages in Node, and here Chromium draws them (server/pdfrender.ts), so it
# goes -- which also keeps the image free of native code built for the
# builder's platform. So do pdf.js's modern build (the page loads the legacy
# one, which runs on the Chromium Alpine ships), typings and source maps, and
# pdf-lib's browser bundles and sources: tens of megabytes no request reads.
RUN npm prune --omit=dev \
 && rm -rf node_modules/@napi-rs \
      node_modules/pdfjs-dist/build node_modules/pdfjs-dist/types node_modules/pdfjs-dist/image_decoders \
      node_modules/@cantoo/pdf-lib/dist node_modules/@cantoo/pdf-lib/src node_modules/@cantoo/pdf-lib/ts3.4 \
 && find node_modules/pdfjs-dist -name '*.map' -delete

# ── stage 2: runtime ─────────────────────────────────────────────────────────
FROM mirror.gcr.io/library/node:22-alpine
# Copy Astral's pinned standalone uv/uvx binaries; unlike the default image,
# the runtime here is Alpine (musl).
COPY --from=ghcr.io/astral-sh/uv:0.13.6@sha256:af22a52f5eafef3d78e551599d405c02df61919d18028f0cea8eda93bc9986d0 /uv /uvx /usr/local/bin/
WORKDIR /app

# Chromium, for the browser the agent drives and you watch. Alpine's own
# package rather than a Playwright download: Playwright does not publish
# musl builds, and the system one is both smaller and patched by the distro.
# The fonts are not decoration -- without them every page renders as boxes,
# which makes the screencast useless and the screenshots misleading.
#
# The set matters as much as the presence: a browser with five families is
# as distinctive as one with none, and the families a desktop has are the
# ones a page measures text with. DejaVu and Liberation are what a Linux
# desktop carries (Liberation is metric-compatible with Arial, Times and
# Courier, so the widths a site measures come out right), and Noto and
# Cantarell cover the rest of what a page might ask for.
RUN apk add --no-cache \
      bash \
      curl \
      git \
      chromium \
      # The PDF window's engine: Spectra-PDF's Python, run as a child process
      # (server/spectra/engine.ts). Its packages are in the venv this stage
      # makes below, with tzdata because a musl image ships no zone files of
      # its own and the engine's signing and stamping read dates in a zone.
      python3 \
      tzdata \
      # What that engine calls out to: Ghostscript draws and rewrites pages (compress, pictures of pages, greyscale, PDF/A, print, redaction,
      # repair, compare), Tesseract reads scans. LibreOffice, for Word out of a PDF, is 560 MB and is left out: the editor does not offer it.
      ghostscript \
      tesseract-ocr \
      tesseract-ocr-data-eng \
      tesseract-ocr-data-osd \
      # WebGL without a graphics card, for the CAPTCHAs and games that are a
      # canvas: ANGLE over Mesa's software Vulkan (llvmpipe). See webglArgs in
      # server/chromium.ts -- the browser is only told to use it when a Vulkan
      # driver like this one is actually installed.
      vulkan-loader \
      mesa-vulkan-swrast \
      # The graphics chip, when the container is given one (/dev/dri in the compose file): Mesa's OpenGL and EGL with the
      # Intel/AMD drivers (iris, radeonsi) and Intel's Vulkan. Without a device they sit unused and the line above still draws
      # on the CPU. Without them a 3D page or a game in the server's browser runs at a frame a second on a machine whose own
      # Chrome runs it perfectly. server/browsergpu.ts tries the chip, checks what the browser really got, and falls back.
      mesa-dri-gallium \
      mesa-egl \
      mesa-gbm \
      mesa-gles \
      nss \
      freetype \
      harfbuzz \
      ttf-freefont \
      font-noto-emoji \
      font-dejavu \
      font-liberation \
      font-noto \
      font-cantarell

# Intel's Vulkan driver, for the graphics chip route that uses Vulkan (server/browsergpu.ts): x86 only, so it is installed where the
# package exists and skipped where it does not (an ARM image has none), and a failure to install never fails the build.
RUN (apk add --no-cache mesa-vulkan-intel) || echo "mesa-vulkan-intel is not available here; the browser will use the OpenGL routes to the chip"
# The phone window (server/phone.ts): phonedriver, which drives a real Android
# phone -- reads its screen as text, taps and types -- instead of raw adb. Its
# releases are glibc binaries and this image is musl, so gcompat carries it, and
# a four-line shim supplies the one symbol gcompat lacks (__res_init; musl has
# res_init under its own name). The binary is fetched here rather than by its
# npm launcher, whose cache lives in HOME and would be downloaded again on every
# update. Optional, like the other engines: a failed download never fails the
# build and the window simply says the tool is missing. Pinned, so an image is
# the same image twice. The shim is compiled here and gcc is removed again.
ARG PHONEDRIVER_VERSION=0.1.7
RUN apk add --no-cache gcompat libgcc libstdc++ gcc musl-dev \
 && printf '#include <resolv.h>\nint __res_init(void){ return res_init(); }\n' > /tmp/resinit.c \
 && gcc -shared -fPIC -o /usr/local/lib/libresinit.so /tmp/resinit.c \
 && ( case "${TARGETARCH}" in arm64) pd=aarch64-unknown-linux-gnu ;; *) pd=x86_64-unknown-linux-gnu ;; esac \
      && curl -fsSL "https://github.com/hridaya423/phonedriver/releases/download/v${PHONEDRIVER_VERSION}/phonedriver-${pd}.tar.gz" \
         | tar xz -C /usr/local/bin --strip-components=1 --wildcards '*/phonedriver' \
      && chmod 755 /usr/local/bin/phonedriver \
      && LD_PRELOAD=/usr/local/lib/libresinit.so /usr/local/bin/phonedriver version ) \
   || echo "phonedriver could not be installed; the phone window will say it is missing"
# gcc is only needed for the shim above.
RUN apk del gcc musl-dev 2>/dev/null || true


# The two subscription CLIs Autora can hand a job to (server/vendor.ts, server/delegates/): Claude Code and the Gemini CLI. Optional,
# like the other engines: if they cannot be installed the image still builds, and the agent is simply not offered them. libgcc,
# libstdc++ and ripgrep are what Claude Code needs on musl. Versions are pinned so an image is the same image twice. Signing in
# is done once, by the person, in the running container (docs/DELEGATES.md); the sign-in lives under /data/home, the one
# folder that outlives an update.
ARG CLAUDE_CODE_VERSION=2.1.328
ARG GEMINI_CLI_VERSION=0.68.0
RUN (apk add --no-cache libgcc libstdc++ ripgrep \
 && npm install -g --no-audit --no-fund "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" "@google/gemini-cli@${GEMINI_CLI_VERSION}" \
 && npm cache clean --force) \
 || echo "the Claude Code and Gemini CLIs could not be installed; the image will build without them"

ENV NODE_ENV=production \
    # Where the delegates keep their sign-in (HOME for the CLIs only), so it survives an update.
    AUTORA_DELEGATE_HOME=/data/home \
    # Claude Code uses the system ripgrep on musl.
    USE_BUILTIN_RIPGREP=0 \
    # Umbrel's compose file publishes 8817 and app_proxy points at it.
    AUTORA_PORT=8817 \
    AUTORA_HOST=0.0.0.0 \
    # The one directory that survives an update, so the keys pasted into
    # Settings and the spend ledger behind the billing card outlive it.
    AUTORA_HOME=/data \
    # Where the browser is. Set explicitly rather than left to the search:
    # a wrong guess here is a feature that silently does nothing.
    AUTORA_BROWSER_PATH=/usr/bin/chromium-browser \
    # The server's JS heap stops growing at 1 GiB and collects instead: the box is small and shared.
    NODE_OPTIONS=--max-old-space-size=1024

COPY --from=builder /build/node_modules node_modules/
COPY --from=builder /build/dist dist/
# Static, one per CPU (the server picks by process.arch): see stage 0.
COPY --from=office-engine /build/dist/office/native dist/office/native/
# Autora Photo: the editor (WebAssembly) and the command line, one per CPU (the server picks by process.arch): see stage 0b.
COPY --from=photo /build/dist/photo dist/photo/

# The PDF engine's venv, made here rather than in the build stage: a venv
# records the interpreter it was made by, and the one it runs under is this
# stage's python3. The package itself came across in dist/ (the build stage
# copied it out of the pinned commit), so only the packages are installed --
# chosen for the arch being built, since an arm64 image is built here under
# emulation (see scripts/build-spectra.mjs).
ARG TARGETARCH
COPY spectra/PIN.json spectra/PIN.json
COPY scripts/build-spectra.mjs scripts/spectra-checkout.mjs scripts/
# python3-ndbm comes first: Alpine's python split moved _dbm.cpython-*.so out of
# python3 into its own package, and py3-pip pulls it in, so apk refuses the
# file clash unless the owner is installed up front.
RUN apk add --no-cache python3-ndbm py3-pip \
 && node scripts/build-spectra.mjs --deps-only --arch "${TARGETARCH}" \
 && apk del py3-pip
# The server reads its own version out of this to stamp the page and answer
# /api/origin, so it is a runtime file rather than a build artefact.
COPY package.json ./

EXPOSE 8817

# Whether the server still answers: a cheap request on loopback, which every bind includes and no host or cross-site
# check refuses. Docker (and Umbrel's app list) then shows a wedged process as unhealthy instead of running. The start
# period covers a first start that builds the browser profile and the Office engine's caches.
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD curl -fsS -o /dev/null "http://127.0.0.1:${AUTORA_PORT:-8817}/api/origin" || exit 1

# /data → settings, keys and the spend ledger (persistent volume)
# /host → the host filesystem, mounted read-write so the agent can work on it
VOLUME ["/data"]

CMD ["node", "dist/server.cjs"]
