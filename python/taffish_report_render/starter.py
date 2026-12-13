"""A portable, synthetic, non-scientific example, also used by image smoke."""
from pathlib import Path
import shutil
import tomllib

PRESENTATION = '''schema_version = "0.2"
template = "taffish-flow-report"
languages = ["zh", "en"]
language_default = "zh"

[project]
title.zh = "两组示例数据"
title.en = "Two synthetic groups"

[toc]
interaction = "follow"

[body]
section_style = "hierarchical"
reading_mode = "compact"

[theme]
preset = "academic"
mode = "system"

[assets]
sharing = "document"

[editions]
build = ["main", "full"]

[[project.research_map.groups]]
id = "question"
title.zh = "两组差别在哪里？"
title.en = "How do the groups differ?"
sections = ["comparison"]

[[sections]]
id = "comparison"
title.zh = "1. 两组比较"
title.en = "1. Group comparison"

[[sections.components]]
id = "scores"
type = "plot_card"
layout = "wide"
title.zh = "1.1 平均值"
title.en = "1.1 Means"
image = "figures/means.svg"
alt.zh = "两组平均值的柱形示意图"
alt.en = "Bars showing the two example means"
toc.visible = false
citations = ["guide"]

[[sections.components]]
id = "spread"
type = "plot_card"
layout = "wide"
title.zh = "1.2 组内分布"
title.en = "1.2 Within-group distributions"
image = "figures/spread.svg"
alt.zh = "两组样本分布示意图"
alt.en = "Distribution of observations in each group"
toc.visible = false

[[sections.components]]
id = "check_link"
type = "native_subreport"
title.zh = "查阅详细记录"
title.en = "Review the detailed records"
path = "details/check.html"
embed_policy = "always"
detail_id = "check"
detail_languages = ["zh"]
editions = ["full"]
toc.visible = false

[[references]]
id = "guide"
text.zh = "示例说明，第 1 节（合成题录）"
text.en = "Example notes, section 1 (synthetic citation)"

[delivery]
mode = "package_paths"

[[delivery.sources]]
component = "scores"
role = "exact"
package_id = "current"
asset = "image"
path = "figures/means.svg"

[[delivery.sources]]
component = "spread"
role = "data"
package_id = "current"
path = "support/observations/paired_group_comparison_with_a_long_stable_identifier_for_narrow_screen_layout_checks/observations.tsv"

[presentation]
default_deck = "brief"

[[presentation.slides]]
id = "means"
reader_section = "comparison"
components = ["scores"]
title.zh = "先看平均值"
title.en = "Start with the means"
summary.zh = "两根柱子分别表示两组的平均值。"
summary.en = "Each bar represents one group mean."

[[presentation.slides]]
id = "compare"
reader_section = "comparison"
reader_component = "spread"
components = ["scores", "spread"]
layout = "pair"
title.zh = "再看组内差异"
title.en = "Check the variation"
summary.zh = "结合分布阅读平均值。"
summary.en = "Read each mean alongside its distribution."

[[presentation.decks]]
id = "brief"
title.zh = "快速汇报"
title.en = "Briefing"
slides = ["means", "compare"]

[[presentation.decks]]
id = "review"
title.zh = "讨论"
title.en = "Discussion"
slides = ["compare", "means"]
entries = { scores = "means" }
'''


def make_editorial(root: Path, render_detail) -> None:
    """Materialize the same editable source in a checkout and in the image."""
    source = Path(__file__).resolve().parents[2] / "examples" / "editorial"
    root.mkdir(parents=True, exist_ok=False)
    for name in ("report.toml", "detail.toml", "observations.tsv"):
        shutil.copyfile(source / name, root / name)
    (root / "figures").mkdir()
    for image in sorted((source / "figures").glob("*.svg")):
        shutil.copyfile(image, root / "figures" / image.name)
    render_detail(root / "detail.toml", root, root / "details" / "records.html")


def make_example(root: Path, render_detail) -> None:
    root.mkdir(parents=True, exist_ok=False)
    figures = root / 'figures'
    figures.mkdir()
    groups = {"A": (55, 90, 125), "B": (65, 120, 175)}
    bars, dots = [], []
    for center, values in zip((135, 365), groups.values()):
        mean = sum(values) / len(values)
        bars.append(f'<rect x="{center - 65}" y="{220 - mean:g}" width="130" height="{mean:g}"/>')
        for offset, value in zip((-15, 0, 15), values):
            dots.append(f'<circle cx="{center + offset}" cy="{220 - value}" r="10"/>')
    for name, shape in [('means', ''.join(bars)), ('spread', ''.join(dots))]:
        (figures / f'{name}.svg').write_text(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 260" width="500" height="260">'
            '<rect width="500" height="260" fill="#eff8f6"/><path stroke="#527575" d="M25 220H475"/>'
            f'<g fill="#118574">{shape}</g><text x="130" y="245">A</text><text x="365" y="245">B</text></svg>',
            encoding='utf-8')
    table = tomllib.loads(PRESENTATION)['delivery']['sources'][1]['path']
    (root / table).parent.mkdir(parents=True)
    rows = "".join(f"{name}\t{v}\t{name}{i}\n" for name, values in groups.items()
                   for i, v in enumerate(values, 1))
    (root / table).write_text('group\tvalue\tobservation\n' + rows, encoding='utf-8')
    (root / 'report.toml').write_text(PRESENTATION, encoding='utf-8')
    child = root / 'detail.toml'
    child.write_text(f'''schema_version = "0.2"
template = "taffish-flow-report"
languages = ["zh"]
language_default = "zh"
[assets]
sharing = "native"
[project]
title.zh = "示例明细"
[[sections]]
id = "records"
title.zh = "记录"
[[sections.components]]
id = "observations"
type = "table_preview"
title.zh = "原始记录"
source = "{table}"
''', encoding='utf-8')
    render_detail(child, root, root / 'details' / 'check.html')
