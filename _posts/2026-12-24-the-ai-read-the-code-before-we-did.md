---
layout: post
title: "The AI Read the Code Before We Did"
author: Saurab Dulal
date: 2026-12-24
description: "How we turned recurring production errors into tickets that come with an investigation, and why we stopped one step short of letting the AI fix them."
tags: [AI, Agents, Engineering, Reliability]
categories: blog
giscus_comments: true
related_posts: true
---

In a pilot, three errors from one internal service were fixed by the engineer who owns it. Before they started, an AI agent had already read the code for each one and written up what it found.

For the first error, the agent's proposed fix matched the one they shipped almost line for line, in the same two files. For the second, it named the right cause, though they fixed it a different way. For the third, it found the cause but ranked it second and called the error harmless. Its best finding wasn't about any of the three errors. Next to one of them, it spotted a one-word bug that had been quietly dropping work and had never thrown an error at all. The owner confirmed it and had a fix up the same day.

This post is about the small system around that agent. It reads an error, checks whether someone already has a ticket for it, sends the agent to read the code, and files a ticket with the agent's investigation attached. We'll cover how it compares with the AI features error trackers now ship, why it stops at a ticket instead of a pull request, and what a pilot of a few weeks taught us. The surprise was that the hardest part wasn't the AI.

**The short version**

- A recurring error now arrives as a ticket that already says what's happening, the likely cause, a suggested fix and how sure the agent is. The full investigation is the ticket's first comment.
- The agent only reads. It gets a copy of the code at a fixed commit and a cleaned-up summary of the error, never the raw error data. It can't change code, open pull requests or browse the web.
- An investigation took one to four minutes and cost between 11 and 43 cents.
- Most of our bugs weren't in the AI. They were in the plain code around it, wherever a step talks to another system and might not hear back.

## A queue of errors nobody owns

If you run software in production, you probably have an error tracker, and it's probably full. Most teams have a long tail of errors that fire every day, for months, and nobody looks at them. Not because nobody cares. Because looking costs something.

To triage one error you have to open it, read the stack trace, find the code, work out whether it matters, and then either fix it, file a ticket, or decide it's noise. That's 20 minutes to an hour for someone who knows the code, and most errors in the long tail belong to code nobody has touched in a while. So they sit.

One of the errors in our pilot had fired hundreds of times over more than a year. Each run of a scheduled job built a file that a database then rejected. And because the job deleted its target table before loading the new one, every failure left that table missing. Nobody had picked it up, because the error looked like every other line in the queue.

Our bet was simple: the expensive part of triage is reading code, and reading code is something AI agents have become good at. If an agent does the first read, a person starts from a written-up hypothesis instead of a stack trace.

## What already exists

We weren't the first to have this idea, and you might not need to build anything. Before you do, look at what your tools already offer.

