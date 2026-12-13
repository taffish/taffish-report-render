"""Schema 0.2 reader additions. Component markup stays anchored to the 0.1 shell."""

from __future__ import annotations

import csv
import re
from collections import defaultdict
from html import escape
from pathlib import Path


def setup(manifest, ctx):
    from . import cli

    ctx.reader_manifest = manifest
    ctx.reader_sections = {s["id"]: s for s in manifest["sections"]}
    ctx.reader_refs = {r["id"]: r for r in manifest.get("references", [])}
    ctx.reader_legends = {item["key"]: item for item in manifest.get("legends", [])}
    ctx.reader_sources = defaultdict(list)
    for source in manifest.get("delivery", {}).get("sources", []):
        ctx.reader_sources[source["component"]].append(source)
    ctx.reader_depths = {}
    if manifest.get("body", {}).get("section_style") == "hierarchical":
        for sid, item in ctx.reader_sections.items():
            parent = item.get("toc", {}).get("parent")
            if parent and parent not in ctx.reader_depths:
                raise cli.RenderError(f"{sid}: parent must precede child; use body.section_style=cards")
            ctx.reader_depths[sid] = ctx.reader_depths.get(parent, 0) + 1
            if ctx.reader_depths[sid] > 5:
                raise cli.RenderError(f"{sid}: heading depth exceeds h6; use body.section_style=cards")


def language_controls(languages, active):
    """Build one accessible control set; the deck mirrors the reader's choices."""
    from .cli import language_button_label

    if len(languages) < 2:
        return ""
    if len(languages) > 2:
        options = "".join(
            f'<option value="{escape(code)}" lang="{escape(code)}"'
            f'{" selected" if code == active else ""}>{escape(language_button_label(code))}</option>'
            for code in languages
        )
        return f'<select aria-label="Language" data-trr-language>{options}</select>'
    buttons = []
    for code in languages:
        label = escape(language_button_label(code))
        short = "中" if code == "zh" else escape(code.upper())
        buttons.append(
            f'<button type="button" data-lang-toggle="{escape(code)}" lang="{escape(code)}" '
            f'aria-label="{label}" aria-pressed="{str(code == active).lower()}">'
            f'<span class="trr-lang-name">{label}</span><span class="trr-lang-short">{short}</span></button>'
        )
    return "".join(buttons)


def _links(item, ctx):
    from . import cli

    links = []
    for link in item.get("links", []):
        target = link.get("section") or link["component"]
        links.append(f'<a data-trr-jump href="#{escape(target)}">{cli.i18n(link["label"])}</a>')
    for key in item.get("citations", []):
        ref = ctx.reader_refs[key]
        links.append(f'<a data-trr-jump href="#trr-reference-{escape(key)}">[{int(ref["number"])}]</a>')
    return '<div class="trr-links">' + "".join(links) + "</div>" if links else ""


def section(html, section, ctx):
    depth = ctx.reader_depths.get(section["id"])
    level = depth + 1 if depth else 2
    if depth:
        html = html.replace("<h2>", f'<h{level} data-trr-depth="{depth}">', 1)
        if ctx.reader_manifest.get("theme", {}).get("preset") == "editorial":
            html = html.replace('<section class="section" ',
                                f'<section class="section" data-section-depth="{depth}" ', 1)
    return html.replace("</h2>", f"</h{level}>" + _links(section, ctx), 1)


