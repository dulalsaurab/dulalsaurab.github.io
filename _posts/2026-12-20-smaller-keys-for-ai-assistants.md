---
layout: post
title: "We Turned On a Security Check That Blocked Nothing, On Purpose"
author: Saurab Dulal
date: 2026-12-20
description: "How to give every AI assistant a smaller key, and what a week of refusing no one taught us about rolling out least privilege."
tags: [AI, Security, OAuth, MCP, Engineering]
categories: blog
giscus_comments: true
related_posts: true
---

Over one week, a new security check looked at every request that AI assistants and automations sent to a set of products. It decided that about 96 out of every 100 should be refused.

Then it let all of them through.

That was the plan. We were shrinking what an AI assistant can reach once you connect it to a product suite, and we wanted to know exactly what would break before we let anything break. The same check is now switched on for real, and a key that doesn't fit is refused. This post covers how we designed the smaller keys, how we rehearsed the change on real traffic, what the rehearsal caught that our own planning had missed, and how we finally turned it on.

**The short version**

- One key used to open every product we'd connected to AI assistants. Now each product has its own key, and a key for one can't open another.
- We checked real traffic against the new rules before enforcing any of them. Nearly all the would-be refusals were expected. The last 1% was not, and chasing it changed how we read the rest.
- We handed out the new key before the old one stopped working, so existing connections carried over. One small group had to reconnect once, and we explain why below.

## An assistant with your key

If you've connected an AI assistant to a work tool, you know the screen. You click "Connect", sign in, and approve. From then on the assistant can look things up and take actions for you, and it never sees your password.

