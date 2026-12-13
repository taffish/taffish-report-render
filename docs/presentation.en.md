# Reading, presentations and editions · 0.5.0-r1

[中文](presentation.zh.md) · [Body specification](report-spec.en.md) · [Navigation](toc.en.md)

Use a verified fixed launcher, or report-render inside the image. Use a new working directory.

```sh
rr=taf-taffish-report-render-v0.5.0-r1
"$rr" -- --version
"$rr" capabilities --json
"$rr" new --example presentation --outdir demo
"$rr" validate-spec --spec demo/report.toml --root demo
"$rr" lint --strict --fail-on-warn --json --spec demo/report.toml --root demo
"$rr" explain --spec demo/report.toml --root demo --json
"$rr" render --spec demo/report.toml --root demo --outdir delivery --validate
"$rr" inspect-html delivery/main/report.html --validate --json
"$rr" list-assets delivery/full/report.html --json
```

Open `delivery/main/report.html`, choose Discussion, scroll to the second plot (1.2 Within-group distributions), then use Play from here. This opens compare; the explicit entry for the first plot opens means. Choose Source to inspect the reader or a numbered link to check a reference. Resume show restores the same deck and slide. Back follows visits; Previous follows deck order.

W or P toggles the pen. Editorial opens the palette beside the pen at the upper right, using icons on smaller screens. Tab cycles freehand, rectangle, line and arrow; Shift+Tab reverses. Active strokes, repeated keys, the picker, settings and inputs do not cycle shapes. All four tools draw in orange-red with a crosshair. The solid arrow widens from a point and aims where you release. Hold Shift for squares or 45° snapping.

With the pen on, click inside or near the edge of a rectangle, or on a line or arrow. Hover highlights the target. Handles take precedence over nearby strokes, then rectangle interiors. Drag the selection (including the box interior) to move it or drag a white handle to adjust a corner or endpoint. Dragging without first selecting still draws from a shared origin or inside a rectangle. Click empty space or press Esc to deselect. Releasing or losing pointer capture keeps the last valid position as one undo step. Esc during an adjustment cancels it. Delete or Backspace removes the selection. X clears; Z or Ctrl/⌘+Z undoes each drawing, move, adjustment, deletion or clear. Freehand marks have no editing handles. Marks survive putting the pen away within this session, deck, slide and layout only. Source images never change.

The reader and presentation follow the declared language order. Two languages use adjacent buttons with the active one highlighted (e.g. 中文 and English, or 中 and EN on narrow screens). A single language needs no selector. Three or more use a menu. Open Tools first on narrow classic decks. Use Tab to focus and Enter or Space to choose a button. Choosing the active language does not reload the page.

The reading area or ready slide fades in for about 160 ms unless reduced motion is enabled. Switching languages adds no visit and preserves the slide, zoom, pan within the new bounds, marks and undo stack in the same layout. Marks scale with the canvas, not individual objects. Keep translated figures aligned when annotating.

Q or L toggles the laser. Drag to leave a bright line with rounded ends and a soft red glow. Each segment stays bright for 0.3 seconds and then narrows and fades in place, oldest first, for about 1.8 seconds in total. Pause to point while the line fades. Releasing stops drawing without speeding up or restarting the fade. New strokes stay separate. Changing slides or tools or losing focus clears the trail. This does not create annotations. Reduced motion keeps just the spot.

At the same viewport, language and tool state, editorial keeps its header, background, zoom and navigation controls stable across slides. The evidence button stays disabled on slides without a destination. Exit replaces Next in place on the last slide. The chapter rail appears only where applicable. Cover, agenda and figure content can still use different layouts.

Editorial requests fullscreen on Start, Current or Resume and falls back to the window. Other presets start windowed. In an ordinary show one Esc returns to the reader, even if the browser handles fullscreen exit first. An editor, picker (G), settings or compact menu takes precedence; the browser may also leave fullscreen. Use the fullscreen button (under the magnifier in editorial) to continue windowed. Inspect evidence to leave temporarily and resume.