def _plot(html, item, ctx):
    from . import cli

    variants = item.get("image_by_language", {})
    languages, default = cli._locale.get()
    sources, paths = {}, {}
    for lang, rel in variants.items():
        path = cli.resolve_path(ctx.root, rel)
        paths[lang] = cli.report_relative_href(ctx, path, rel)
        if lang != default and rel != variants[default]:
            cli.record_asset(ctx, "image", item["id"], rel, path)
            sources[lang] = cli.data_uri(path)
    alt = item.get("alt", item.get("title", item["id"]))
    alts = {lang: cli.translated_value(alt, lang) if isinstance(alt, dict) else str(alt)
            for lang in languages}
    attrs = (f'data-trr-images="{escape(cli.script_safe_json(sources))}" '
             f'data-trr-paths="{escape(cli.script_safe_json(paths))}" '
             f'data-trr-alt="{escape(cli.script_safe_json(alts))}"')
    html = html.replace(' data-image-fit=', f' {attrs} data-image-fit=', 1)
    html = re.sub(r'(<img [^>]*?)alt="[^"]*"', lambda m: m[1] + f'alt="{escape(alts[default])}"', html, count=1)
    if item.get("layout") != "media":
        before, _, tail = html.partition("<figcaption>")
        caption, _, after = tail.partition("</figcaption>")
        start, _, body = before.partition(">")
        title, _, actions = caption.partition('<span class="plot-links">')
        extra = ""
        if item.get("caption") and (item.get("note") or item.get("note_items")):
            extra = f'<div class="plot-media-caption">{cli.i18n(item["caption"])}</div>'
        html = (start + "><figcaption>" + title + "</figcaption>" + body +
                after.removesuffix("</figure>") + extra + "</figure>")
        return html, '<span class="plot-links">' + actions
    return html, ""


def _table(html, item, ctx):
    from . import cli

    path = cli.resolve_path(ctx.root, item["source"])
    with path.open("r", encoding="utf-8", errors="replace", newline="") as handle:
        rows = csv.DictReader(handle, delimiter="\t")
        fields = rows.fieldnames or []
        total = sum(1 for _ in rows)
    preview = min(total, cli.int_value(item.get("preview_rows"), 8, minimum=0))
    count = cli.label(f"Preview: {preview} of {total} rows.", f"预览 {preview} 行，共 {total} 行。")
    scope = (cli.label("Search and sort cover embedded rows; copy a cell to get its full value.",
                       "搜索与排序限于内嵌行；复制单元格可获得完整值。")
             if "data-table-toolbar" in html else
             cli.label("Only preview rows are available to sort and copy.", "仅预览行可排序和复制。"))
    html = html.replace("</summary>", f'</summary><p class="trr-scope">{count} {scope}</p>', 1)
    columns = {c["key"]: c for c in item.get("columns", [])}
    glossary = []
    for i, column in enumerate(cli.display_table_columns(fields)):
        keys = [column.source, column.label, *column.variants.values()]
        key = next((k for k in keys if k and k in columns), None)
        if not key:
            continue
        col = columns.pop(key)
        name = cli.i18n(col.get("label", key))
        if "unit" in col:
            name += " (" + cli.i18n(col["unit"]) + ")"
        prefix = f'data-table-sort="{i}">'
        html = html.replace(prefix + cli.field_label(column.label), prefix + name, 1)
        info = cli.i18n(col.get("description", ""))
        if "baseline" in col:
            info += " · " + cli.label("Baseline: ", "比较基线：") + cli.i18n(col["baseline"])
        glossary.append(f"<dt>{name}</dt><dd><code>{escape(key)}</code> {info}</dd>")
    if columns:
        raise cli.RenderError(f"{item['id']}.columns: unknown or duplicate display columns: {sorted(columns)}")
    if glossary:
        html = html.replace('<div class="table-card-body">',
                            '<div class="table-card-body"><dl class="trr-columns">' +
                            "".join(glossary) + "</dl>", 1)
    return html


def _legend(item, ctx):
    from . import cli

    values = []
    for key in item.get("legend", []):
        entry = ctx.reader_legends[key]
        color = entry.get("color", "")
        color = color if re.fullmatch(r"#[0-9a-fA-F]{3,8}", color) else "currentColor"
        shape, line = entry.get("shape"), entry.get("line")
        mark = {"circle": "●", "triangle": "▲", "diamond": "◆", "cross": "✕"}.get(shape, "■")
        if line or shape == "line":
            mark = {"dashed": "╍", "dotted": "┈"}.get(line, "━")
        missing = (" · " + cli.label("Missing: ", "缺测：") + cli.i18n(entry["missing"])
                   if entry.get("missing") else "")
        values.append(f'<li><b aria-hidden="true" style="color:{color}">{mark}</b> '
                      f'{cli.i18n(entry["label"])}{missing}</li>')
    return '<ul class="trr-legend">' + "".join(values) + "</ul>" if values else ""


