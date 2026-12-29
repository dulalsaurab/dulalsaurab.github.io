---
layout: post
title: "Who Said It, and May You See It?"
author: Saurab Dulal
date: 2026-12-22
description: "What we learned giving AI agents company knowledge: a catalog that points instead of copying, and a shared project memory where every entry carries a verified name."
tags: [AI, Agents, Security, MCP, Engineering]
categories: blog
giscus_comments: true
related_posts: true
---

The first rule we wrote into the code that answers agents' questions wasn't about search. It was about what to say when we don't know:

> An answer stripped of its owner, review and staleness is worse than no answer, because it arrives wearing the catalog's authority.

So when nothing in the catalog matches, our service says so, in a word: `UNGOVERNED`. It doesn't guess, and it doesn't hand back the nearest paragraph and let the agent sound sure of it.

This post is about two related pieces of work, both built to give AI agents company knowledge without losing track of two things: **who said it**, and **who's allowed to see it**. One is a read path, a catalog that tells agents what the company knows and where it lives. The other is a write path, a shared memory where a team records what it learns, with each entry signed by the person who wrote it. Both are internal prototypes. One reached a working end-to-end deployment and the other stopped before its main comparison, and we'll be clear about which is which.

**The short version**

- Our catalog stores **pointers, not copies**. Each record says what a piece of knowledge is, who owns it, where it lives and who may see it. The knowledge itself stays in the system it came from.
- An item is served only if **every link in a chain of approvals** is in place. Anything missing means no.
- Turning existing knowledge into catalog records was easy: we generated about 180 from our first source, with no validation errors. **Getting owners to approve them was the hard part:** of roughly 210 records in the catalog, only a handful are approved.
- The shared memory runs end to end. One person records a fact from their AI assistant, and a colleague on another laptop gets it back with the first person's name on it.
- Our best bug was a security assumption that was true in the design and false in our cloud project. An automated review caught it before anyone relied on it.

## Two ways agents get knowledge wrong

![Two halves of one problem. On the left, the read path: an agent asks what the company knows, and a catalog of pointers answers with an owner, a status and a link to the source. On the right, the write path: a teammate records what the team learned, and a shared memory stores it with their verified name.](/assets/img/blog/knowledge-catalog/1-two-halves.svg)

*Figure 1. One problem, two halves. Reading what the company already knows, and writing down what a team just learned.*

Ask an AI agent a question about your company and two things can go wrong.

The first is the obvious one: it doesn't know. The knowledge exists, but it's in a document the agent can't find, a ticket it doesn't read, or someone's head.

The second is worse. The agent finds *something*: an old document, a draft that never got approved, a page from a team that changed its mind last quarter. And it answers with complete confidence. Nothing in the answer tells you the source is two years old, or that nobody owns it any more. Worse still, it may be quoting something you were never meant to see.

The usual fix for the first problem makes the second one worse. Copy everything into one place, embed it, search it, and the agent always finds something. But now you have a second copy of everything, with its own permissions that have to be kept in step with the originals, and nothing in a search result says whether that something is still true.

## What already exists

Most companies don't start from nothing, and neither did we. Before building, it's worth being precise about what the existing tools do.

