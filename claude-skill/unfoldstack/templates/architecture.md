# {Project} architecture

{Two or three sentences: what it does, who uses it, how it is put together.}

Read: {folders}. Not read: {folders, or "nothing"}. Revision: {commit}.

## At a glance

| Part | Technology | Role | Source |
| --- | --- | --- | --- |
| {name} | {technology} | {role} | `{path:line}` |

## Context

{What to notice.}

{C4 context diagram}

## Containers

{C4 container diagram}

## How a request works

{One important request, as a sequence diagram, with a citation for each step.}

## API

| Endpoint | Handler | Guards | Source |
| --- | --- | --- | --- |

## Data

{ER diagram, then anything the diagram cannot show}

## Outside services

| Service | Used for | Called from |
| --- | --- | --- |

## Configuration

{Environment variable names and where each is read. No values.}

## Inferred, not proven

- {claim}: {reason}, {confidence}

## Unknown

- {question, and who or what could answer it}
