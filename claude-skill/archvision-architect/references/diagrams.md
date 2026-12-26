# Diagrams in Mermaid

One diagram answers one question. Around 15 boxes is comfortable; past 25, split it. Put a sentence above each diagram saying what to notice, and a citation list below it.

## Syntax that keeps Mermaid valid

- Ids: letters, digits, and underscores only. Avoid `end`, `class`, `click`, `style`, `graph`, and `subgraph` as ids.
- Put every flowchart label in double quotes: `api["POST /orders"]`. Inside labels write `#quot;` for a double quote.
- Edge labels: `a -->|"reads"| b`.
- Sequence diagrams: declare participants first (`participant S as orderService`). Avoid `;` and `#` in message text.
- ER diagrams: attribute lines are `type name`, optionally followed by `PK` or `FK`. Types cannot contain spaces or brackets, so write `string_array`, not `string[]`.
- Never paste raw source or HTML into a label.
- Solid lines are detected and dotted lines (`-.->`) are inferred. For recommended parts add `:::recommended`, and define `classDef recommended stroke-dasharray:4 4`.

## C4

Use flowcharts for C4. Mermaid's own C4 syntax is experimental and renders poorly in many viewers.

**Context**: people, this system as a single box, and outside systems. No internal parts.

```mermaid
flowchart TB
  customer(["Customer"])
  shop["Shopfront<br/>Sells products online"]
  stripe["Stripe<br/>Takes payments"]
  customer -->|"browses and buys"| shop
  shop -->|"charges cards"| stripe
```

**Container**: things that run or store data separately, such as a web app, an API, a worker, or a database. A folder is not a container. Name the technology and the protocol between containers.

**Component**: the main building blocks inside one container and how they depend on each other. Use the project's own names.

Do not mix levels in one diagram.

## Entity relationships

```mermaid
erDiagram
  USER ||--o{ ORDER : places
  ORDER {
    objectid _id PK
    objectid user FK
    number total
  }
```

`||` exactly one, `o|` zero or one, `|{` one or more, `o{` zero or more. Get the ends from required fields and unique constraints. If the code does not settle it, use the looser form and say so.

## Sequence

```mermaid
sequenceDiagram
  actor U as Customer
  participant P as Checkout page
  participant A as POST /api/orders
  participant S as orderService
  participant D as MongoDB
  U->>P: Place order
  P->>A: items
  A->>S: place(user, items)
  S->>D: create order
  S-->>A: order
  A-->>P: 201
```

Use the real function names. Show the failure path with `alt` when it matters, for example what happens if payment succeeds and saving fails. Show middleware as a participant when it can stop the request.

## Data flow

Left to right (`flowchart LR`): sources, processes, stores. Label arrows with the data that moves, not the function called. Mark where data crosses a trust boundary with a subgraph.

## Deployment

Draw only what configuration shows: containers, ports, volumes, pipelines. If hosting is not in the repository, write "hosting is not defined in this repository" instead of guessing a cloud provider.