def _metrics(item):
    from . import cli

    rows = []
    for metric in item.get("metrics", []):
        value = cli.label("Missing", "缺测") if metric.get("missing") else escape(str(metric["value"]))
        details = [value + " " + cli.i18n(metric.get("unit", ""))]
        for key, en, zh in (("direction", "Direction", "方向"), ("denominator", "Denominator", "分母"),
                            ("range", "Range", "区间"), ("source", "Source", "来源")):
            if key in metric:
                details.append(cli.label(en, zh) + ": " + cli.i18n(metric[key]))
        rows.append(f'<dt>{cli.i18n(metric["label"])}</dt><dd>' + " · ".join(details) + "</dd>")
    return '<dl class="trr-metrics">' + "".join(rows) + "</dl>" if rows else ""


def _source_heading(item, ctx, sources):
    """Identify only the displayed original. Keep the entire inventory in details."""
    from . import cli

    default = cli.label("Materials", "资料") + f" · {len(sources)}"
    if (ctx.reader_manifest.get("theme", {}).get("preset") != "editorial"
            or item.get("type") != "plot_card" or item.get("layout") != "wide"):
        return default
    exact = [s for s in sources if s["role"] == "exact" and
             (s.get("asset") == "image" or s.get("asset", "").startswith("image_by_language."))]
    titles = []
    for lang in cli._locale.get()[0]:
        paths = [s["path"] for s in exact if s.get("language", "shared") in ("shared", lang)]
        if len(paths) != 1:
            return default
        titles.append(f'<span class="report-i18n" data-i18n-lang="{escape(lang)}">'
                      f'<code>{escape(paths[0])}</code></span>')
    return cli.label("File in package", "包内文件") + " " + "".join(titles)


def _sources(item, ctx):
    from . import cli

    labels = {"exact": ("Original", "原件"), "data": ("Source data", "来源数据"),
              "prior": ("Prior delivery", "前序交付")}
    rows = []
    sources = ctx.reader_sources.get(item["id"], [])
    for source in sources:
        name = source["path"]
        desc = cli.label(*labels[source["role"]])
        if source.get("prior_package_id"):
            desc += " · " + escape(source["prior_package_id"])
        desc += " · " + escape(source["package_id"])
        if source.get("language"):
            desc += " · " + escape(source["language"])
        if source.get("note"):
            desc += " · " + cli.i18n(source["note"])
        download = ""
        if source.get("embed_download"):
            path = cli.resolve_path(ctx.root, source["source"])
            uri = cli.data_uri_from_bytes(path.read_bytes(), "application/octet-stream")
            download = (f'<a data-trr-download href="{uri}" download="{escape(Path(name).name)}">'
                        f'{cli.label("Download", "下载")}</a>')
        rows.append(f'<li><span>{desc}</span><code>{escape(name)}</code>'
                    f'<button type="button" data-trr-copy>{cli.label("Copy path", "复制路径")}</button>'
                    f'{download}<small role="status"></small></li>')
    if not rows:
        return ""
    return (f'<details class="trr-sources"><summary>{_source_heading(item, ctx, sources)}</summary>'
            f'<ul>{"".join(rows)}</ul></details>')


def component(html, component, ctx):
    from . import cli

    kind = component.get("type")
    suffix = actions = ""
    if kind == "plot_card":
        html, actions = _plot(html, component, ctx)
    elif kind == "table_preview":
        html = _table(html, component, ctx)
    elif kind == "native_subreport" and len(component.get("detail_languages", [])) == 1:
        lang = escape(component["detail_languages"][0])
        suffix = f'<p class="trr-detail-language">{cli.label("Original language", "原件语言")} · {lang}</p>'
    if ctx.reader_manifest.get("delivery", {}).get("mode") == "package_paths":
        # Embedded actions have their own hash/button. An input-root path is
        # not a navigable URL relative to a delivered standalone document.
        source_links = (r'<a (?:class="(?:tree-action-link|alignment-action-link|table-source-link|'
                        r'subreport-source-link(?: primary)?)" )?href="(?!#|https?://)[^"]*" '
                        r'target="_blank" rel="noopener">.*?</a>')
        html = re.sub(source_links, "", html)
        actions = re.sub(source_links, "", actions)
    suffix += _legend(component, ctx) + _metrics(component) + _links(component, ctx)
    sources = _sources(component, ctx)
    wide = kind == "plot_card" and component.get("layout") == "wide"
    if wide and ctx.reader_manifest.get("theme", {}).get("preset") == "editorial":
        suffix += actions + sources
    else:
        suffix += sources + actions
    if not suffix:
        return html
    before, _, tag = html.rpartition("</")
    return before + '<div class="trr-component-extra">' + suffix + "</div></" + tag


