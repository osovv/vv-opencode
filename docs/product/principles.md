# Product principles

These are the principles I use to decide [what belongs in VVOC](positioning.md).

## Build for daily use

Start with a problem that keeps getting in the way of real work. What would
the developer or agent no longer have to do if we solved it?

## Keep the workflow portable

Changing models, providers or machines shouldn't mean starting over.
Use [roles](../model-roles.md) to describe the jobs models do. Keep the
choice of model for each job separate from the workflow.

## Own the agent experience

Be deliberate about what reaches the model. Give it tools it knows how to
use and brief guidance where it makes a decision. A smaller model may need
an example where another needs only a hint.

Keep design decisions in the main conversation so the developer can challenge
them. Let the agent choose how to carry out the agreed work.

## Build on OpenCode

Leave the agent loop, provider connections and session storage to OpenCode.
If the host already records the data, a useful report may be all that's missing.

Keep durable project knowledge with the code. Use [session notes](../plugins.md#context-management)
to resume the task, not to recreate the project from private history.

## Ship opinionated defaults

Make the setup useful from day one. Let people change or disable features,
explain background costs and preserve explicit choices on upgrade.

## Maintain a coherent environment

Test features together. If two plugins compete to manage the same part of
the agent's context, decide which one should own it. Be willing to retire
the other.

## Experiment and measure

Try ideas on real tasks and be willing to drop them. A shorter prompt
can cost more if the agent has to recover missing information. Compare
the quality of the finished work, time, rework and resource use before
[claiming an improvement](../workflow-evidence.md).
