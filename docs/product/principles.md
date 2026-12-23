# Product principles

## Build for daily use

I build VVOC for myself. My own experience using coding agents every day is the primary source of ideas and the strongest influence on what I choose to build.

## Keep the workflow portable

The time I invest in improving my workflow should pay off regardless of which model, provider or machine I use next.

## Control what the model sees

I want to understand and control what goes into the model's context and how the model interacts with its environment. These choices directly influence the quality of its work.

## Never break the prompt prefix

Cache hit rate is my most important measure of efficiency. When the model can reuse a prompt prefix, I treat that prefix as immutable. New information belongs at the end, even when editing an earlier message would be easier.

## Intervene as little as possible

Before I change how the agent works, I ask whether better guidance or tools would be enough. I want the model to understand what the user needs and find its own way to get there. Anything that rewrites what the model sees or dictates its next move needs a compelling reason.

## Protect the floor. Keep the ceiling open.

I want the strongest models I use to surprise me with solutions I wouldn't have thought of. I also want to trust every model I support with the fundamentals of professional engineering.

I define what good work must accomplish and what the agent must never compromise. I leave room for a better way to get there.

When a model needs more guidance, I check what that guidance costs a model that already succeeds.

## Respect my time

I delegate work so I can spend my attention elsewhere. I care how long I wait for the result, how often I have to step in and what I'll have to do afterwards. I want the agent to notice when its own approach makes progress unnecessarily expensive and find a better way forward.

## Let me decide who speaks for me

I want the agent to exercise judgment without asking me to manage every step. I can give it room to solve a problem without authorizing it to speak for me, make commitments on my behalf or assign work to other people.

## Build on OpenCode

OpenCode handles the agent loop, provider communication, session management and storage. I build on that foundation rather than maintain my own implementation of it.

## Ship opinionated defaults

VVOC comes configured the way I believe it should work. I prefer making a good decision once over asking every user to make it themselves. I expose configuration where I think alternative choices are worth supporting.

## Make the product self-explanatory

I want people and agents to discover how VVOC works by using it. If something can be explained by the product itself, I'd rather improve the product than write documentation about it. Documentation should explain what the product alone cannot.

## Experiment and measure

VVOC is where I test my ideas about how coding agents should work. If experiments or daily use show that a feature doesn't help, I'll rethink it or remove it. Shipping it once is no reason to keep it.
