"""Offline screen palette overrides for schema 0.2; never recolor report data."""
from __future__ import annotations

from collections.abc import Iterator

from .spec import PALETTE_FIELDS, validate_theme


# Reference the same inherited colors as the built-in taffish screen palette.
# Accent is decorative and is never used to carry small text by itself.
_DEFAULTS = {
    "light": dict(background="#f8f6f0", surface="#ffffff", primary="#0b4fb3",
                  ink="#182332", muted="#5e6876", on_action="#ffffff"),
    "dark": dict(background="#0d111a", surface="#141a25", primary="#96bfff",
                 ink="#edf2ff", muted="#aabbd3", on_action="#0d1b31"),
}


def effective_theme(doc: dict) -> dict:
    """Report defaults to inspection tools without changing the author's TOML."""
    return {"preset": "classic", "mode": "light", "palette": "taffish", **doc.get("theme", {})}


def custom_palette_css(theme: dict) -> str:
    """Only fixed property names and validated hex literals can reach the style block."""
    validate_theme(theme)
    if theme.get("palette") != "custom":
        return ""
    rules = []
    for mode in ("light", "dark"):
        if mode not in theme:
            continue
        fields = theme[mode]
        styles = " ".join(f"--trr-{key}: {fields[key]};" for key in PALETTE_FIELDS if key in fields)
        rules.append(f':root[data-palette="custom"][data-theme="{mode}"] {{ {styles} }}')
    return "@media screen {\n" + "\n".join(rules) + "\n}"


def _luminance(color: str) -> float:
    def linear(index: int) -> float:
        value = int(color[index:index + 2], 16) / 255
        return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4

    return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5)


def contrast_warnings(theme: dict) -> Iterator[tuple[str, str]]:
    """Check text against both inherited and overridden surfaces in each mode."""
    if theme.get("palette") != "custom":
        return
    for mode, defaults in _DEFAULTS.items():
        changes = theme.get(mode, {})
        colors = {**defaults, **changes}
        pairs = [(fg, bg) for fg in ("ink", "muted", "primary") for bg in ("background", "surface")]
        for foreground, background in [*pairs, ("on_action", "primary")]:
            if foreground not in changes and background not in changes:
                continue
            low, high = sorted(_luminance(colors[role]) for role in (foreground, background))
            ratio = (high + 0.05) / (low + 0.05)
            if ratio < 4.5:
                field = foreground if foreground in changes else background
                yield (f"theme.{mode}.{field}",
                       f"low contrast: {foreground} {colors[foreground]} on {background} "
                       f"{colors[background]} ({ratio:.3f}:1; expected at least 4.5:1)")
