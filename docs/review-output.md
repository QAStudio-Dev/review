---
title: What a review looks like
description: Progress comments, advisory review summaries, coverage, and risk labels from QA Studio Review.
---

# What a review looks like

While analyze runs, a sticky progress comment updates (wave-bars GIF + phase text). It is deleted when the advisory review posts. Progress never includes model output or the provider key.

The published review is skim-friendly: **Verdict**, **What changed**, **Coverage**, **How to read this** (risk `low` / `medium` / `high`). Medium and high findings are labeled resolve-before-merge in inline comments. The action never posts GitHub approve or request-changes — confidence is guidance only. Leave the check optional in branch protection.

Inline comments carry **trigger**, **impact**, and a **suggested fix**.

A timeout, invalid reply, missing key, or GitHub error fails the job instead of a clean review.
