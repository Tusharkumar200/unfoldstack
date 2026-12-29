# Designing a new system

Everything here is **recommended**. Never describe a proposal as if it exists.

1. **Restate the idea** in two or three sentences, including who uses it and what success looks like.
2. **Ask only what changes the architecture**, four questions at most, each with why it matters: scale and growth, sensitive data or regulation, real-time or offline needs, team size and existing stack, systems it must connect to. If the user wants to move on, proceed on stated assumptions.
3. **Requirements.** Functional as "a clinic can cancel a slot". Non-functional with numbers: "50 clinics, 200 bookings a day, 99.5% uptime". Mark invented numbers as assumptions.
4. **Start with the simplest design that meets them.** Usually one application and one database. Add a queue, cache, or second service only when a stated requirement needs it, and name that requirement.
5. **Entities, endpoints, and workflows.** For every endpoint: who may call it. For every workflow with more than one write: what happens if it stops halfway.
6. **Decisions.** For each significant choice: the option chosen, the alternative, the reason, and what would make you revisit it.
7. **Risks and first steps.** The assumption most likely to be wrong, and the smallest build that would test it.

Check the design against its own requirements before you finish: each requirement should map to a component, and each component to a requirement. Remove the components that do not.
