# Architecture review

Look for problems in structure, not style. Report a finding only if you can point at the lines and describe how it causes harm.

## What to check

| Area | Question | Evidence that counts |
| --- | --- | --- |
| Layering | Do handlers contain queries, or UI code import data models? | The query or import line |
| Cycles | Do modules import each other? | Every import in the loop |
| Coupling | Does one change force edits in many places? | Several files repeating the same knowledge |
| Responsibilities | Does a unit do unrelated jobs? | The jobs, with a line for each |
| Authentication | Can a state-changing endpoint be reached without it? | The route plus every layer above it |
| Authorization | Is record ownership checked, not only sign-in? | The query without an owner condition |
| Input | Is outside input validated before use? | Path from the request to the use |
| Consistency | Can a multi-step operation stop halfway? | The steps and the missing transaction or compensation |
| Failure | What if an outside call is slow or fails? | The call without a timeout or handling |
| Contracts | Do similar endpoints differ in naming, errors, or paging? | Two contrasting examples |
| Data | Are common queries unindexed or unbounded? | The query and the schema |

If the project keeps its own rules (`.unfoldstack/rules.json`, decision records, contributing guide), check those first and name the rule in each finding.

## Severity

- **High**: exposes data, loses money or data, or blocks operation under plausible conditions
- **Medium**: makes likely changes error-prone, or breaks a stated rule
- **Low**: inconsistency or clean-up

Judge by what happens in this project. A missing index on a ten-row table is low.

## Before you report

Try to disprove each finding. Is there a guard at a higher level? Is the file actually used? Is there a comment or decision record explaining it? If doubt remains, keep the finding and state the doubt.

Write each one as: title, severity, evidence, what goes wrong in a concrete scenario, smallest fix. Order by severity. Five solid findings beat twenty weak ones, and "no significant problems found in the areas I read" is a valid result.