Arrows, Space and Home/End navigate. Mouse and touch jumps leave no selection ring. With the pen off, Tab visits the progress rail once. On the rail, arrows and Home/End preview; Enter or Space commits and Tab leaves without jumping. Keyboard focus is separate from the current slide. Inputs and models retain their local keys.

Drag the slider or enter a whole percentage from 100 to 500 (137 or 137%). Enter applies; Esc or blur cancels. Slider arrows step by 1%. Use +/− or Alt/Option + wheel to zoom, drag to pan, and 0 or reset for 100%. Print uses the reader.

When zoomed in, click a location in the bottom-right navigator or drag its viewport frame to pan continuously. With the pen off, Tab to the navigator and use arrows to pan by a quarter screen, or Enter / Space to center. The miniature follows the slide layout, including text, figures, tables and completed marks. Models use static previews rather than mirroring live rotation. Resetting zoom or changing slides closes it.

Printing shows all embedded rows, regardless of screen filters or collapsed previews. A preview-only table remains an excerpt; consult the source file for the rest. Check wide tables and repeated headers at the intended paper size.

## Editorial layout

For the complete example replace `new --example presentation` above with `new --example editorial`. Keep all paths fresh. See the [editable source](../examples/editorial/report.toml) and [walkthrough](../examples/editorial/README.md). Use `theme.preset = "editorial"`, hierarchical sections and normal reading spacing. The reader and the 29-slide show use the same local evidence. No postprocessing is required. The preset supplies layout and interactions, not illustrations, translations or conclusions.

Set `project.research_map.title` and group-level `question`, `agenda_label` and `chapters.routes = {number = "1", label = "Routes"}` for a top-level section named routes in this group's sections. Use strings or localized text for labels. Chapter numbers are display strings, never new IDs. The reading map falls back to the short TOC title or section title. Agenda labels fall back to group titles. Within a group the first slide's agenda_title precedes the map label and section name; chapter_label is the progress label.

Supply cover artwork and artwork_alt, then an agenda. In editorial mode a content slide with `front_matter = true` keeps its reader anchor but stays outside the chapter rail. A chapter_intro slide starts a chapter instead. Use figure_legend for the slide legend. G toggles thumbnail navigation. The magnifier menu includes fullscreen and system colour options. Legacy documents do not opt in.

## Color and motion

For schema 0.2, `preset` selects layout independently of `palette`. The default `taffish` embeds the homepage's warm white and midnight blue palettes offline. Choose `teal` for the earlier green design. Schema 0.1 is unchanged.

`mode` selects the initial appearance: `light` (default), `dark` or `system`. An inherited native detail session takes precedence over the current tab's saved choice, then the report default. System mode tracks the OS. The reader and slides share one choice. Printing uses white paper. Colors ease over 200 ms; slide content fades in over 160 ms once ready. Reduced motion disables both effects.

Replace the existing theme block rather than adding a second one. This example inherits both card surfaces:

```toml
[theme]
preset = "editorial"
mode = "light"
palette = "custom"

[theme.light]
primary = "#70429b"
accent = "#976332"
background = "#f7f3fb"

[theme.dark]
primary = "#d5afff"
accent = "#f3c28f"
background = "#181320"
```

Only `custom` accepts light or dark overrides and requires at least one. Use six-digit #RRGGBB for `primary` (actions), `accent` (decorative rules), `background` (page) or `surface` (cards). Unspecified fields inherit the corresponding TAFFISH colors. Run `lint --strict --fail-on-warn` to catch common text and action contrast problems. Inspect the projection and original plots separately. Source images, data legends and pen colors are not recolored.

## Authoring

