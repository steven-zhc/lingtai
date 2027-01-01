# Documentation

The [public handbook](https://lingtai.hczhang.com/docs/fit/) covers setup and use.
This repository also holds the operating guide, decisions and research.

- **Start here** · [Requirements](requirements.md) · [Install](install.md) · [Tutorial](tutorial/index.md) · [Safety](safety.md) · [Agent setup](agents.md)
- **Follow a ticket** · [Concepts](concepts.md) · [Board](board.md) · [Teams](team.md) · [Writing tickets](tickets.md) · [One ticket](one-ticket.md)
- **Configure checks** · [Recipe](recipe.md) · [Plugins](plugins/index.md) · [Checks and spend](checks-and-spend.md) · [Acceptance](acceptance.md) · [Seeds](seeds.md)
- **Operate** · [CLI](cli.md) · [Operating guide](operating.md) · [When it fails](when-it-fails.md) · [Upgrade to 0.16](upgrading-to-0.16.md) · [Upgrade to 0.17](upgrading-to-0.17.md)
- **Contribute** · [Getting started](../CONTRIBUTING.md) · [Reference](reference.md) · [Events](events.json) · [Translation guide](zh/README.md)

## Decisions

Each topic has one architecture decision record (ADR). When a decision
changes, edit that topic's file. The status describes the decision.
See [archived decisions](decisions-archive/README.md) for older citations.

| ADR | Title | Status |
|---|---|---|
| [0100](decisions/0100-one-append-only-log.md) | Event log and storage | accepted |
| [0101](decisions/0101-typescript-packages-effect-unbuilt.md) | TypeScript workspace and Effect | accepted |
| [0102](decisions/0102-one-conductor-holds-the-lock.md) | Conductor lock and shutdown | accepted |
| [0103](decisions/0103-a-pass-is-ten-fixed-steps.md) | Nine steps and the `proposed` router | accepted |
| [0104](decisions/0104-the-recipe-is-the-pipeline.md) | Project recipe | accepted |
| [0105](decisions/0105-a-plugin-is-a-declaration-and-an-implementation.md) | Plugin declarations and implementations | accepted |
| [0106](decisions/0106-a-role-keeps-its-powers-across-runtimes.md) | Agent roles and runtimes | accepted |
| [0107](decisions/0107-the-agent-gets-what-the-recipe-allows.md) | Agent environment | accepted |
| [0108](decisions/0108-a-refusal-buys-a-round.md) | Failure and recovery | accepted |
| [0109](decisions/0109-the-core-takes-a-ticket.md) | Tickets, claims and attempts | accepted |
| [0110](decisions/0110-tokens-on-the-event-money-at-display.md) | Spend and estimates | accepted |
| [0111](decisions/0111-the-board-is-a-local-app.md) | Board and run logs | accepted |
| [0112](decisions/0112-the-site-projects-the-repository.md) | Documentation site | accepted |
| [0113](decisions/0113-distribution-is-a-versioned-binary.md) | Release distribution | accepted |
| [0114](decisions/0114-a-github-app-not-a-token.md) | GitHub access | accepted |
| [0115](decisions/0115-unit-gates-integration-follows.md) | Unit and integration tests | accepted |
| [0116](decisions/0116-the-project-is-lingtai.md) | Project name | accepted |
| [0117](decisions/0117-configuration-is-config-yml-and-the-environment.md) | Machine configuration | accepted |
| [0118](decisions/0118-a-hold-explains-itself.md) | Waiting for a person | accepted |
| [0120](decisions/0120-a-reason-is-a-type.md) | Typed reasons and step outcomes | accepted |
| [0121](decisions/0121-the-cli-output-and-input-contract.md) | CLI output and help | accepted |
| [0122](decisions/0122-several-passes-share-one-conductor.md) | Concurrent attempts | accepted |
| [0123](decisions/0123-the-report-counts-what-the-log-holds.md) | Ticket reports | accepted |
| [0124](decisions/0124-a-stream-fold-is-cached-as-a-snapshot.md) | Stream snapshots | accepted |
| [0125](decisions/0125-setup-is-one-module-two-inputs.md) | Terminal and board setup | accepted |
| [0126](decisions/0126-a-stop-is-a-lock-and-an-unlock.md) | Stop locks | accepted |
| [0127](decisions/0127-what-an-agent-can-reach.md) | Agent sandbox | accepted |
| [0128](decisions/0128-the-project-aggregate-holds-every-project-fact.md) | Project state and recipes | accepted |
| [0129](decisions/0129-one-module-owns-each-aggregate.md) | Aggregate ownership | accepted |
| [0130](decisions/0130-a-project-is-solo-or-team.md) | Solo and team projects | proposed |
| [0131](decisions/0131-a-pr-goes-from-draft-to-merged.md) | PR lifecycle | proposed |
| [0132](decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md) | Acceptance cases | proposed |
| [0133](decisions/0133-a-prompt-is-measured-by-evals.md) | Prompt evals | accepted |
| [0134](decisions/0134-cases-are-built-from-a-list-of-abilities.md) | Case construction from measured abilities | proposed |

## Experiments

Browse the [experiment records](experiments/), [sandbox experiment 017](milestone/0.14.0/017-srt-under-lingtai.md) and [research](research/).

## History

These drawings and plans describe designs at the time they were written.

- [Architecture](architecture.html) · [The pass](the-pass.html) · [The attempt](the-attempt.html)
- [Design notes](design/) · [Milestone plans](milestone/) · [Roadmap](roadmap.md)
