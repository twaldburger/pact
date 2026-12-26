---
type: Decision record
title: "Treat tags as separate vocabularies with typed keys and optional weights"
description: Why tags remain free text while typed keys, weights and colour keys carry structured meaning.
---

# Treat tags as separate vocabularies with typed keys and optional weights

People, Projects, Assignments and Milestones each have their own tag
vocabulary. A tag is free text and keys are a naming convention, not a fixed
schema: a typed tag is `key:value`, while an ordinary tag has no key and
malformed key syntax is not coerced into one.

A trailing `:<whole number>` on a typed tag is a weight: `api:EVE:30` is the tag
`api:EVE` with weight 30. The number is not part of the tag's identity for
chips, colours, the catalogue or the Filter. A key on a record is either wholly
weighted or wholly unweighted, and a half-weighted key is refused when the plan
is saved. Project weights are shares of that Project's own FTE-days and must
total 100. Person weights are absolute points of Availability and must total
more than zero and at most Availability.

Only the By tag report's People level splits a Person's planned FTE-days by
weight / Availability across the key's tags, with points below Availability
drawn as an `Unattributed` residual. Every other report ignores Person tag
weights for figures and matching, while descriptive views such as the Tag
matrix and record tables may still show them.

Keys also drive colour by key, chosen per level and stored in the plan so the
colours travel with the plan and Undo.

Rejected alternatives: impose a schema of keys (which blocks ad hoc use), make
weights relative percentages (which loses their absolute Availability meaning),
or let arbitrary reports apply Person weights (which leaves denominators and
attribution unclear).
