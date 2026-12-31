# Contributing to TraceDelta

感谢一起改进 TraceDelta。欢迎用中文或英文提交问题和改动。Please use synthetic data only.

## Reporting a bug

Describe the browser or Node.js version, file extension, log format, expected counts and actual counts. Reproduce with a generated fixture or a few invented JSONL events. Never post a real session, path, account identifier, prompt, token or private report. A cropped screenshot can still expose project names.

## Local checks

Use Node.js 26.13.1 or a compatible version with native Zstandard support for the tests and fixture generator. The app itself requires only a modern browser.

```sh
node --test tests/*.cjs
node build.cjs rebuilt.html
node example.cjs new-examples
node report.cjs --input new-examples/synthetic.jsonl.zst --end 2026-08-31T00:00:00+08:00 --out check.html
```

1. Change the source in `src/` and add a regression test under `tests/`. Use fresh output names on repeated builds.
2. Open `rebuilt.html` offline. Import the generated Zstd sample. Check 2,955 work rows, 331 reviews, time and version comparisons, and the 30-day export.
3. Switch between Chinese and English after import, check the help dialog, and open a Markdown export and standalone report in each language. Check that the result contains no input text, paths or identifiers. Keep the content security policy and avoid remote dependencies.
4. Include an updated single-file build if the app changed. Review the exact files being staged. The ignore list is a convenience and cannot guarantee privacy.

Changes to import or aggregation should cover malformed records, missing fields and duplicate events. Changes to the decoder should compare against Node's native output and test truncated frames.

## Source map

| Files | Responsibility |
| --- | --- |
| `src/reader.js`, `src/browser.js`, `src/zstd.js` | Chunk boundaries, compressed input and cancellation |
| `src/parser.js` | Schema normalization, thread attribution and de-duplication |
| `src/i18n.js` | Browser language detection, manual overrides and static labels |
| `src/analysis.js`, `src/app.js` | Comparison, export and team summaries |
| `src/insights.js`, `src/report.*`, `src/template.js` | Aggregation and standalone interactive report |
| `build.cjs`, `example.cjs`, `report.cjs` | Packaging, synthetic fixtures and CLI |

By submitting a contribution you agree to license it under the project's [MIT license](LICENSE).
