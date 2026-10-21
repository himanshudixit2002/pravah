# Module low-level designs

One document per bounded context. Each LLD covers responsibilities, entities and invariants, ports, use cases, state machines, tables and RLS policies, events published and consumed, and extension points.

| Wave | Module | Migration prefix | Depends on (tables / public API) |
| --- | --- | --- | --- |
| 1 | [identity-access](./identity-access.md) | `20261021010100` | foundation |
| 1 | [organizations](./organizations.md) | `20261021010200` | foundation |
| 1 | [billing-plans](./billing-plans.md) | `20261021010300` | foundation |
| 1 | [files](./files.md) | `20261021010400` | foundation |
| 1 | [audit](./audit.md) | `20261021010500` | foundation |
| 1 | [notifications](./notifications.md) | `20261021010600` | foundation |
| 1 | [customers](./customers.md) | `20261021010700` | foundation |
| 1 | [catalog](./catalog.md) | `20261021010800` | foundation, files |
| 1 | [tax](./tax.md) | `20261021010900` | foundation |
| 1 | [accounting](./accounting.md) | `20261021011000` | foundation |
| 2 | [inventory](./inventory.md) | `20261021020100` | catalog |
| 2 | [sales](./sales.md) | `20261021020200` | customers, catalog, tax, inventory |
| 2 | [purchasing](./purchasing.md) | `20261021020300` | catalog, inventory, tax |
| 2 | [marketplace](./marketplace.md) | `20261021020400` | catalog, organizations, files |
| 2 | [reporting](./reporting.md) | `20261021020500` | events only |
| 2 | [platform-admin](./platform-admin.md) | `20261021020600` | organizations, billing-plans, files |
| 2 | [payments](./payments.md) | `20261021020700` | sales, billing-plans, customers |
| 3 | [orders-fulfillment](./orders-fulfillment.md) | `20261021030100` | sales, inventory, customers, catalog |
| 3 | [rewards](./rewards.md) | `20261021030200` | sales, customers, catalog, files |
| 3 | [engagement](./engagement.md) | `20261021030300` | rewards, customers, inventory |
| 3 | [reviews](./reviews.md) | `20261021030400` | customers, catalog, sales |

Waves are the order migrations apply and the order modules were built; within a wave, modules do not depend on each other's tables.
