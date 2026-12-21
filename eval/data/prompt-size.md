# Prompt size

Measured on December 20, 2026 from the current code, without calling a model.
For each of the 40 follow-up tasks in `eval/tasks/generation.json`, the prompt is
`systemPrompt("edit")` plus the `userMessage(...)` the eval sends (question, winter,
building ids, the short building summary and the current record program).
The building summary uses example values (homes 31, built 1923, 357 heat complaints,
peer percentile 95); the summary is a few dozen characters, so it barely moves the total.

| | Characters |
|---|---|
| System prompt (`systemPrompt("edit")`) | 18,353 |
| Full prompt, smallest task | 19,708 |
| Full prompt, median task | 19,726 |
| Full prompt, largest task | 19,782 |
| Answer (patch), median, from `eval/results/generation.json` | 297 |
