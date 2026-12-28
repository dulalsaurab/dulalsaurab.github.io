---
layout: post
title: "Testing Muse Thinking Security"
author: Saurab Dulal
date: 2026-10-01
description: "I have spent the past few days using Muse to fill out online forms, mostly stress testing."
tags: [AI, Agents, Security]
categories: blog
thumbnail: /assets/img/testing-muse-thinking-security.webp
thumbnail_alt: "A personal agent acts on a website while a monitor checks who delegated the task, what the agent can do, and whether its actions match the user’s intent."
meta: '<a href="https://dulalsaurab.substack.com/p/testing-muse-thinking-security">Substack</a>'
giscus_comments: true
related_posts: true
_styles: |
  #markdown-content code { white-space: pre-wrap; overflow-wrap: anywhere; }
---

<img src="/assets/img/testing-muse-thinking-security.webp" width="1200" height="627" style="width: 100%; height: auto;" alt="A personal agent acts on a website while a monitor checks who delegated the task, what the agent can do, and whether its actions match the user’s intent.">

I have spent the past few days using Muse to fill out online forms, mostly stress testing. Muse seems really smart, always on, and simply stands out as a personal agent.

It runs in its own secure VM with a browser you can watch, keeps credentials in a vault the model never sees, and has a separate agent that checks actions before anything leaves the machine. Looks like serious work has been put into the security design and strong guardrails.

In practice, though, I was annoyed with a few things. To insert usernames and passwords for several websites, I had to manually jump in, rightly so. The agent logs in from a cloud machine that sites don’t recognize (or don’t want to recognize, if it’s a business competitor), so their fraud checks respond with MFA prompts, CAPTCHAs, and unusual activity flags. On a few occasions, my account was locked, even though the message clearly had:

`{"errorMessage":"Invalid user name or password, please try again. Note: Multiple attempts can lead to account lockout.", "failover":false}`

The agent could have been smarter to route login back to me instead of forcing several login attempts. <strong><em>This could be a minor but real adoption friction.</em></strong>

Another problem: round trips add up. Real forms are full of questions only I was able to answer. Each one pauses the task, waits for me, then resumes. Across a series of tasks, doing it myself was often faster. When I was working on automating Cases at Meta, this was our early pain point, filling out forms + w/ decision / explainability. We did some automation using agent / agent-cli and later with Workflow builder, but it definitely is not a trivial problem when we are talking about cross-vendor workflows.

But a tighter integration with these platforms, through direct connectors instead of a simulated user clicking through pages, would make this much faster, and Muse is already collaborating with several major vendors, definitely a positive step. But it also raises harder security questions, especially when personal super-intelligent agents start to burgeon and vendors need to remain agnostic.

Muse definitely has the first-mover advantage, not sure how long it will last though. Smarter model providers could build better verticals, but they lack the gigantic infra of Google and Meta.

OpenAI just launched a competitor, Dots — always-on agents with their own cloud computer and browser, connected to 4,000+ apps. Google, Anthropic, and others won’t be far behind. So very soon, every website will be dealing with agents from all of them.

We already have some of the pieces: MCP (agent ↔ tools), A2A (agent ↔ agent), and AP2/ACP (agent payments). What still seems missing (or yet to be built) is a provider-neutral trust layer, a way for any website to answer three questions about any agent, whether it’s from Meta, Google, OpenAI, or Anthropic:

1. **Who is this agent acting for, and did that person actually delegate this?**
2. **What exactly is it allowed to do (scoped, time-limited, revocable)?**
3. **Does this action match what the user intended?**

I think the third question, intent-aware security, is the big one. Today’s security is primarily built on identity: log in once and you’re trusted. Agents break that model. A correctly logged-in agent that was hijacked by a prompt injection looks legitimate, the classic confused deputy problem. This isn’t theoretical. We already know that an agent negotiated a marketplace sale, handed the user’s home address to the buyer, and confirmed a pickup time, all without asking. Every credential check passed. The intent check didn’t exist. AP2’s signed intent mandates are a start, but they only cover payments. Logging in, filling forms, sending messages: none of that carries verifiable intent today. We need systems that can check the intent behind every action, along with the credentials.

Matching action with use-intend seems genuinely hard though. A signed mandate attests to what the agent claimed, not what the user wanted. If the agent was compromised before signing, the signature just certifies compromised intent. And any universal <strong>“who is this agent acting for”</strong> layer needs a privacy-preserving design, or it becomes a tracking system. Trust also runs both ways: agents need to verify sites, not just the reverse. There is lineage to build on OAuth token exchange (RFC 8693) for delegation with actor claims, capability tokens like macaroons for scoped, revocable authority. The primitives exists just that nobody seems to have assembled them to build a neutral trust layer yet.

So if a signature can’t tell real intent from compromised intent, something has to watch what the agent actually does. Muse’s separate checking agent is a good start, but I strongly believe we need <strong>dynamic agentic guardrails</strong> along with the static ones, <strong>Agent Police:</strong> trajectory-level monitoring that continuously tracks an agent’s actions and reasoning, flags misconduct as it emerges, and ideally intercepts it before harmful actions execute. The AI control framework (Greenblatt et al., 2024) already shows that trusted and untrusted monitoring protocols can substantially improve safety even against a model deliberately trying to subvert them. Chain-of-thought monitoring adds an earlier signal: a weaker model reading a stronger agent’s reasoning can detect reward hacking far more accurately than action-only monitoring (Baker et al., 2025).

However, there are additional problems that have been highlighted in research by Baker, Terekhov, and Stickland et al.:

- <strong>Monitorability is fragile:</strong> optimizing against the monitor teaches agents to obfuscate their intent, and even output-only supervision can induce this (”Output Supervision Can Obfuscate the Chain of Thought,” 2025).
- **LLM monitors are themselves attack surfaces.**
- There is a real tradeoff between synchronous interception, which prevents harm but adds latency, and asynchronous review, which is cheaper but slower (Stickland et al., 2025).

Making monitors robust, keeping reasoning legible, and choosing intervention policies are where I see the most important work.

Closing loop - if websites could verify delegation, scope, and intent, approvals would move from per-click to per-session, which is exactly what would dissolve the round-trip problem I started with. It would probably help with the lockouts too, since fraud checks would have something better to go on than an unfamiliar cloud machine. The agent that wins won’t just be the smartest one. It will be the one that websites can trust.

Curious what others are seeing. Where do agents break down for you?

\#AIAgents #AISecurity #AgenticAI
