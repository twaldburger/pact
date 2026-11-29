---
type: Reference
title: The terminal log
description: The terminal log - the requests that touch Azure DevOps, the calls they made, the bodies debug prints - how to read a line, what never appears in one, and the levels that quiet or widen it.
---

# The terminal log

PACT writes to the terminal it was started from, while it runs:

- one line for each request that touches Azure DevOps - `/api/ado` and
  `/api/ado/*` - and
- one line for each call the server made to Azure DevOps during that request.

Every other request - `/api/plan`, `/api/view`, `/api/plan-file`, the
collections, undo, help - prints nothing at all. The split is deliberate: the
browser already shows what the page asked for in DevTools' Network panel, and
the terminal shows what the server did on Azure DevOps' behalf. The agent
tooling (#308) calls the same endpoints with no browser in sight, which is the
other reason those presses keep their line.

Nothing else is logged: no plan reads, no grid events, no traffic per static
file. A line is an aid to reading what PACT did, not an audit trail.

## Levels

`PACT_LOG` is one variable with three positions, read from the environment the
server starts in, beside `PORT` and `PACT_DATA`:

| Value | What it prints |
| --- | --- |
| `off` | Nothing at all, from either boundary. |
| `info` | The default. One line per request that touches Azure DevOps, one line per call it made, the address as its path. |
| `debug` | The same lines, with the full address - query string and all - and each Azure DevOps call's request and response bodies beneath it. |

An unrecognised value behaves as `info` and says so once at startup, rather than
once per line, so a typo cannot silently leave somebody without logs:

```
PACT_LOG=verbose node server.mjs
PACT_LOG: "verbose" is not a level - off, info and debug are; logging at info.
```

## Reading a line

```
17:01:30.219 0008 ado GET    200    54ms https://dev.azure.com/timwaldburger/PACT/_apis/wit/workitems/60
17:01:30.589 0008 api POST   200   424ms /api/ado/import
17:01:32.641 0009 ado GET    200    44ms https://dev.azure.com/timwaldburger/PACT/_apis/wit/classificationnodes/iterations
17:01:32.861 0009 api POST   200   266ms /api/ado/sync
```

| Column | What it is |
| --- | --- |
| `17:01:30.219` | The wall clock time, to the millisecond, on this machine. |
| `0008` | The short id of the request. The app's line and every Azure DevOps call it caused carry the same one, so a run is read as a group. A call made outside any request gets an id of its own. |
| `api` or `ado` | Which side of the boundary the line is about: the app asking the server, or the server asking Azure DevOps. |
| `POST` | The method. |
| `200` | The status. A call that got no answer at all has `-`. |
| `424ms` | How long it took, measured on a monotonic clock. For an `api` line that is the whole request; for an `ado` line it is the call, body included. |
| The address | The path the call was made to: for `api`, the path alone; for `ado`, the whole organisation-and-project path. At `info`, everything before the `?`, and nothing from it. At `debug`, the whole address as called, with any credential-shaped parameter masked. |
| A code after the address | Present only when a call got no answer: the transport's own code, such as `ECONNRESET`. |

A call that never got an answer ends with the transport's own code, after the
address:

```
17:09:11.870 0005 ado GET    -    15021ms https://dev.azure.com/example/PACT/_apis/wit/workitems/12 ECONNRESET
```

`ECONNRESET` is a dropped connection, `ENOTFOUND` a name that does not resolve,
`TimeoutError` an instance that accepted the connection and said nothing back.
They are three different problems, so the code is printed rather than wrapped in
one sentence.

## What `debug` adds

**The whole address.** The query string comes back at this level because it is
read beside a body: `api-version=7.1`, `$depth=5`, `$fields=...`, `$expand=...`. The
parameters are what a reader checks when an answer is surprising, and having the
body on the next line is what makes them worth the width.

**The credential-name masker.** Because a query string is printed, a parameter
whose name looks like a credential - `token`, `key`, `sig`, `code`, `secret`,
`password`, and the variants `lib/log.mjs` lists - is printed as
`name=redacted`. The name stays, so the call is still identifiable; the value
never reaches a line. At `info` no parameter of any kind is printed, so the
masker has nothing to do there.

**The bodies.** Each Azure DevOps call's request body and response body are
printed on their own lines beneath it, indented to the address column, so the
columns above stay lined up and a run stays scannable:

```
17:22:54.983 0001 ado POST   200    73ms https://dev.azure.com/example/PACT/_apis/wit/wiql?api-version=7.1&$top=1000
                                         request: {"query":"SELECT [System.Id] FROM WorkItemLinks WHERE ...}
                                         response: {"queryType":"tree","queryResultType":"workItemLink",...}
```

A body longer than a readable length is cut and marked, so a body that stops
mid-sentence never reads as the whole answer:

```
                                         response: {"queryType":"tree",... (truncated: 1924 of 2724 characters not shown)
```

Bodies are printed for Azure DevOps calls only. The app's own `/api/*` payloads
are not printed at any level: the browser already shows them, and a second copy
of the plan in a scrollback buffer buys nothing.

## What never appears in a line

- **Any request or response header.** This is what keeps the token out, at every
  level: it travels only in the `authorization` header, and no header is ever
  printed. A test holds a known token and asserts its value, its halves and its
  base64 appear in no captured line, at `info` and at `debug` alike.
- **The query string at `info`.** An address is logged as its path, so no
  parameter of any kind reaches a line at that level. The credential-name masker
  exists only for `debug`, where the query is printed.
- **A credential-shaped parameter's value, at `debug`.** The parameter is named
  and printed `name=redacted`; its value is absent.

## A consequence of `debug`, stated rather than left to be noticed

Azure DevOps responses carry colleagues' **email addresses** in `assignedTo`,
so `debug` puts personal data into the terminal. On the owner's own machine that
is acceptable and was decided knowingly. It is written here so nobody meets it
as a surprise.

## Turning it off

The log is on by default at `info`. `PACT_LOG=off` silences it - both kinds of
line, none at all:

```
PACT_LOG=off node server.mjs
```

`PACT_LOG=debug` widens it:

```
PACT_LOG=debug node server.mjs
```

The change lands in the server, so the app needs a restart for a new value to
take effect.
