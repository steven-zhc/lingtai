No design note for #1637: the ticket already gives the whole shape, so implement it from the ticket.

`.github/workflows/integration.yml:114` reads `run: pnpm test:integration --reporter=default --reporter=json --outputFile.json=integration-${{ matrix.store }}.json`, as the ticket says. The upload at `:115-120` reads that JSON file, so `default` and `json` stay and `--reporter=github-actions` is added beside them. Every edge is either decided in the ticket or doesn't apply to a single workflow line.

Only the next integration run on GitHub can show the annotations; no unit-level check can stand in for that before the merge. Before then, the check is that `pnpm lint` is green and the YAML still parses.