- Existing reports keep schema 0.1, follow or explicit manual TOC and --out FILE. Opt into 0.2 explicitly. Export with `schema --schema-version 0.2`. Give sections, components, slides and decks stable IDs. Use id_prefix and stable component_id/id for referenced collection rows. Supply titles in declared languages and choose a declared language_default. Use either image or image_by_language with alt. Hidden TOC items retain their anchors.
- body.section_style defaults to cards. hierarchical requires parent before child, contiguous branches and at most five levels. body.reading_mode is normal or compact. project.research_map.groups points to top-level sections. links require a label and one section or component. Use table_preview.columns with key, label and optional unit, description, baseline. Reference legends by key, citations by reference ID. Explicit numbers are reserved before numbering common text.
- theme.preset: classic, academic, delivery, minimal or editorial; mode: light, dark or system. brand supports short_name, logo_light, logo_dark and footer. No user CSS, HTML, scripts, CDN or automatic translation.
- Define presentation.slides once. Each deck has an ordered list of slide IDs; omitted decks use declaration order. default_deck defaults to the first deck. entries maps individual components to matching slides. Without an entry the first matching slide in the deck wins, then section and ancestor fallbacks. target_slide must be reachable in every deck using that page.
- Set `citations = ["guide"]` on a slide to reference a bibliography entry. Numbered links combine slide and component citations in that order without duplicates, using the edition's reference numbers. Cover, agenda, chapter, overview and end slides accept an optional local artwork with artwork_alt. The agenda displays both its artwork and chapter buttons. Switching language or crossing a compact layout breakpoint does not add a visit.
- Source-backed tables and `rows_layout = "strip"` inherit each selected column's label and unit from table_preview.columns. Use table_note for additional context. For inline rows, include units in columns.
- Content slides need title, summary, reader_section and components. single references a plot, pair two distinct plots. reader_component sets the return point. Ordered figures may carry labels and a viewbox crop within the original local SVG geometry; the source is unchanged. figure_table accepts a plot and a table with row_key, row_ids and columns in original data order, or a plot with rectangular rows and columns. models uses one to four structure_viewer references. For presentation-only models declare presentation.resources and set reader_component to an actual body item. Each metric has label, unit, direction, range, denominator, source and value or missing=true. A labeled fallback replaces unavailable WebGL. cover, agenda and end need no placeholder image; chapter and overview need reader_section.
- No editions means one output. For `editions.build = ["main", "full"]` use --outdir NEW or --edition full --out NEW/report.html. No --force. Filter detail entries and their sources, not shared measurements; title_suffix and notices add edition context. Keep _audit private. Each report.effective.json replays content, not edition identity. Duplicate detail_id must share content and languages. Counts distinguish direct, nested-only and total; unknown descendants make coverage incomplete. Only embed trusted HTML: independent documents are not a security sandbox.
- assets.sharing is off, document (default, reuse plot data) or native (also reuse blocks of compatible opted-in details). In delivery.mode=package_paths, sources.path is relative to package_id, not --root. exact identifies an asset; data identifies inputs; prior requires prior_package_id. Verify delivered packages independently. Downloads require explicit embed_download=true, a local source, allowed file type and at most 20 MB.
- report_views.json records navigation; report_relations.json separates runtime assets and delivery claims; report_build.json binds sibling files. Checksums are not signatures. inspect-html works independently; list-assets checks for missing or mixed sidecars. inspect warns at 50,000,000 bytes and fails at 100,000,000.

Even `--edition main` preflights all declared editions in the original TOML. To preserve edition identity, use that TOML and the complete input root. For content alone, pass `report.effective.json` as `--spec` with that edition’s assets and a new `--out`, without `--edition`. The edition becomes null and the HTML digest can change.

## Migration

migrate keeps all editions; --root expands collections. Static checks alone cannot certify files. For prototypes run `migrate --from presentation-prototype --spec old.toml --format toml --out converted.toml` on each input independently. Resolve ambiguous IDs and merge manually. Compare round-trip trees, image hashes, languages, references and page order. Never postprocess the HTML in a Flow. See README for the extended synthetic example.