**Sentry's Seer** runs a root cause analysis on an issue, using Sentry's own data: stack traces, event history, logs, traces and replays. With your repositories connected, it grounds the analysis in your code, and it can go on to write a fix and open a pull request. It can start by itself on issues Sentry rates as likely to be fixable ([Sentry docs](https://docs.sentry.io/product/ai-in-sentry/seer/root-cause-analysis/)). It can also hand the fix to GitHub's Copilot coding agent ([Sentry changelog](https://sentry.io/changelog/gh-copilot-agent-GA/)).

**Datadog's Bits AI** can investigate an Error Tracking issue from the issue page. It reads the stack trace and related telemetry, plus your source code if you've connected it, and says plainly when the evidence isn't enough ([Datadog docs](https://docs.datadoghq.com/error_tracking/bits_investigation/)).

**Coding agents** such as Copilot's coding agent start further along. You assign them an issue and they come back with a pull request ([GitHub docs](https://docs.github.com/en/copilot/using-github-copilot/coding-agent/using-copilot-to-work-on-an-issue)).

**Other trackers** take a different route. Rather than an investigator of their own, some offer an action that hands an error to your AI assistant through an MCP integration.

If your errors live in Sentry or Datadog, try their investigators before you build anything. They see more than we do. Our case was different in three ways:

| | Investigator built into the tracker | Coding agent from an issue | What we built |
|---|---|---|---|
| Where it starts | Inside the tracker | A ticket someone already wrote | An error group, with a check for an existing ticket first |
| What it reads | The tracker's full data, plus code if connected | The issue and the code | A cleaned-up summary of the error, plus the code at one commit |
| What it produces | An analysis in the tracker, optionally a pull request | A pull request | A ticket where the team plans its work, with the investigation as a comment |
| Who decides what happens next | Whoever opens the tracker | Whoever reviews the pull request | Whoever picks up the ticket |

![Each approach as a bar across five stages, from the error firing to a merged fix. A tracker's investigator covers the error and the investigation, with an optional pull request. A coding agent goes from a ticket to a pull request. A hand-off to your assistant covers the error and investigation, driven by you. What we built goes from the error to a ticket where work is planned, and stops there.](/assets/img/blog/error-triage/1-where-each-stops.svg)

*Figure 1. Where each approach starts and stops. Ours covers the stretch from the error to the ticket, and leaves the fix to a person.*

Our error tracker didn't have an investigator. Our team plans its work in our issue tracker, not in the error tracker, so findings that stay inside the error tracker go unread. And we wanted to choose, deliberately, what the agent could and couldn't see. That last reason turned out to matter most.

## One error, start to finish

![An error goes through four steps: read the error and check for an existing ticket; the agent reads the code at a fixed commit; a ticket is created with the summary; the full investigation is posted as the first comment.](/assets/img/blog/error-triage/2-the-loop.svg)

*Figure 2. One pass for one error. Each step is written down before it happens, so a rerun picks up where the last one stopped.*

![On the operator's laptop, the run skill in a coding assistant makes every outside call: to the error tracker, the issue tracker, the code host and the agent platform. Before and after each call it asks the state commands, which keep cases, claims and runs in a local database and read the settings. The agent platform starts the read-only investigator, which reads the code from the code host.](/assets/img/blog/error-triage/3-architecture.svg)

*Figure 3. What runs where. One part talks to the outside world; a separate part decides and remembers, and never calls out.*

**Read the error.** We read the error group, not individual events: its message, where it happened, how often it fires, whether the app caught it, and when it was first and last seen. Before storing anything, we strip out email addresses, IP addresses, IDs, phone numbers and anything that looks like a credential. Only that cleaned-up summary goes any further.

**Check for an existing ticket.** If someone already filed a ticket for this error, by hand or in an earlier run, we use it. The investigation goes on that ticket instead of a new one.

**Investigate.** The agent gets the summary and a read-only copy of the repository, pinned to one commit, so the line numbers it cites still mean something next week. It can search and read code and run read-only commands such as `git log` and `git blame`. It can't edit files, reach the web or touch the issue tracker. Each session has a spending cap.

![What goes into the investigator: a cleaned error summary, the code at one commit, read and search tools, and a spending cap. What stays out: raw events and stack variables, write and edit tools, the web, and the issue tracker. Its reply is text only and is checked before posting.](/assets/img/blog/error-triage/4-what-the-agent-sees.svg)

*Figure 4. The agent's world is deliberately small. What it never receives, it can't leak.*

**File the ticket.** The ticket's title is a one-line description of the symptom, written by the agent ("Nightly import fails on column count", not the raw error message). The body is short: what's happening, the likely cause, a suggested fix, and how confident the agent is. The full write-up is the first comment.

![A sample ticket. Title: Nightly import fails on column count. Sections: what's happening, likely cause, suggested fix, verdict, related issues. Then a facts line with counts, dates and links, and the full investigation as the first comment.](/assets/img/blog/error-triage/5-ticket-anatomy.svg)

*Figure 5. Anatomy of a ticket. Short enough to triage at a glance; the evidence is one click away.*

That write-up has a fixed shape: summary, facts, evidence, ranked hypotheses with what supports and contradicts each one, a proposed fix, proposed tests, unknowns, and what the agent couldn't check. We were strict about one thing in particular: every claim has to point to a file and line at the pinned commit. A finding that can't be checked against the code is just a confident paragraph.

## Why we stopped at a ticket

The most common question we got was "why doesn't it just open the pull request?"

Because finding the cause and choosing the fix are different decisions. In our pilot, the agent's root cause was right in all three cases once we'd adjusted its instructions. But in one of them, the owner chose a different fix: instead of the code change the agent proposed, they built a small admin tool so the bad configuration could be cleaned up. Both would have worked. Only one fitted how the team runs the service. A pull request would have presented the agent's choice as the default, and someone would have had to argue against it.

A ticket keeps the decision with the person who owns the code, and gives them a head start. And because the agent never writes, it's much easier to reason about what it can do wrong.

## "Nobody fixes handled errors"

The first feedback from the service's owner wasn't about the investigations. It was about the queue. Many of the errors weren't bugs. They were cases the code already handled, such as a guest account that can't be invited, reported anyway. A ticket for each of those is noise, and noise trains people to ignore tickets.

So we asked the agent to classify each error as **actionable**, **noise** or a **known edge case**, and to recommend what to do with the report itself: keep it, downgrade it to a warning, or just log it.

Then we didn't use the classification for anything. It's shown on every ticket and filters nothing. We wanted to see how often it was right before letting it hide work, the same way you'd run a new security check in report-only mode before letting it block requests.

That was the right call. Against the fixes that actually shipped:

- In the first version, the agent called one error a known edge case because the code handled it. The code did handle it, but it handled it by abandoning a whole batch of invites when one guest was in the list. We changed the rule: **classify by impact**. If a plausible cause means someone silently loses something, such as a message, an invite or data, the error is actionable, however tidily the code catches it. The rerun got it right.
- Then the opposite problem showed up. For an error the owner treated as noise, the agent found a real bug in nearby code and labelled the error actionable because of it. The bug was real. The label was wrong. We added a separate section for **related issues**, bugs found nearby that don't cause this error, and told the agent to classify only the error's own impact.

That related-issues section is where the one-word bug from the introduction lives. A loop used `return` where it meant `continue`, so one stuck item stopped the processing of every item after it. Nothing threw, so no error tracker could ever have reported it. The agent found it because it was reading the code around the error, not just the error.

![A grid of three errors against three questions: root cause, classification and fix compared with what shipped. Bad CSV import: correct, actionable, matched almost line for line. Stale group reference: correct, actionable, owner chose a different fix. Batch invite, first version: ranked second, known edge case, matched the impact. Batch invite after the classify-by-impact rule: correct, actionable, matched.](/assets/img/blog/error-triage/6-scorecard.svg)

*Figure 6. Scored against the fixes the service owner shipped. One rule change turned the only miss into a hit.*

Classification is still report-only, and we think it should stay that way until it has many more cases behind it.

## The hard part wasn't the AI

The agent was the easy part to get working. The harder part was the plain code around it.

Every pass talks to four outside systems: the error tracker, the issue tracker, the agent platform and the code host. Any of those calls can fail, time out, or succeed without telling you. The obvious way to write it ("create the ticket, then save that we did") has a gap. If the process dies between those two steps, the next run doesn't know the ticket exists and makes another. Do that with comments or agent sessions and you get duplicate comments, or two agents billing for the same investigation.

![Two timelines. Act then record: the ticket is created, the process crashes before saving, and the rerun creates a duplicate. Claim then act: the claim is saved first, the process crashes, and the rerun finds the claim and asks a person instead of acting again.](/assets/img/blog/error-triage/7-claim-then-act.svg)

*Figure 7. Write down what you're about to do before you do it. An outcome you can't confirm goes to a person, never to an automatic retry.*

So every outside action follows one rule: **claim, then act, then record**. Before calling another system, we save a claim in our local database, inside a transaction, so that two runs can't both claim the same step. If the call succeeds, we record the result. If it fails, or we can't tell whether it worked, we mark it as needing a person and stop. We never retry automatically, because the duplicate is worse than the delay.

We didn't get this right first time. Independent reviews of the code kept finding the same kind of gap: a step that could run twice if two runs overlapped, a result that could be lost if the process crashed at the wrong moment, a record that went stale when something changed in another system. What finally helped was a checklist for every outside call, with four questions:

1. What happens if we crash just before the call?
2. What happens if the call succeeds but we never hear back?
3. What happens if two runs reach this point at the same time?
4. What happens if someone changes the thing in the other system while we're not looking?

If you build anything like this, that checklist will save you more than any prompt.

## What it cost

Each investigation runs with a hard cap of $3. In practice, the investigations in our pilot cost between 11 and 43 cents and took between one and four minutes. Costs went up a little with each version of the instructions, because we kept asking the agent to check more: fallback paths, nearby code, whether a "handled" error really loses nothing. We think that's the right trade.

![Bar chart of 14 investigations, costing between 11 and 43 cents each, far below a dashed line marking the $3 cap per investigation.](/assets/img/blog/error-triage/8-cost.svg)

*Figure 8. Every investigation in the pilot, against the per-session cap.*

Two caveats. These are only the agent's sessions; the orchestration around them isn't included. And a cap per session isn't a budget. Before running this unattended, we're adding a monthly limit, so a burst of new errors can't turn into a surprise bill.

## What it can't do yet

- **It runs when someone runs it.** The pilot is started by hand, with the operator's own access. There's no schedule and no service identity yet.
- **It only reads errors we list.** New errors aren't discovered automatically.
- **It doesn't see event data.** Keeping personal data away from the agent means it never sees stack-trace variables or request details. All three of our older test errors, which had no stack traces left to read, came back as partial findings, and the agent said so rather than guessing. That's the price of the privacy line, and we'd pay it again.
- **The personal-data check on its output is a pattern match.** If a finding looks like it contains an email address, a phone number or a credential, it's held for a person and never posted. That catches the obvious cases, not all of them. The real protection is that the agent never receives that data in the first place.

## What we'd tell a team doing this next

1. **Check what your error tracker already does.** If it has an investigator, start there. Build only for a gap you can name.
2. **Send findings to where work is planned.** An analysis nobody opens doesn't help anyone.
3. **Pin the code and ask for line numbers.** A claim that points to a line can be checked. A claim that doesn't is a guess.
4. **Run classification in report-only mode first.** Let it be wrong where it can't hide anything, then tighten the rules against real fixes.
5. **Read the related issues.** The most valuable finding in our pilot was a bug no error tracker could have seen.
6. **Claim before you act.** The model was the easy part. Duplicate tickets and lost results come from the plain code around it.

## Further reading

- Sentry, [Root cause analysis with Seer](https://docs.sentry.io/product/ai-in-sentry/seer/root-cause-analysis/): an investigator built into the error tracker, with the option to open a pull request.
- Datadog, [Investigate errors with Bits AI](https://docs.datadoghq.com/error_tracking/bits_investigation/): the same idea in another tracker, including how it reports evidence that isn't enough.
- GitHub, [Using Copilot to work on an issue](https://docs.github.com/en/copilot/using-github-copilot/coding-agent/using-copilot-to-work-on-an-issue): the "issue to pull request" approach.
- GitHub, [Scientist](https://github.blog/developer-skills/application-development/scientist/): the classic case for running something new alongside the old before trusting it.
