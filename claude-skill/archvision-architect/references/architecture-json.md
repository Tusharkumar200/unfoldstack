# Architecture JSON

A machine-readable form of the analysis. ArchVision AI for VS Code uses the same format, so a file produced here can be saved as `.archvision/architecture/architecture.json` and used as its drift baseline. The format does not depend on the extension.

```json
{
  "schemaVersion": 1,
  "name": "shopfront",
  "origin": "scan",
  "createdAt": "2026-01-31T09:00:00.000Z",
  "commit": "3ec5749",
  "filesScanned": 23,
  "summary": "One or two sentences.",
  "summaryStatus": "inferred",
  "technologies": [
    { "name": "Express", "category": "framework", "version": "^5.0.0", "evidence": [{ "file": "server/package.json", "line": 7 }] }
  ],
  "nodes": [
    {
      "id": "file:server/services/orderService.js",
      "type": "service",
      "name": "orderService.js",
      "status": "detected",
      "confidence": 1,
      "evidence": [{ "file": "server/services/orderService.js", "line": 1 }]
    }
  ],
  "edges": [
    {
      "id": "file:a.js|calls|file:b.js",
      "from": "file:a.js",
      "to": "file:b.js",
      "kind": "calls",
      "status": "detected",
      "confidence": 0.95,
      "evidence": [{ "file": "a.js", "line": 4 }]
    }
  ],
  "workflows": [
    {
      "id": "workflow:place-order",
      "name": "POST /api/orders",
      "auth": false,
      "steps": [{ "from": "file:a.js", "to": "file:b.js", "label": "place()", "kind": "calls", "status": "detected", "evidence": [{ "file": "a.js", "line": 4 }] }]
    }
  ],
  "envNames": [{ "name": "MONGO_URI", "evidence": [{ "file": "server/server.js", "line": 14 }] }],
  "unknowns": ["Hosting is not defined in this repository."]
}
```

## Fields

- `origin`: `scan` for existing code, `design` for a proposal.
- `status`: `detected`, `inferred`, or `recommended`. In a `design`, everything is `recommended`.
- `confidence`: 0 to 1. Use 1 for something declared in code, 0.9 for a call resolved through an import, and 0.8 or less for anything inferred.
- `evidence`: `file` relative to the project root with forward slashes, `line` from 1, and an optional `text` of at most 240 characters with secrets removed. Detected nodes and edges need at least one entry. Modules may leave it empty.
- Node `type`: `actor`, `application`, `module`, `page`, `component`, `endpoint`, `route`, `controller`, `service`, `middleware`, `model`, `entity`, `utility`, `config`, `test`, `source`, `database`, `integration`, `infrastructure`.
- Edge `kind`: `imports`, `calls`, `handles` (endpoint to handler), `guards` (endpoint to middleware), `reads`, `writes`, `references` (entity to entity), `requests` (HTTP between apps), `integrates` (to an outside service), `hosts`, `uses`.
- Technology `category`: `language`, `framework`, `database`, `auth`, `integration`, `testing`, `tooling`, `infrastructure`.
- Optional on nodes: `parent` (the id of a module or application), `description`, `technology`, `exports`; on endpoints `guards` (middleware names in order); on entities `fields`, each with `name`, `type`, `required`, `unique`, and optional `key` (`PK` or `FK`) and `references` (an entity name).

## Ids

Ids must be stable between runs, or every comparison looks like drift: `file:<path>`, `module:<path>`, `app:<path>`, `api:<METHOD> <path>`, `entity:<Name>`, `database:<Name>`, `integration:<Name>`, and `<from>|<kind>|<to>` for edges.

## Check it

`node scripts/check.mjs architecture.json <project root>` reports duplicate ids, references to missing nodes, detected facts without evidence, and cited files or lines that do not exist. It only reads files.
