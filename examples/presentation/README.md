# One document, two decks, two editions

Run from the source root, with a working Python 3.11+ installation. No third-party Python packages or network are required.

```sh
export PYTHONPATH=python PYTHONDONTWRITEBYTECODE=1
bin/report-render new --example presentation --outdir example-source
bin/report-render render --spec example-source/report.toml --root example-source --outdir delivery --validate
bin/report-render inspect-html delivery/full/report.html --json --validate
```

The [spec](report.toml) here is the generated template. Use the new command to generate its two SVG files, data table and checksum-verified native detail. Start in the main reader, open Discussion from the second plot and follow a source back into the reader. The full reader adds one detail. Use the browser fixture generator in the [README](../../README.md) for a longer example.

[中文说明](../../docs/presentation.zh.md) · [English instructions](../../docs/presentation.en.md)