def _brand(manifest, ctx):
    from . import cli

    brand = manifest.get("brand", {})
    parts = []
    for mode in ("light", "dark"):
        path = brand.get("logo_" + mode)
        if path:
            file = cli.resolve_path(ctx.root, path)
            cli.record_asset(ctx, "brand", "logo_" + mode, path, file)
            parts.append(f'<img data-trr-logo="{mode}" src="{cli.data_uri(file)}" alt="">')
    if brand.get("short_name"):
        parts.append(cli.i18n(brand["short_name"]))
    return '<div class="trr-brand">' + "".join(parts) + "</div>" if parts else ""


def _guide(manifest, ctx):
    from . import cli

    editorial = manifest.get("theme", {}).get("preset") == "editorial"
    roadmap = manifest.get("project", {}).get("research_map", {})
    groups = []
    for group in roadmap.get("groups", []):
        links = []
        for key in group["sections"]:
            section = ctx.reader_sections[key]
            chapter = group.get("chapters", {}).get(key, {})
            title = section["title"]
            if editorial:
                title = section.get("toc", {}).get("title", title)
            label = cli.i18n(chapter.get("label", title))
            if editorial:
                label = f"<span>{label}</span>"
            if chapter.get("number"):
                label = f'<b>{escape(chapter["number"])}</b> {label}'
            links.append(f'<a data-trr-jump href="#{escape(key)}">{label}</a>')
        intro = f'<strong>{cli.i18n(group["title"])}</strong>'
        if group.get("question"):
            intro += f'<p>{cli.i18n(group["question"])}</p>'
        targets = "".join(links)
        if editorial:
            intro = f'<div class="trr-map-copy">{intro}</div>'
            targets = f'<div class="trr-chapter-links">{targets}</div>'
        groups.append(f'<li>{intro}{targets}</li>')
    if not groups:
        return ""
    guide = '<ol class="trr-guide">' + "".join(groups) + "</ol>"
    if not editorial and not roadmap.get("title"):
        return guide
    title = cli.i18n(roadmap.get("title", {"en": "Research roadmap", "zh": "研究路线"}))
    return (f'<nav class="trr-roadmap" aria-labelledby="trr:roadmap">'
            f'<h2 id="trr:roadmap">{title}</h2>{guide}</nav>')


def _source_navigation(manifest, ctx):
    """Cross-index materials by question and chapter, with one download per source."""
    from . import cli

    items = []
    for sid, section in ctx.reader_sections.items():
        links = []
        for item in section.get("components", []):
            uid = item["id"]
            sources = ctx.reader_sources.get(uid, [])
            if sources:
                name = cli.i18n(item.get("title", uid))
                links.append(f'<a data-trr-jump data-trr-material href="#{escape(uid)}">{name} · {len(sources)}</a>')
        if links:
            parent = sid
            while ctx.reader_sections[parent].get("toc", {}).get("parent"):
                parent = ctx.reader_sections[parent]["toc"]["parent"]
            items.append((parent, f'<li><strong>{cli.i18n(section["title"])}</strong>{"".join(links)}</li>'))
    if not items:
        return ""
    groups = []
    for group in manifest.get("project", {}).get("research_map", {}).get("groups", []):
        body = "".join(links for sid, links in items if sid in group["sections"])
        if body:
            groups.append(f'<details><summary>{cli.i18n(group["title"])}</summary><ul>{body}</ul></details>')
    sections = "".join(links for _, links in items)
    return (f'<details class="trr-material-index"><summary>{cli.label("Materials index", "资料索引")}</summary>'
            f'{"".join(groups)}<details><summary>{cli.label("By section", "按章节")}</summary>'
            f'<ul>{sections}</ul></details></details>')