**Enterprise search**, such as Glean, connects to your tools, copies content and its permissions into an index, and filters results to what each person may see. Some connectors also fetch live data at query time ([Glean docs](https://docs.glean.com/connectors/about)). It now exposes that search to agents over MCP ([Glean docs](https://docs.glean.com/administration/platform/mcp/about)). If you need "search across everything", this is the mature answer.

**Do-it-yourself retrieval**, embedding documents into a vector database, is quick to start. But permissions are yours to rebuild, and "nearest match" is not the same as "approved answer".

**Software catalogs**, such as Backstage, are the closest idea to ours. Each service has a small YAML file that says what it is and who owns it ([Backstage docs](https://backstage.io/docs/features/software-catalog/descriptor-format)). The file describes the thing. It doesn't contain it.

![A comparison of three approaches. Copy then search: content is copied from sources into one index, and permissions are copied alongside it. Point then fetch: a catalog holds small records that point at each source, and the source stays the only copy and the only place permissions live.](/assets/img/blog/knowledge-catalog/2-copy-vs-point.svg)

*Figure 2. The core choice. Copying makes search easy and permissions hard. Pointing keeps permissions where they already work.*

We wanted something like a software catalog, but for knowledge: one record per document, policy, decision or runbook, saying what it is, who owns it, whether it's current, and who may see it. A catalog like that is useful whichever search tool you use, because it holds the parts a search index can't decide for you: ownership, review status and approval.

For the format, we used the [Open Knowledge Format](https://github.com/GoogleCloudPlatform/knowledge-catalog) (OKF), an open specification from Google Cloud: Markdown files with YAML front matter, linked to each other. Any tool can read them, and a person can review them in an ordinary pull request.

## The read path: a catalog of pointers

![The anatomy of one catalog record. The front matter holds an ID that never changes, a title, the source system and the item's ID there, an owner, a review state, freshness dates, a sensitivity level and typed links to other records. The body is a short summary. The source document itself is not in the record.](/assets/img/blog/knowledge-catalog/3-record-anatomy.svg)

*Figure 3. One record. Everything an agent needs to judge an answer, and nothing it shouldn't carry.*

Every record has an ID that never changes, even if the title, file path or owner does. It also says which system holds the real item, who owns it, whether it has been reviewed, and how it relates to other records: this replaces that, this conflicts with that, this is governed by that policy. Records come in four kinds. Two of them, items and the concepts they're about, can be answers. The other two, source systems and governing policies, are rules. They're never shown to an agent; they decide what the agent is allowed to be shown.

All changes go through a pull request, reviewed by the catalog's owners. That's slow on purpose. The catalog's value is that what's in it has been looked at.

### Lint the knowledge before you serve it

Our first source was a body of operating knowledge for one team: definitions, policies and the levers people use to run their work, written as about 180 small, structured files. Before turning them into records, we ran a linter over them.

![Bar chart of problems found in about 180 knowledge files on the first run: every file had no owner, most referred to research documents that couldn't be found, and a few used a restricted source without declaring it.](/assets/img/blog/knowledge-catalog/4-first-lint.svg)

*Figure 4. The first lint run. Every single file was missing an owner.*

Every file was missing an owner. Nearly as many pointed to research that couldn't be found. None of this was anyone's fault: the knowledge had been written for people who already knew who to ask. But an agent can't ask around. If a record doesn't say who owns it, nobody does.

We didn't make the team fix hundreds of problems before they could use the linter. It records a baseline and fails only on new problems, so the count can go down without blocking anyone. The linter, the converter and the read server use only Python's standard library, so any repository's CI, and any agent, can run them without installing anything.

![The pipeline from knowledge files to an agent's answer. Knowledge files are linted, then converted into catalog records. Records go through pull-request review into the catalog. A small read server serves the catalog to an agent over MCP, and the agent writes its answer.](/assets/img/blog/knowledge-catalog/5-read-pipeline.svg)

*Figure 5. From knowledge files to an answer. Each step can be run and tested on its own, and one test runs them all together.*

That last point came from a mistake. The converter's tests passed and the read server's tests passed, and the catalog was still unsearchable, because the two disagreed about a detail neither test covered. Now one test runs the whole chain: whatever the converter writes, the server must be able to find.

### Default deny, as a chain

An agent sees an item only if every link in this chain is in place:

![A chain of five gates. The item is active and approved. An exact-item scope includes it. Its source system is approved. The policy that governs it is approved. The person asking can see the original. If any gate is missing or still a draft, the answer is no.](/assets/img/blog/knowledge-catalog/6-deny-chain.svg)

*Figure 6. Five gates, all of which must pass. A missing record counts as a closed gate, never an open one.*

Two choices here were deliberate. Approval is per item, never per folder: the format doesn't let you approve "everything in this drive". And having access to the catalog never gives you access to a source. The last gate is a fresh check against the original system, at the moment someone asks.

That last gate is designed but not built. The read server we built runs next to the agent on a person's own laptop, over a local connection. It shows governance warnings with every answer, but it doesn't yet check each requester's permissions against the source. We designed a shared, central version that would. It wasn't built before the project paused.

### Answers that carry their own warnings

![Three kinds of answer. A match: the record's facts, a link to the source, its owner, review state and age. A withheld item: its name and the fact that it exists and is restricted, with no body. No match: the single word UNGOVERNED, with no guess.](/assets/img/blog/knowledge-catalog/7-three-answers.svg)

*Figure 7. What an agent gets back. Every answer says how far to trust it.*

Every answer comes with its governance attached: owner, review state, how old it is, how sensitive. Two cases deserve a closer look.

**When nothing matches, we say so.** The search is plain keyword matching, with no vectors and no language model, and it never returns a "closest" result. A question about something the catalog doesn't cover gets `UNGOVERNED`, and the agent knows it's on its own.

**Withheld items are still named.** If an item has been restricted, we still tell the agent it exists, without its contents. That sounds risky, but silence is worse. If we said nothing, the agent would conclude the thing doesn't exist, and say so.

Serving a name without its contents is only safe if nothing else leaks with it. An earlier version had leaked a field into its output "because nothing decided it shouldn't", so the code that formats answers now prints a fixed list of fields and nothing else. A test plants a dummy field in a withheld record and fails if that field ever reaches the output.

### Discovery without auto-approval

Hand-writing records doesn't scale, so we designed a way to find new items automatically. A connector lists what's in an approved location. A second step compares that list with the last one and produces a plan: these are new, these changed, these are gone. Then a person reviews the plan.

![Discovery flow. A connector lists an approved location into an inventory kept outside the catalog. A reconciler compares two inventories and proposes additions, updates and missing items. A person reviews the plan before any record changes. An approved location gives permission to list, never to publish.](/assets/img/blog/knowledge-catalog/8-discovery.svg)

*Figure 8. Discovery proposes; people approve. Permission to look in a folder is never permission to publish what's in it.*

Nothing here approves anything by itself. Permission to list a folder isn't permission to expose everything in it. An item missing from a partial list is treated as "check this", not "deleted". A language model can suggest a summary, but it can't decide what an item is or who may see it.

And this is where the real bottleneck showed up:

![The review state of about 210 catalog records: most waiting for their owner, a few drafts or needing a warning, and 5 approved and served.](/assets/img/blog/knowledge-catalog/9-approval-funnel.svg)

*Figure 9. Generating records was quick. Approving them takes people.*

Writing records automatically was easy. We generated about 180 from that first body of knowledge, with no validation errors. Of the roughly 210 records in the catalog today, owners have approved 5. Most of the rest are waiting for someone to confirm they're right. That isn't a tooling problem. A catalog that promises "a person checked this" needs people to check, and that work has to be planned and staffed like any other.

## The write path: a shared project memory

The catalog covers what a company already knows. But a lot of what a team knows was never written down. It lives in people's heads, in a chat thread, or in a document nobody can find twice. When someone hands a project over, it gets lost.

We set ourselves a simple test. One person records a fact from their AI assistant. A colleague on a different laptop asks about it and gets it back, with the first person's name on it. Neither installs anything beyond the assistant they already use.

The hard part isn't storing the fact. It's knowing who wrote it, keeping entries from contradicting each other, and keeping the history.

![The write path. On a person's laptop, their AI assistant connects to a sign-in connector on the public internet. The person signs in once with their company account, and the connector issues its own tokens with read or write scopes. The connector replaces any claimed identity with the verified one and calls the memory service, which is private and accepts calls only from the connector. The memory service stores records in a private database. A trust boundary separates the public connector from the private service and database.](/assets/img/blog/knowledge-catalog/10-write-path.svg)

*Figure 10. Who said it is decided at the edge, by the connector, and checked again inside.*

**A connector that knows who's asking.** People sign in once with their company account, and the connector issues its own tokens, with separate read and write permissions. A tool the connector doesn't recognise counts as a write until someone says otherwise. Whatever identity a request *claims*, the connector removes it and attaches the verified one. A request that can't be tied to a signed-in person is refused, not quietly run as a service account. The connector's audit log records who called and which tool, never tokens or arguments.

**Entries are superseded, never overwritten.** Every record has a type (a decision, a policy, a reference, a log entry) and a place in a hierarchy: the whole company, a group, one project. A project sees its own records and its parents', never its siblings'.

**Contradictions are caught when you write, not later.** Before saving, the service looks for existing records of the same type in that project and the ones above it:

![A sequence. A person records that reviewers need two years of relevant experience. The service finds an existing record saying 24 months in a comparable role, and shows it. The person chooses whether to replace it or keep both. If the existing records changed in the meantime, the write is refused and the person sees the new picture.](/assets/img/blog/knowledge-catalog/11-overlap-check.svg)

*Figure 11. The overlap check. The person decides; the service makes sure they decided with the current facts in front of them.*

If anything overlaps, the write stops and shows it. The person chooses: replace the old record, or keep both. If someone else changed those records in the meantime, the write is refused, so nobody decides based on a stale view.

Retrieved records are labelled for the agent as evidence, not instructions. A note someone saved shouldn't be able to steer someone else's assistant.

We started with keyword matching for overlaps, on purpose, and wrote down where it fails. "24 months in a comparable role" and "two or more years of relevant experience" mean the same thing and share almost no words, so a paraphrase slips through unnoticed. Team jargon is invisible to it too. Smarter matching was next on the list. We'd still start the same way, because a check that's usually wrong teaches people to click straight through it.

## The bug we'd have shipped

The memory service was private. Our cloud's access rules let only the connector call it, so the service trusted the identity the connector passed along. That was the design.

It wasn't true in our cloud project. Other services had been allowed, at the project level, to call any service in it. Those permissions add up, and a rule on one service can't take away what the project already grants. So several unrelated service accounts could have called the memory service directly, named any user, and written records under their name.

![Before and after. Before: the memory service trusts the network rule that only the connector can call it, but project-wide permissions also let other service accounts through, and they can claim any name. After: the service checks a signed token on every request, confirms it came from the connector, and refuses everything else before reading any claimed name.](/assets/img/blog/knowledge-catalog/12-additive-permissions.svg)

*Figure 12. Access rules add up. A service can't rely on a rule that something else may already have widened.*

An automated security review on the infrastructure change caught it before anyone relied on the service. Earlier, we'd seen a warning about "no authentication in the application", and judged it an acceptable design choice. That judgement was only right if the cloud rule really admitted one caller, and we hadn't checked.

The fix moved the check into the application. On every request, the service verifies a signed token: that it's genuine, that it was issued for this service, and that it belongs to the connector. Only then does it read the claimed identity. A refused caller gets a bare "forbidden", with the reason kept in our logs. And the service won't start unless the check is configured, or a developer explicitly turns it off for a local run.

## Where it stands

| | Read path: the catalog | Write path: the shared memory |
|---|---|---|
| Built | Record format and validator, linter, converter, local read server, discovery design | Memory service, sign-in connector, private database, deployment pipeline |
| Proven | About 180 records generated with no validation errors; 5 of roughly 210 approved and served | Working end to end with internal testers: write, then read back by another person, signed |
| Not built | Central read service with per-requester checks, live connectors, the comparison with enterprise search | Per-project write permissions, smarter overlap matching, a pilot group |

Both are paused. We never ran the head-to-head comparison with enterprise search that the catalog was built for, and the shared memory never got a pilot group. So we can't tell you either one beats the alternatives. What we can tell you is what building them taught us.

## What we'd tell a team doing this next

1. **Decide what "I don't know" looks like first.** An honest `UNGOVERNED` is worth more than a confident wrong answer.
2. **Point, don't copy.** Permissions already work in the original system. Every copy is a second set of permissions to keep in step.
3. **Make every gate fail closed.** A missing approval should mean no, never "not configured yet, so yes".
4. **Budget for approval, not generation.** Machines can draft records quickly. Owners confirming them is the real work.
5. **Print a fixed list of fields.** If output is "whatever the record carries", something will eventually leak.
6. **Verify who's calling inside the service.** Network rules add up, and someone else may already have widened them.

## Further reading

- Google Cloud, [Open Knowledge Format](https://github.com/GoogleCloudPlatform/knowledge-catalog): the record format we used.
- Backstage, [Descriptor format of catalog entities](https://backstage.io/docs/features/software-catalog/descriptor-format): the software-catalog idea we borrowed.
- Glean, [About connectors](https://docs.glean.com/connectors/about): how mature enterprise search indexes content and permissions.
- Model Context Protocol, [Security best practices](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices): token handling, consent and the confused-deputy problem for MCP servers.
