taffish-report-render 0.5.0-r1

Usage:
  taf-taffish-report-render COMMAND [OPTIONS]

Purpose:
  Compile report.toml/JSON and one local result root into standalone HTML.

Fastest test:
  taf-taffish-report-render new --outdir report-example
  taf-taffish-report-render render --spec report-example/report.toml --root report-example --out report-example/04_reports/taffish_report.html --validate
  taf-taffish-report-render inspect-html report-example/04_reports/taffish_report.html --validate

Render your own results:
  Keep result assets under my-run/ and the spec at my-run/04_reports/report.toml.
  Commands:
    taf-taffish-report-render lint --spec my-run/04_reports/report.toml --root my-run
    taf-taffish-report-render render --spec my-run/04_reports/report.toml --root my-run --out my-run/04_reports/taffish_report.html --validate
    taf-taffish-report-render inspect-html my-run/04_reports/taffish_report.html --validate

Commands:
  capabilities    List supported features and schemas (--json).
  render          Compile standalone HTML or project declared editions.
  lint            Check spec paths, assets, i18n fields, and boundaries.
  explain         Preview sections, components, and referenced files.
  validate-spec   Check TOML/JSON structure.
  inspect-html    Check a rendered HTML report.
  validate-html   Check the standalone HTML contract.
  components      List fixed component types.
  component-doc   Show concise fields for one component.
  init            Print a minimal TOML starter.
  new             Create a runnable example workspace.
  schema          Print the JSON schema.
  migrate         Normalize TOML/JSON to canonical output.
  list-assets     List rendered report asset indexes.

Reading + presentation (schema 0.2; schema 0.1 remains supported):
  taf-taffish-report-render new --example editorial --outdir demo
  Use --example presentation instead for a minimal two-plot workspace.
  taf-taffish-report-render render --spec demo/report.toml --root demo --outdir delivery --validate
  Open delivery/main/report.html or delivery/full/report.html offline.
  For one declared edition use --edition full --out NEW/report.html.
  Editions forbid --force. Keep _audit private. Single-report --force can replace indexes.
  See schema --schema-version 0.2 and migrate --from presentation-prototype.

Plot layouts:
  plot_card supports grid, wide, and responsive media layouts.
  media_note_layout auto keeps 0-3 note items stacked and compacts 4 or more.
  Compact media folds at component widths 900px and 620px.
  Folded portrait images stay centered at natural width with a screen cap.
  PNG, JPEG, WebP, and SVG use deterministic renderer-owned MIME mappings.

Structured notes:
  Sections and every fixed component support note_items with validated kinds,
  bilingual labels, paragraphs, and plain-text lists. Markdown, HTML, CSS, and
  JavaScript are not parsed from report specs.

Path rule:
  Input assets are relative to --root; delivery paths are package-relative.
  Absolute paths and paths escaping --root are rejected.
  Use a literal quoting layer for wrapper paths with spaces:
  taf-taffish-report-render new --outdir '"report with spaces"'
  Follow the escaped command printed by new. Use single-line paths; see README.
  This workaround applies to all three backends; direct report-render uses normal argv.

Navigation:
  Reading-follow is the default, including hierarchical and filtered TOCs.
  Sections accept toc.parent, toc.collapsed and bilingual toc.title.
  All components accept toc.visible and toc.title; hidden entries keep body/anchors.
  Report-level [toc] interaction = "manual" opts into independent collapse controls.
  explain/inspect-html --json and report_toc.json expose the resolved index.

Detailed manuals:
  https://github.com/taffish/taffish-report-render/blob/main/docs/report-spec.en.md
  https://github.com/taffish/taffish-report-render/blob/main/docs/examples.en.md

Wrapper options:
  taf-taffish-report-render --help       Show this TAFFISH help.
  taf-taffish-report-render --version    Show TAFFISH wrapper version.
  taf-taffish-report-render --compile [ARGS...]  Preview the shell script without running it.
  taf-taffish-report-render -- --help    Native help; -- --version shows its version.

Notes:
  Non-option subcommands above go directly to the unified report-render CLI.
  Select Docker, Podman or Apptainer using TAFFISH_CONTAINER_BACKEND, for example:
  TAFFISH_CONTAINER_BACKEND=docker taf-taffish-report-render -- --version
  Apptainer needs Linux and a writable personal cache or prepared SIF.
  Reports work offline after image setup; keep output in a host-mounted directory.
  Linux Docker: TAFFISH_DOCKER_RUN_ARGS="--user $(id -u):$(id -g)"
  Set it alongside TAFFISH_CONTAINER_BACKEND=docker for user-owned outputs.
