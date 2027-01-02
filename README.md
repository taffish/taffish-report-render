# TAFFISH Report Render

TAFFISH Report Render combines a structured report specification and local results into a standalone HTML report.

[TAFFISH](https://taffish.com) develops and maintains this renderer and its container images.

> If you find TAFFISH useful in your research, please [cite our paper](https://doi.org/10.1093/bioinformatics/btag825).

**TAFFISH Tool** · `taffish-report-render` · `0.5.0-r1`

📖 **Usage guide** — See how to install and use this version on [TAFFISH Hub](https://taffish.github.io/en/apps/taffish-report-render/0.5.0-r1/).\
📦 **Container images** — Available on [Docker Hub](https://hub.docker.com/r/taffish/taffish-report-render) and [GHCR](https://github.com/taffish/taffish-report-render/pkgs/container/taffish-report-render).

**[Installation](#installation) · [Quick Start](#quick-start) · [Usage](#usage) · [Inputs and Outputs](#inputs-and-outputs) · [Technical Details](#technical-details) · [Citation](#license-and-citation)**

## What's Included

**TAFFISH Report Render 0.5.0** runs `report-render` internally. Give a subcommand such as `init`, `lint`, `render` or `inspect-html` directly to `taf-taffish-report-render`. The renderer takes a local report specification and existing results.

## Installation

New to TAFFISH? [Install TAFFISH](https://github.com/taffish/taffish-docs/blob/main/en/quick-start.en.md#install-taffish) and prepare a supported container backend first.

Container platforms: `linux/amd64`, `linux/arm64`.

```sh
taf update
taf install taffish-report-render 0.5.0-r1
```

## Quick Start

Start in a writable directory with no existing `riverside/` project.

```sh
taf-taffish-report-render-v0.5.0-r1 new --example editorial --outdir riverside
```

Open `riverside/report.toml` to inspect the example before rendering.

## Usage

### Directory Model

The three render arguments have different jobs:

- `--spec` points to the report structure file.
- `--root` points to the result directory that contains real assets.
- `--out` points to the final standalone HTML file to write.

A typical flow output directory looks like this:

```text
my-run/
  00_inputs/
  01_logs/
  02_intermediate/
  03_results/
    tables/
      summary.tsv
    plots/
      pca.png
  04_reports/
    report.toml
    taffish_report.html
```

Render it with:

```sh
taf-taffish-report-render render \
  --spec my-run/04_reports/report.toml \
  --root my-run \
  --out my-run/04_reports/taffish_report.html \
  --force \
  --validate
```

Inside `report.toml`, paths are written relative to `--root`, not relative to
the TOML file:

```toml
source = "03_results/tables/summary.tsv"
image = "03_results/plots/pca.png"
```

That means the renderer reads:

```text
my-run/03_results/tables/summary.tsv
my-run/03_results/plots/pca.png
```

The final HTML is the file to share with readers. The copied spec, normalized
manifest, and asset indexes written next to it are audit/debug sidecars.

### Additional examples

List available components:

```sh
taf-taffish-report-render components
```

Create a minimal starter spec:

```sh
taf-taffish-report-render init > report.toml
```

Create and render a runnable local starter workspace:

```sh
taf-taffish-report-render new --outdir report-example
taf-taffish-report-render lint --spec report-example/report.toml --root report-example
taf-taffish-report-render render \
  --spec report-example/report.toml \
  --root report-example \
  --out report-example/04_reports/taffish_report.html \
  --force \
  --validate
```

In a TAFFISH flow, the usual pattern is to write `report.toml` under
`<outdir>/04_reports/` and render against the flow output root:

```sh
taf-taffish-report-render render \
  --spec "${outdir}/04_reports/report.toml" \
  --root "${outdir}" \
  --out "${outdir}/04_reports/taffish_report.html" \
  --force \
  --validate
```

All `source`, `image`, `path`, and similar asset fields are resolved relative to
`--root`. Absolute paths and path traversal outside the result root are rejected
so reports do not accidentally embed maintainer-local files.

### Documentation

User-facing documentation is split by language:

- Report spec manual:
  [English](docs/report-spec.en.md) / [中文](docs/report-spec.zh.md)
- Component reference:
  [English](docs/components.en.md) / [中文](docs/components.zh.md)
- Examples and flow integration:
  [English](docs/examples.en.md) / [中文](docs/examples.zh.md)
- Runtime packs:
  [English](docs/runtime-packs.en.md) / [中文](docs/runtime-packs.zh.md)
- Design boundaries:
  [English](docs/design-boundaries.en.md) / [中文](docs/design-boundaries.zh.md)
- Terminal help source:
  [docs/help.md](docs/help.md)

The command-line help is intentionally concise and terminal-oriented. Detailed
field explanations live in the manuals above.

### Stable Components

Current stable components include:

- `dashboard_cards`
- `status_grid`
- `quality_gate_table`
- `table_preview`
- `code_file`
- `workflow_diagram`
- `plot_card`
- `interactive_plot`
- `structure_viewer`
- `tree_viewer`
- `sequence_alignment`
- `genome_browser`
- `native_subreport`
- `plot_collection`
- `table_collection`
- `code_file_collection`
- `native_subreport_collection`

`table_preview` and `quality_gate_table` place interpretation text above the
table. `workflow_diagram` supports paired `step_en` / `step_zh`, `note_en` /
`note_zh`, and `status_en` / `status_zh` fields. `plot_card` supports the
historical `grid` and `wide` layouts plus a responsive `media` layout for a
side-by-side figure and explanation. Media cards use validated ratios and
renderer-defined spacing; report specs never inject arbitrary CSS. For media
cards, `media_note_layout = "auto"` is the default: zero through three valid
structured items retain the established stacked copy, while four or more use a
compact title-above, image-and-notes-below composition. Authors can request
`stack` or `compact` explicitly; an empty compact request safely falls back to
stack.

PNG, JPEG, WebP, and SVG assets use renderer-owned MIME mappings, so the same
input produces the same data URI on every supported host and container. The
host `/etc/mime.types` database is used only as a fallback for formats outside
this core set. `validate-html` rejects an actual `<img>` whose data URI has a
non-image MIME, and `inspect-html` reports
`non_image_img_data_uri_count` alongside the existing `data_image_count`.

For long reports, author visible hierarchical numbers in localized titles,
such as `0. Project Overview`, `2. Results`, and `2.1 Headline Evidence`.
Use the same number in every language, while keeping section and component IDs
semantic, stable, and unnumbered. The renderer preserves title order and text;
it does not auto-number reports. See the report-spec manual for the full
reader-first structure and numbering rules.

Sections and every fixed component also support ordered `note_items`. A short
localized `note` can remain as a lead, while structured items express questions,
inputs, methods, elements, reading guidance, observations, meaning, boundaries,
limitations, next actions, and provenance. Each item is strictly typed and
localized. Paragraphs and real plain-text lists render as escaped semantic HTML;
Markdown, raw HTML, classes, style, script, URLs, and event attributes are not
accepted as item fields.

The shared shell uses component-aware responsive containment rather than global
content clipping. Long titles, run IDs, SHA-256 values, labels, notes, and action
rows wrap inside their owners. Tables, code blocks, alignments, and viewer
surfaces keep intentional internal scrolling. Media layout responds to the
component width, not only the viewport: compact cards fold their image/copy
columns at `900px`, compact note items become one column at `620px`, and narrow
navigation becomes a single readable column. Viewport-query fallbacks preserve
the same boundaries where container queries are unavailable. Once a compact
card folds, its image keeps natural width, remains centered, and is capped at
`min(720px, 85vh)` rather than stretching a portrait figure to the full content
column. Two-column structured-note cards align within each row, and print uses
a stable natural-width `180mm` image cap.

Use `taf-taffish-report-render component-doc COMPONENT` for concise CLI field
documentation, or read the full
[component reference](docs/components.en.md).

### Reading-Follow and Hierarchical Navigation (0.4.1)

Sections can declare `toc.parent`, `toc.collapsed`, and localized `toc.title`.
Every component can declare `toc.visible` and `toc.title`. Hiding a TOC entry
preserves its full body, anchor, downloads, and asset records. Ordinary scrolling
now follows the active chapter and its ancestors, closing unrelated branches,
with no separate triangle buttons or bulk toolbar by default. Structural fields
never implicitly switch interaction modes. No node `toc` retains the legacy look.
Report-level `[toc] interaction = "manual"` explicitly restores 0.4.0 independent
collapse controls. `collapsed` controls initial/manual state; the active reading
path takes precedence in follow mode. Focused navigation branches remain open
until focus leaves, without stealing keyboard focus or moving the reading viewport.
Existing 0.4.0 TOML remains valid, but the default interaction intentionally changes.
Version 0.5.0 retains the 0.4.1 navigation defaults. See [English](docs/toc.en.md) /
[中文](docs/toc.zh.md) and [minimal example](examples/toc-minimal/report.toml).

### TAFFISH help

```sh
taf-taffish-report-render-v0.5.0-r1 --help
```

See [this release on TAFFISH Hub](https://taffish.github.io/en/apps/taffish-report-render/0.5.0-r1/) for the original help and, where available, structured guides, parameters and command previews.

## Inputs and Outputs

### Read and present the same results

[Author guide](docs/presentation.en.md) · [中文](docs/presentation.zh.md) · [Release notes](docs/releases/0.5.0-r1.md)

To preview the complete design, build the [eight-chapter editorial example](examples/editorial/README.md).
It contains a bilingual reading roadmap, 29 slides, shared figures, local
tables, a full-only detail and navigation back to the original evidence.

```sh
taf-taffish-report-render new --example editorial --outdir riverside
taf-taffish-report-render render --spec riverside/report.toml --root riverside --outdir delivery --validate
```

Open `delivery/main/report.html` and choose Start in the sidebar. Editorial
requests fullscreen on launch and resume. If denied, the show stays in the
window. Esc returns to the reader unless it first cancels an edit or closes a
panel. Use the fullscreen button to continue windowed. W toggles the pen;
Tab / Shift+Tab cycle shapes, including a pointed, tapering arrow. Click a
line, arrow or rectangle (including its interior) to select it, then drag the mark or its handles. Delete removes
the selection, Esc deselects and Z undoes an edit. Toggle Q
and drag to trace a bright curve. Each segment fades over about 1.8 seconds,
even if you keep holding. Release only stops drawing. Use the slider or type 100–500%
and press Enter to zoom. Click the navigator to jump or drag its viewport to
pan. In editorial mode the header and footer stay in
place across slides. The evidence button is disabled on unlinked slides.
Leave pen mode to use Tab. The progress rail takes one stop: use arrows to
preview, Enter or Space to go, or Tab to leave without jumping. The smaller
`new --example presentation --outdir demo` is a two-plot smoke example.
With schema 0.2 one specification can project an illustrated reader and several
slide sequences into the same offline file. Decks reference stable component
IDs. Optional main/full editions exclude restricted details at build time.
Only distribute the intended edition; do not package the private _audit folder.
Legacy schema 0.1 does not opt in. There is no separate database or downloadable
model package; result files, including structures, are local input assets.

Schema 0.2 uses the offline TAFFISH light and dark colors by default.
Keep layout (`theme.preset`) independent of color: use `theme.palette = "teal"`
for the previous colors or [set custom colors](docs/presentation.en.md#color-and-motion).
The reader and slides share `theme.mode` (light, dark or system). Short
transitions respect reduced motion; figures and data legends retain their colors.
The reader and show share language selection. Switching languages on the same
slide and layout keeps zoom, pan within bounds, annotations and undo history.

### Output Contract

The primary deliverable is one standalone HTML file. The renderer also writes
audit sidecars next to the report, including:

- `report.spec.toml`
- `report.normalized.json`
- `report.manifest.json`
- `report_files.tsv`
- `report_layouts.tsv`
- `report_toc.json`
- `embedded_html_reports.tsv`
- `report_template_version.txt`

These sidecars are useful for review, reproducibility, and debugging. They are
not required to open the final HTML report.

For image-bearing reports, successful file records in `report_files.tsv` prove
that the source assets were read, but do not by themselves prove the embedded
MIME. Release validation therefore checks the rendered HTML data URI prefixes
and `inspect-html` counts as separate contracts.

`report_layouts.tsv` records each media card's declared, requested, and
effective note layout plus the valid structured-item count. This makes the
default `auto` decision auditable without rewriting the normalized spec.

## Technical Details

Release: [v0.5.0-r1](https://github.com/taffish/taffish-report-render/tree/v0.5.0-r1) · [Package manifest](https://github.com/taffish/taffish-report-render/blob/728e98b2c810922b65ed192b286fcedbff8a8cbc/taffish.toml) · Image: `ghcr.io/taffish/taffish-report-render:0.5.0-r1`

<details>
<summary>Package overview</summary>

`taffish-report-render` is a TAFFISH-native report compiler. It turns one
structured report specification plus one local result directory into a
standalone TAFFISH HTML report.

It does not run biological analysis, re-compute statistics, or decide scientific
interpretation. Flows remain responsible for producing results and writing a
report spec. The renderer is responsible for the shared TAFFISH report shell,
fixed components, asset embedding, language switching, navigation, native
subreport packaging, provenance sidecars, and final standalone HTML validation.

Core model:

```text
report.toml or report.manifest.json + local result root -> standalone HTML report
```

Package identity:

- name: `taffish-report-render`
- command: `taf-taffish-report-render`
- TAFFISH version: `0.5.0-r1`
- kind: `tool`
- image: `ghcr.io/taffish/taffish-report-render:0.5.0-r1`
- runtime identity: `taffish-report-render 0.5.0-r1`
- native platforms: `linux/amd64`, `linux/arm64`

This release is published and indexed. System installation remains under
maintainer control. Check the release validation receipt for readiness,
not the version number alone.

Run `taf update` and
`taf install taffish-report-render 0.5.0-r1`. Check the example command with
`taf-taffish-report-render --version`; if your alias selects another release,
use `taf-taffish-report-render-v0.5.0-r1` instead. When citing a report, record
the [renderer repository](https://github.com/taffish/taffish-report-render),
package version, spec and source provenance separately from the analysis tools.

</details>

<details>
<summary>Container Backends</summary>

Use one installed, fixed-version wrapper from a directory containing your input
and output paths. The same report arguments apply on each backend:

```sh
TAFFISH_CONTAINER_BACKEND=docker taf-taffish-report-render -- --version
TAFFISH_CONTAINER_BACKEND=podman taf-taffish-report-render -- --version
TAFFISH_CONTAINER_BACKEND=apptainer taf-taffish-report-render -- --version
```

Docker and Podman require a working engine; Apptainer requires a compatible
Linux host and a writable personal SIF cache or an administrator-prepared SIF.
Image acquisition is a setup step; report rendering itself is offline. Linux
amd64 native Docker/Podman/Apptainer and arm64 native Docker/Podman were checked
with offline probes and the generated launcher. See the candidate receipt for
the exact build and remaining review gates. No database, model mount or service
port is required. Supply report assets, including any PDB files, under your input root.

On Linux, Docker's default container root can create root-owned output
directories. Select the host UID/GID as a local runtime policy when outputs
must remain writable/removable by the ordinary host user:

```sh
TAFFISH_CONTAINER_BACKEND=docker \
TAFFISH_DOCKER_RUN_ARGS="--user $(id -u):$(id -g)" \
  taf-taffish-report-render render --spec my-run/report.toml --root my-run \
  --out my-run/new-report/report.html --validate
```

Rootless Podman and Apptainer use the normal user on the validated Linux host.
The renderer requires no root-only writes; it does not chmod/chown user inputs
or output trees at startup. The UID/GID choice is a site policy, not a new app
requirement or permission escalation.

The wrapper deliberately exposes a stable renderer subcommand interface
(`command_mode = false`), not arbitrary automatic executable dispatch. `--help`
and `--version` refer to the wrapper; `-- --help` and `-- --version` query the
container's renderer. The two-line TAF entry uses the native quoted container
heredoc switch (`<'container:...>`) and bundled Bash. This prevents the host shell
from expanding dollar signs or substitutions when TAFFISH selects heredoc mode.
No extra entrypoint script or service is introduced. The CLI uses file arguments,
not stdin for report specs/assets.

#### Machine-readable help

[docs/interface.cwl](docs/interface.cwl) is the bundled English `help-v1` description
for this package. In a compatible reader, start with `#main` for packaged help,
`#new` for an editable example or `#render` for an ordinary report, a set of
editions or one selected edition. For a shell preview without execution use
`taf-taffish-report-render --compile render --help`. To actually run native help
use `taf-taffish-report-render -- render --help`.

Examples referring to local resources require real files and the original asset
tree. Only stdout is captured by these CWL entries. Keep the working directory
and check the actual output files, sibling indexes, exit status and stderr.
Use a fresh destination: an ordinary `render --force` can also replace indexes
next to the HTML. Keep the batch `_audit` directory private.

#### Paths containing spaces or shell punctuation

TAFFISH 0.11.0 and 0.12.0 expand `*ARGV*` as shell text, so ordinary single-layer shell
quoting does not preserve wrapper argument boundaries. Keep one literal quoting
layer in each affected argument (same workaround on all three backends):

```sh
taf-taffish-report-render new --outdir '"report with spaces"'
taf-taffish-report-render render --spec '"report with spaces/report.toml"' \
  --root '"report with spaces"' --out '"report with spaces/04_reports/report.html"' --validate
```

For single-line paths (including apostrophes, `$`, semicolons and Unicode), call the
wrapper from Python with `subprocess.run([wrapper, *map(shlex.quote, args)], check=True)`.
Do not interpolate untrusted filenames into a shell string. This is the narrow
workaround for the current TAFFISH core, not a claim that plain quoted argv was
fixed. Wrapper paths containing newlines/heredoc delimiters are not supported;
use ordinary single-line paths or direct container argv for those cases.
Direct container `report-render` takes normal argv and needs no extra layer.
`new` prints a wrapper command escaped for both layers. Keep free-text titles
inside TOML/JSON; there are no `new --title-en/--title-zh` options.

Runtime writes: explicit HTML/sidecar output paths and temporary scratch only.
No project input, installation tree, bundled runtime, system cache or model/database
root needs modification. Python bytecode writes are disabled. Large scientific
inputs remain user-owned; the renderer does not download or select them.

The report spec is the only structural configuration input. Users do not write
custom HTML, JavaScript, CSS, or per-report code. The result root provides data
assets such as tables, plots, PDB files, Newick trees, alignments, text files,
and native HTML/QC reports. Optional browser runtimes such as ECharts, NGL, and
IGV are managed by the tool/image and are activated by TOML components.

</details>

<details>
<summary>Testing Contract</summary>

Maintainer regression tests generate reports from TOML specs through the tool
CLI only. Test scripts must not hand-write, patch, or copy final HTML. Generated
test output directories are ignored by Git.

Large real-flow fixtures and local regression outputs are development assets,
not user-installation requirements. The repository should retain source code,
documentation, schemas, examples, and small required assets; local `testdata`
payloads and generated `tests/*-out/` directories are ignored.

The two orchestrators remain `tests/smoke.sh` and `tests/test-real-run.sh`.
`presentation-offline-smoke.py`, `toc_fixture.py`, `toc-offline-smoke.py`, `image-offline-smoke.py` and
`browser-toc.cjs`, `browser-follow.cjs` and `prepare-toc-browser.py` are focused
fixtures/checkers, not alternative renderers.
Smoke requires a fresh output directory; it does not delete an existing path.

</details>

<details>
<summary>Reproducible Candidate Build</summary>

Run from the app root, matching canonical Action `context: .` and
`file: docker/Dockerfile`:

```sh
docker build --platform linux/amd64 -f docker/Dockerfile -t taffish-report-render:0.5.0-r1-amd64 .
docker build --platform linux/arm64 -f docker/Dockerfile -t taffish-report-render:0.5.0-r1-arm64 .
docker run --rm --network none --read-only --tmpfs /tmp:rw,exec,nosuid,nodev \
  taffish-report-render:0.5.0-r1-arm64 python3 /opt/taffish-report-render/tests/toc-offline-smoke.py
docker run --rm --network none --read-only --tmpfs /tmp:rw,exec,nosuid,nodev \
  taffish-report-render:0.5.0-r1-arm64 python3 /opt/taffish-report-render/tests/image-offline-smoke.py
```

Use the matching tag/platform on an amd64 host. A cross-architecture build can
use local emulation, but that is not native runtime evidence. The canonical
Action builds on native runners; local success is not evidence of a public
GitHub Actions run. Base-image digest and bundled runtime checksums are
fixed in the Dockerfile; generated image IDs can differ with builder metadata.

The final image copies the cleaned Python/Alpine runtime from a pinned seed
stage: no pip/ensurepip or Python development headers are shipped. The supported
runtime remains Python standard library plus the packaged renderer and browser
assets, with pinned Alpine Bash 5.3.9-r1 for TAFFISH's quoted heredoc path.
Installing packages inside a running report image is not supported. The pinned
Alpine branch must still serve that exact Bash revision for a fresh build;
retain the OCI archive/digest when reproducing this tested candidate.

Source tests and browser QA (Node.js, Playwright and a local browser are
maintainer tools, not runtime image dependencies):

```sh
PYTHONDONTWRITEBYTECODE=1 TAFFISH_REPORT_RENDER_SMOKE_OUT=/path/to/new-smoke bash tests/smoke.sh
bash tests/test-real-run.sh --outdir /path/to/new-real-run
PYTHONPATH=python python3 tests/prepare-toc-browser.py --renderer "$PWD/bin/report-render" \
  --outdir /path/to/new-toc-cases
TAFFISH_TEST_BROWSER=/path/to/chrome node tests/browser-follow.cjs \
  /path/to/new-toc-cases /path/to/new-follow-receipt
TAFFISH_TEST_BROWSER=/path/to/chrome node tests/browser-toc.cjs \
  /path/to/new-toc-cases/manual/report.html /path/to/new-manual-receipt
```

Extended synthetic example (two decks, 29 pages, nested details, tables,
SVG crop and offline models); use fresh directories on every run:

```sh
export PYTHONPATH=python PYTHONDONTWRITEBYTECODE=1
python3 tests/browser/prepare-extended.py --outdir cases
bin/report-render render --root cases/long --spec cases/long/report.toml --outdir long-report --validate
bin/report-render render --root cases/demo --spec cases/demo/report.toml --outdir short-report --validate
node tests/browser-reader.cjs short-report long-report reader-qa
node tests/browser-presentation.cjs long-report/main/report.html deck-qa --long --extended-cases --matrix
node tests/browser-models.cjs long-report/full/report.html model-qa --stress
node tests/browser-input.cjs long-report/main/report.html input-main
node tests/browser-input.cjs long-report/full/report.html input-full
node tests/browser-editorial.cjs delivery editorial-layout
node tests/browser-language.cjs delivery/main/report.html language-main
node tests/browser-language.cjs delivery/full/report.html language-full
bin/report-render render --root tests/browser --spec tests/browser/multi.toml --out multilingual/report.html --validate
node tests/browser-language-variants.cjs multilingual/report.html language-menu
node tests/browser-palette.cjs delivery/main/report.html palette-main
node tests/browser-palette.cjs delivery/full/report.html palette-full
node tests/browser-interaction.cjs delivery/main/report.html editorial-main
node tests/browser-interaction.cjs delivery/full/report.html editorial-full
node tests/browser-ink.cjs delivery/main/report.html ink-main
node tests/browser-edit-ink.cjs delivery/main/report.html edit-main
node tests/browser-edit-interrupt.cjs delivery/main/report.html interrupted-main
node tests/browser-minimap.cjs delivery/main/report.html map-main
node tests/browser-zoom.cjs delivery/main/report.html zoom-main
node tests/browser-lightbox.cjs lightbox-qa
node tests/browser-igv.cjs /path/to/new-real-run viewer-qa
```

The editorial tests use the eight-chapter delivery above. Use Chromium with
fullscreen support for the interaction test; missing and denied API paths
are also tested separately. Repeat ink, editing, minimap and zoom on the full edition and zoom
on the classic starter. Set TAFFISH_TEST_ENGINE to chromium, firefox or webkit
for editorial layout, language, palette, ink, editing, minimap and zoom. Firefox uses windowed mode in size matrices
to avoid resizing to its headless screen. Simulated touch is not a device test.

The input test uses Chromium and pngjs to check actual focus pixels and
fullscreen event order. Run the viewer test on the output of test-real-run.sh.
It checks both link/download mode and embedded display with the network blocked.
Self-contained tracks open offline. External files or named references need a
reader action; a report cannot carry a file that was deliberately left external.
The structure asset inventory uses chemical/x-pdb independently of the host.

For slide references, table units, artwork and interrupted navigation, and to
check actual A4 table cells and repeated headers, run the following from the
same app root. Use an empty QA directory, a Playwright Chromium installation
(or set TAFFISH_TEST_BROWSER to Chrome), and a Python with pypdf and
pdfplumber (TAFFISH_PDF_PYTHON). The notes test checks overlapping glyphs
on bilingual A4 pages at 0, 10, 12 and 15 mm margins. Browser and PDF
dependencies are for QA only.

```sh
export PYTHONPATH=python PYTHONDONTWRITEBYTECODE=1
bin/report-render new --example presentation --outdir journey/demo
bin/report-render render --spec tests/browser/journey.toml --root journey/demo --outdir journey/delivery --validate
node tests/browser-journey.cjs journey journey-chromium chromium
node tests/browser-print.cjs print-qa
node tests/browser-print-notes.cjs print-notes-qa
```

Real-run fixture preparation and source-data requirements are documented in
`testdata/README.md`; missing real data is not replaced with fake scientific data.
Do not publish automatically. See the [release checklist](validation/0.5.0-r1-checklist.md)
and [candidate O machine receipt](validation/0.5.0-r1-prepublish-O.json).

</details>

<details>
<summary>Boundaries</summary>

Use this renderer when a flow already has result assets and needs a stable
TAFFISH report. Do not use it as:

- a workflow engine;
- a statistics engine;
- a general website builder;
- a place to inject arbitrary raw HTML/JS into TAFFISH reports;
- a mechanism for runtime network downloads during normal report generation.

When a report needs new visual behavior, add or extend a fixed renderer
component and document its TOML contract instead of writing one-off report code.

</details>

## License and Citation

TAFFISH packaging: `Apache-2.0`.

### License

The TAFFISH app, renderer source, Dockerfile, documentation, and report shell are
licensed under Apache-2.0. Bundled browser runtimes retain their upstream
licenses and provenance: ECharts is Apache-2.0; legacy Plotly.js, NGL, and IGV.js
are MIT-licensed. Exact versions, source URLs, checksums, and notices are recorded
under `python/taffish_report_render/assets/` and
`python/taffish_report_render/runtime_packs/`.

The container also includes unmodified Alpine GNU Bash 5.3.9-r1 under
GPL-3.0-or-later, not Apache-2.0. Its upstream is
https://www.gnu.org/software/bash/bash.html and its Alpine packaging source is
`main/bash` at aports commit `1522c3193610902d8493f9790a2755c11f21f26d`.
The image's `/lib/apk/db/installed` retains package identity/source metadata;
`bash --version` exposes the upstream copyright/license notice. The distribution's
base-runtime licenses remain separate from the renderer and report data.

### Citing TAFFISH

Han K et al. [TAFFISH: shell-native command-level reproducibility for bioinformatics](https://doi.org/10.1093/bioinformatics/btag825). *Bioinformatics*. 2026;42(12):btag825.
