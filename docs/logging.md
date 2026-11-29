---
type: Reference
title: The terminal log
description: The two lines the server writes to its terminal - the requests it answered and the calls it made to Azure DevOps - how to read one, what never appears in one, and the variable that silences it.
---

# The terminal log

PACT writes to the terminal it was started from, while it runs:

- one line for each API request the app sent the server, and
- one line for each call the server made to Azure DevOps, if that request made
  any.

Nothing else is logged: no plan reads, no grid events, no traffic per static
file. A line is an aid to reading what PACT did, not an audit trail.

The other half of a debugging session is the browser's own. Open DevTools'
Network panel to see each call the page made: method, address, status, the
payload it sent and the answer it got. Nothing in the page was changed for this
log, and nothing about it needs to be.

## Reading a line

```
17:01:30.219 0008 ado GET    200    54ms https://dev.azure.com/timwaldburger/PACT/_apis/wit/workitems/60?$expand=relations&api-version=7.1
17:01:30.589 0008 api POST   200   424ms /api/ado/import
17:01:32.641 0009 ado GET    200    44ms https://dev.azure.com/timwaldburger/PACT/_apis/wit/classificationnodes/iterations?$depth=5&api-version=7.1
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
| The address | The path for `api`, the full address for `ado`. |

A call that never got an answer ends with the transport's own code, after the
address:

```
17:09:11.870 0005 ado GET    -    15021ms https://dev.azure.com/example/PACT/_apis/wit/workitems/12?api-version=7.1 ECONNRESET
```

`ECONNRESET` is a dropped connection, `ENOTFOUND` a name that does not resolve,
`TimeoutError` an instance that accepted the connection and said nothing back.
They are three different problems, so the code is printed rather than wrapped in
one sentence.

## What never appears in a line

- **The token.** It travels only in the `authorization` header, and no header is
  logged. A test holds a known token and asserts its value, its halves and its
  base64 appear in no captured line.
- **Any request or response body.** No body is logged at all, which is what
  keeps redaction a rule rather than a hope.
- **A credential-looking query parameter's value.** The query itself is logged,
  because `api-version`, `$depth` and `$expand` are what make a surprising
  answer readable. But a parameter whose name looks like a credential - `token`,
  `key`, `secret`, `sig`, `signature`, `code`, `password`, `credential`,
  `auth`, `access_token`, `pat` - is written as `name=redacted`, with its name
  kept so the call is still identifiable.

## Turning it off

The log is on by default. `PACT_LOG=off` silences it - both kinds of line, none
at all:

```
PACT_LOG=off node server.mjs
```

It is read from the environment the server starts in, beside `PORT` and
`PACT_DATA`.