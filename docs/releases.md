---
title: Pin and releases
description: Pin the reusable workflow at @v0, or use a full commit SHA from GitHub Releases.
---

# Pin and releases

Prefer the floating major tag so callers track the latest compatible release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

Do not pin `@main`. Each pin refresh cuts a [GitHub Release](https://github.com/QAStudio-Dev/review/releases) and moves `v0`. For a fixed SHA (audits / Dependabot), copy it from the release notes or [CHANGELOG.md](https://github.com/QAStudio-Dev/review/blob/main/CHANGELOG.md). Watch → Custom → Releases to hear about bumps.

Other publish locations, including npm and Marketplace status, are in the maintainer [release checklist](https://github.com/QAStudio-Dev/review/blob/main/docs/release.md).

Caller workflows that already use `@v0` need no SHA rewrite when a release moves the floating tag.
