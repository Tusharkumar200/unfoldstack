# Change impact and drift

## Impact of a change

1. **Get the change.** `git diff --stat <base>` and then `git diff <base>`. Without Git, ask which files changed.
2. **Name what changed.** The functions, types, routes, or columns, not only the files. Separate changes in *contract* (signature, return shape, route, schema, error behavior) from changes in *implementation*. Contract changes travel much further.
3. **Direct dependents.** Search for imports of the changed file, then open each one and see whether it uses the changed symbol. An import that does not use it is not affected.
4. **Go outward.** Repeat for each affected file until you reach an entry point: endpoint, page, job, or command. Record the path.
5. **Look sideways** for links that imports do not show: string-keyed events, shared tables, cache keys, environment variables, HTTP calls between apps, serialized data already stored.
6. **Tests.** List the tests that reach the change, and changed behavior that no test covers.

### Confidence

| Confidence | When |
| --- | --- |
| High | Uses the changed symbol directly, and its contract changed |
| Medium | Uses it directly but only the implementation changed, or it is one step removed |
| Low | Reached through several steps, or through a shared name you could not confirm |

Impact is a prediction. Say "may affect" and give the path, so the reader can judge it. Distance alone does not make something safe: a changed database column can break code that never imports the changed file.

Finish with a short checklist of specific things to verify, for example "Place an order with two of the same product and check the total", not "Test thoroughly".

## Drift

Drift is a difference between the intended architecture and the code. Compare against, in order of preference: a saved `architecture.json`, architecture documents or decision records, then the README.

1. Extract the checkable claims: components, endpoints, tables, allowed dependencies, technologies, file paths.
2. Look for each one in the code.
3. Look the other way: important things in the code that the document never mentions.
4. Sort the results:
   - **Broken rule**: the code does something the design forbids
   - **Missing**: documented but not in the code
   - **Undocumented**: in the code but not documented
   - **Stale reference**: a path, command, or name that no longer exists

For each, cite both sides and recommend which should change. Drift is not always the code's fault; often the document is simply out of date. Offer the document edits as a proposal and wait for a yes before applying them.

Before reporting something as missing, search for it under other names. Most false drift reports are renames.