Two standards make that work. The [Model Context Protocol](https://modelcontextprotocol.io/specification/latest/basic/authorization) (MCP) is how assistants talk to tools. OAuth is how you let one app act for you in another. When you approve the connection, the assistant gets a *token*, which is the key in this story. Each token carries a list of *scopes*, the things that key is allowed to open.

The goal is *least privilege*: a key should open what its holder needs and nothing else. That matters because keys leak. When one does, the damage depends on how many doors it opens.

AI assistants raise the stakes. They plan, call several tools in a row, and run on servers you don't control. Figma's security team [makes the same point](https://www.figma.com/blog/how-we-secure-figmas-multiplayer-agent-platform/) about its own agents: they'll probe any credential they can reach, so least privilege stops being a nice-to-have.

## One key, every door

When we first opened our products to assistants, we used one scope for all of them. A connection made for one product also worked on a second product and on the interface our automations use. I'll call them Product A, Product B and the Automation API.

It was a sensible way to launch, and it got worse with every success. Each new product that accepted the shared key widened what every existing connection could reach, and nobody had to approve that. It just happened.

So we set a new rule: **each product gets its own scope, and accepts only that scope.**

![Before, one shared key opens Product A, Product B and the Automation API. After, each has its own key, and a Product B key is refused at Product A.](/assets/img/blog/scoped-keys/1-before-after.svg)

*Figure 1. The whole project in one picture. The rest of the post is about getting from left to right without breaking anyone's tools.*

## Put the check at the front door

The first design question was where to check the key. We could have asked each product to do it. But then every team has to build the same check, get it right, and remember it the next time they add a feature.

Instead we put it in one place. Every request already passes through a shared gateway that works out who is calling. That gateway now also asks which product the request is for, and whether this key opens it.

![An assistant connects through the sign-in server and receives a Product B key. Its requests pass a front-door check, which lets them through to Product B. A key that doesn't fit is refused, with a note saying which key is needed.](/assets/img/blog/scoped-keys/2-request-journey.svg)

*Figure 2. One request, start to finish. The sign-in server issues the key, and the front door checks it every time.*

Stripped down, the check is about ten lines:

```
rule = rules.find(request.destination) or DEFAULT_DENY

if rule.scope in token.scopes:
    count("allowed", rule)
    return ALLOW

if rule.mode == SHADOW:
    count("would_block", rule)
    return ALLOW            # rehearsal: record it, change nothing

count("blocked", rule)
return REFUSE(needs = rule.scope)
```

Two lines deserve a closer look.

**The default is no.** If a destination has no rule, no assistant's key opens it. A product launched next year is closed to assistants until someone decides otherwise. That reverses the old problem, where new products were open by accident.

**A refusal says what's missing.** For assistants, the answer isn't a blank "forbidden". It names the scope the request needed, which is what the [MCP specification](https://modelcontextprotocol.io/specification/latest/basic/authorization) recommends. A well-behaved assistant can then ask you for that access instead of failing with no explanation. For everything else, the gateway removes the caller's identity and passes the request on, so the product treats it like any signed-out visitor.

We also turned down some tempting shortcuts:

| The shortcut | Why it's tempting | Why we said no |
|---|---|---|
| Redefine the old key to mean less | One change and you're done | Every live connection shrinks at the same moment, with no rehearsal and no way to go one product at a time |
| Write the permissions into the key itself | Nothing to look up | Changing a permission would mean replacing every key. We keep the list on our side, so we can update connections already in use |
| Make everyone reconnect | A clean slate | Everyone pays for our cleanup, and learns that security work means broken tools |

## Add the new key before you retire the old one

Here is the trap in this kind of project. It's natural to give narrow keys to new connections and leave the old ones alone. That feels safe, and it is, right up to the day you enforce the rule. Then every old connection stops working at once, because none of them ever got a new key.

So the order matters more than anything else in the plan.

![Four stages: start with the old key and no check; rehearse, counting but refusing nothing; add the new key next to the old one; enforce, when only the new key opens the door. The user notices nothing at any stage.](/assets/img/blog/scoped-keys/3-add-before-remove.svg)

*Figure 3. For a while, each connection holds both keys. By the time the old one stops working, nobody depends on it.*

The third step does the work. We added the new scope to each connected app, then to the connections people already had, so they didn't need to sign in again. We went one app at a time, starting with a small one and leaving the one with the most users until last. Before each run we saved a copy of what every connection could do, so we could put it back. After each run we checked that the app's connections held exactly the scopes we'd approved, and nothing extra, before touching the next one.

If you've read Stripe's classic post on [online migrations](https://stripe.com/blog/online-migrations), you'll recognize the shape: run old and new side by side, compare them, switch over, and only then retire the old one.

We never deleted the old scope. Some apps still ask for it by name, and a sign-in server rejects a request for a scope it doesn't recognize. So the old key stays on the ring as a dud. It's no longer handed out by default, and it opens nothing.

**The exception.** One group did have to reconnect. A few administrators of Product B were using a connection that also served Product A. We could have given that connection both keys, but that would have rebuilt the master key we were trying to get rid of. Instead, we created a separate connection for Product B and asked them to switch. It was a small, known cost for a few people we could talk to directly.

## Rehearse on real traffic

*Shadow mode* means running the new check on real requests, writing down what it would have done, and doing nothing about it.

![Every request goes through the same check. If the key fits, it goes through. If not, shadow mode counts it and lets it through, while enforce mode refuses it and says which key it needs.](/assets/img/blog/scoped-keys/4-shadow-or-enforce.svg)

*Figure 4. Shadow and enforce share everything except the last step, so the rehearsal tests the code that will do the real job.*

The idea isn't ours. GitHub described it in 2016 with [Scientist](https://github.blog/developer-skills/application-development/scientist/), and their example was also a permissions check: run the old and new code together, record every mismatch, and always give the user the old answer. Browsers have a version too. A site can send its content security policy as [report-only](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy-Report-Only) and see what it would break before it breaks anything.

We made one choice we'd repeat: each rule has its own switch, set to off, shadow or enforce. Products can move at their own pace, and undoing a step is a configuration change rather than new code.

## The smallest bar was the most useful

Which brings us back to that week, and the 96 out of 100.

A number like that looks alarming until you ask who is behind it. We traced every would-be refusal to its source.

![Would-be refusals by source: Product A assistants still holding only the old key 82%, an automation integration still holding only the old key 14%, people using Product B through a shared connection 3%, and a door missing from our map 1%.](/assets/img/blog/scoped-keys/5-who-would-be-blocked.svg)

*Figure 5. Share of would-be refusals by source, over one week of real traffic. Nothing was actually refused.*

**The top two bars were expected.** Those connections hadn't been given their new keys yet. The rehearsal confirmed the order in Figure 3: enforcing early would have cut off nearly everyone.

**The third bar fixed itself while we watched.** These were the administrators who had to reconnect. As they moved to their new connection, would-be refusals on Product B went from all of the traffic to none of it.

![Share of Product B requests that would have been refused, by day: 100%, 100%, 83%, then 0% for four days.](/assets/img/blog/scoped-keys/6-b-falls-to-zero.svg)

*Figure 6. Share of Product B's assistant requests that would have been refused, day by day. This is the line you want to see before you enforce.*

**The last bar was the surprise.** It was about 1% of the total, a handful of requests on most days, aimed at a part of our system that no rule covered. Nobody had planned for it.

The daily counts pointed to an answer. Our automation integration regularly asks the sign-in server a simple question: is my key still good? That question arrives carrying the key, so it goes through the front-door check like everything else. We had listed every product an assistant might visit, and we'd forgotten the sign-in server itself.

Our first conclusion was that enforcing would break the integration, and we wrote it down as a blocker. Then we read the code path to the end. A refusal there only removes the caller's identity, and the sign-in server never looks at that identity. It checks the credentials inside the request for itself. The question would still get its answer.

So the 1% was harmless, and we could only say that because we'd chased it. Aimed at a different part of the system, the same small number could have been an outage. We took two things from it:

- **"Would refuse" is not the same as "would break".** The count tells you where to look. You still have to find out what happens next.
- **Every source needs a name, an owner and a decision** before a product moves to enforce. Either we fix it, we allow it, or we accept the break and tell the owner first. "It's only 1%" isn't one of the options.

## What a rehearsal can't show you

Shadow mode has a blind spot, and it's easy to miss. It counts keys that are too *small*. If we gave an app too *much* access by mistake, every request would succeed, the count would sit at zero, and the chart would look perfect.

So we looked for keys that were too big in other ways, and still do:

- **A second person checks every grant.** Someone from security compares each app's new scopes with our inventory before they're saved. As a rule, an app gets one product scope. A second one needs a written reason.
- **An alert watches for extras.** Each app has an approved list. If a live connection turns up holding anything that isn't on it, we hear about it.
- **We try every key in every door.** Before each change, a test on a staging environment sends a real request for each pairing and compares the result with what the rules say.

![A grid of keys against doors. Each product key opens only its own door. The old shared key, and an old key with a faked label, are refused everywhere.](/assets/img/blog/scoped-keys/7-contract-matrix.svg)

*Figure 7. The grid with every rule enforced. The last row is an old key that claims to be something better. If it ever opens a door, we stop.*

The grid also kept us humble. When one cell came back wrong, the fault was in our test, which wasn't making the call the way the real integration does. A test like this is only as good as its imitation of real callers.

## The shortcut we took back out

A smaller key answers "which product?" Some features also need to know "who are you, right now?"

Product B's admin connection, for example, only works for people who administer their organization's account. Our first version copied the person's role when they signed in, and attached that copy to every request. It was quick, and it was already in production, though not yet switched on, when a reviewer asked a simple question: what happens when the role changes after the copy is made?

The copy would be wrong, and nothing would notice. Worse, other services might start trusting it too.

![First version: the role is copied at sign-in and Product B trusts the copy, which can go stale. Now: Product B asks the account records on every request.](/assets/img/blog/scoped-keys/8-ask-dont-copy.svg)

*Figure 8. Asking costs one extra call per request. In exchange, a role change counts straight away.*

We took it out. Product B now asks our account records on every request, and if it can't get an answer, the answer is no.

We closed two similar gaps around access that should have ended:

- **You disconnect an assistant.** Its live session now ends right away, instead of running until it expires.
- **An administrator's role changes, or their account is closed.** Their connection is cut off soon after, without anyone having to remember to do it. This applies to promotions too. Reconnecting once is simpler, and safer, than working out which changes matter.

## Turning it on

After all that, the switch itself is one word in a configuration file: `shadow` becomes `enforce`. We wanted that moment to be dull, so we agreed in advance on what "ready" meant, and held every rule to it.

![Four checks must all pass: would-be refusals at zero, the key grid passes in staging, the product's team signs off, and users are told days ahead. Then one rule is switched to enforce and watched for a day before the next one. If anything looks wrong, it goes back to shadow in minutes.](/assets/img/blog/scoped-keys/9-turning-it-on.svg)

*Figure 9. The same four checks for every rule. Going back is as easy as going forward.*

**Zero, and for long enough.** For most rules, that meant a full week with no would-be refusals, or a decision on record for each one left. Automations got two weeks, because some of them run only once a month. Even two weeks can miss a monthly job. So we also looked at the keys themselves, and confirmed that every live automation connection held its new one, whether or not it had made a request.

**One rule at a time.** Each switch went to staging first, then to production, and we watched it for a day before moving on. The product rules came first. The catch-all rules, the ones that make the default no, came last, because they cover everything we might have forgotten.

**A way back.** Undoing a switch meant changing that one word back, which takes minutes. No connection had to be reissued, because every connection still held both keys.

**The case we couldn't migrate.** People reconnect things. Someone who reconnected a workflow through an old version of our automation app would get only the old key, long after we'd updated everyone else. No amount of work on existing connections fixes that. So a new version of the app that asks for the right key had to be out first, and anyone still turning up with only an old key heard from us directly.

By the time a rule was enforced, the check was refusing nobody who was supposed to get in. All the difference is in what happens when something goes wrong:

| What happens | Before | Now |
|---|---|---|
| An assistant's key leaks | It opened every connected product | It opens one |
| We launch a new product | Existing connections could reach it as soon as it accepted the shared key | It's closed to assistants until it has its own scope and rule |
| You disconnect an assistant | Its session ran on until it expired | Its session ends right away |

## What we'd tell a team doing this next

1. **Read the smallest number first.** The big numbers in a rehearsal mostly confirm what you know. The small ones are where the surprises are.
2. **Add before you remove.** "We won't touch existing connections" sounds safe, but it only postpones the break to the day you enforce.
3. **Make the default no, then find out who you'd be saying no to.** Either one alone is risky. Together, they show you the door you forgot.
4. **Look for keys that are too big, too.** A clean rehearsal proves nobody is short of access. It says nothing about who has too much.
5. **Ask, don't copy.** If a permission can change, check it where it lives, when you need it.
6. **Agree on "ready" before you start.** It's much easier to hold a line you drew a month ago than one you're drawing on the day.

And if you're about to connect your first product to AI assistants: give it its own scope on day one. It costs almost nothing then. It cost us a project later.

## Further reading

- Figma, [How we secure Figma's multiplayer agent platform](https://www.figma.com/blog/how-we-secure-figmas-multiplayer-agent-platform/): scoped agent credentials, also tried in shadow mode first.
- GitHub, [Scientist](https://github.blog/developer-skills/application-development/scientist/): the classic on testing new code against old in production.
- GitHub, [Introducing fine-grained personal access tokens](https://github.blog/security/application-security/introducing-fine-grained-personal-access-tokens-for-github/): narrower keys, with the old ones still supported.
- Stripe, [Online migrations at scale](https://stripe.com/blog/online-migrations): the four-step pattern behind many safe rollouts.
- Model Context Protocol, [Security best practices](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices): why one scope for everything is a mistake, from the people who write the spec.