def _footer(manifest, ctx):
    from . import cli

    parts = []
    inventory = getattr(ctx, "reader_details", {})
    config = manifest.get("delivery", {}).get("configuration_path")
    if config:
        parts.append(f'<div class="trr-sources"><ul><li>{cli.label("Configuration", "配置文件")}'
                     f'<code>{escape(config)}</code><button type="button" data-trr-copy>'
                     f'{cli.label("Copy path", "复制路径")}</button><small role="status"></small></li></ul></div>')
    if inventory.get("total"):
        fields = []
        for key, label in (("direct", ("Direct", "直达")), ("nested", ("Nested only", "仅嵌套"))):
            keys = inventory[key]
            fields.append(f'<dt>{cli.label(*label)} · {len(keys)}</dt><dd>{escape(", ".join(keys))}</dd>')
        status = cli.label("Complete", "完整") if inventory["complete"] else cli.label(
            "Partial: unknown descendants", "部分原件的子报告不可核验")
        parts.append(f'<div class="trr-detail-summary">{cli.label("Distinct details", "独立详情")} · '
                     f'{inventory["total"]} · {status}<dl>{"".join(fields)}</dl></div>')
    refs = []
    for ref in sorted(ctx.reader_refs.values(), key=lambda r: r["number"]):
        refs.append(f'<li id="trr-reference-{escape(ref["id"])}" value="{int(ref["number"])}" '
                    f'tabindex="-1">{cli.i18n(ref["text"])}</li>')
    if refs:
        parts.append(f'<div class="trr-references"><h2>{cli.label("References", "参考文献")}</h2>'
                     f'<ol>{"".join(refs)}</ol></div>')
    footer = manifest.get("brand", {}).get("footer")
    if footer:
        parts.append(f'<p class="trr-brand-footer">{cli.i18n(footer)}</p>')
    return "".join(parts)


def extras(manifest, ctx):
    from . import cli

    theme, body = manifest.get("theme", {}), manifest.get("body", {})
    editorial = theme.get("preset") == "editorial"
    controls = [f'<div class="trr-tools" data-trr-theme="{escape(theme.get("mode", "light"))}" '
                f'data-trr-preset="{escape(theme.get("preset", "classic"))}" '
                f'data-trr-reading="{escape(body.get("reading_mode", "normal"))}">']
    icons = {
        "light": '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
        "dark": '<path d="M19 15a9 9 0 0 1-10-11A8.6 8.6 0 1 0 19 15Z"/>',
        "system": '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v3m-4 0h8"/>',
    }
    for mode, label in (("light", ("Light", "浅色")), ("dark", ("Dark", "深色")),
                        ("system", ("System", "系统"))):
        text = cli.label(*label)
        if editorial:
            text = ('<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" '
                    f'stroke="currentColor" stroke-width="1.7" stroke-linecap="round">{icons[mode]}</svg>'
                    f'<span class="toc-sr-only">{text}</span>')
        controls.append(f'<button type="button" data-trr-mode="{mode}">{text}</button>')
    controls.append("</div>")
    back = cli.label("Return to reading", "返回读点")
    if editorial:
        back = ('<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" '
                'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
                '<path d="M19 5v9H4m6-6-6 6 6 6"/></svg>'
                f'<span class="trr-return-text">{back}</span>')
    controls.append(f'<button type="button" data-trr-return hidden>{back}</button>')
    brand = _brand(manifest, ctx)
    guide = _guide(manifest, ctx)
    source_nav = _source_navigation(manifest, ctx)
    footer = _footer(manifest, ctx)
    if editorial:
        return {"sidebar": "".join(controls), "hero": "", "roadmap": guide,
                "footer": source_nav + footer + brand}
    return {"sidebar": brand + "".join(controls), "hero": guide + source_nav,
            "roadmap": "", "footer": footer}
