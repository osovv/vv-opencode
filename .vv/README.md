# Shared work in VVOC

Use `.vv/` for repository-local VV work, not runtime configuration. When a task uses a VV workflow, follow that workflow's layout for its Markdown artifacts. The package and its installer do not depend on these files or on installed skills. Keep scratch runs, local session data and credentials out of Git.

Start with [the task guide](../CONTRIBUTING.md#start-here). Put durable decisions in [docs/decisions](../docs/decisions), review risks in [REVIEW.md](../REVIEW.md) and verification steps in [Checks by change](../CONTRIBUTING.md#checks-by-change). Do not copy those rules into individual plans.

Keep reproducible investigations in [lessons](lessons/) and operational procedures in [runbooks](runbooks/). Leave interim reports out of Git.
