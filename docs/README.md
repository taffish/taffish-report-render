# taffish-report-render documentation

This directory documents the low-code TAFFISH report model used by
`taffish-report-render`.

Recommended reading order:

- Reading, presentation and edition delivery (0.5.0): [English](presentation.en.md) / [中文](presentation.zh.md)

0. Reading-follow and hierarchical navigation (0.4.1): [English](toc.en.md) / [中文](toc.zh.md)

1. Report spec:
   [English](report-spec.en.md) / [中文](report-spec.zh.md)
2. Component reference:
   [English](components.en.md) / [中文](components.zh.md)
3. Examples and flow integration:
   [English](examples.en.md) / [中文](examples.zh.md)
4. Runtime packs:
   [English](runtime-packs.en.md) / [中文](runtime-packs.zh.md)
5. Design boundaries:
   [English](design-boundaries.en.md) / [中文](design-boundaries.zh.md)

`help.md` is the terminal help source used by
`taf-taffish-report-render --help`. It should stay concise, plain-text, and
English-facing. Longer explanations belong in the language-specific manuals
above.

[interface.cwl](interface.cwl) is the self-contained English help-v1 form
description for compatible tools. Use [the wrapper guide](../README.md#machine-readable-help)
to distinguish host requests from renderer commands and locate the files
not collected through stdout.
