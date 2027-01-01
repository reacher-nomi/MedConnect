# Development workflow

MedConnect is developed by one person, who plays the Scrum roles of product
owner, Scrum master and developer. The process keeps Scrum's time boxes and
artifacts and uses a Kanban board for the flow of work inside each sprint.
Every step of the flow is enforced or recorded by GitHub, so the history of
the repository is also the evidence of the process.

## Sprints

- One-week sprints, tracked as GitHub milestones (`Sprint 1`, `Sprint 2`, ...).
- **Planning:** pick stories from the backlog into the milestone so the points
  fit the sprint. **Review:** demo what reached production. **Retrospective:**
  one "keep / change" note added to the milestone description.
- Velocity = story points of the stories closed in the sprint.

## Board (GitHub Projects)

| Column | Entry policy |
| --- | --- |
| Backlog | Written with the user story template, acceptance criteria included |
| Ready | Estimated and small enough for one sprint |
| In progress | A branch exists. **WIP limit: 2** |
| In review | Pull request open; CI running or green |
| Done | Merged, CI green, deployed to staging; production after approval |

A card only moves right. The WIP limit stops half-finished work from piling up,
which is the main source of waste in a one-person project.

## From story to production

1. Create a branch from `main` named `feat/<issue>-<short-name>` or `fix/<issue>-...`.
2. Write the failing test first, then the code that makes it pass (TDD).
3. Open a pull request using the template; write `Closes #<issue>`.
4. CI runs lint, tests, the build and a staging smoke test on the real stack.
5. Merge when green. The story closes automatically.
6. CI on `main` publishes the tested images to GitHub Container Registry.
7. CD waits for the maintainer's approval, deploys that image and verifies the
   live version. A failure anywhere on `main` opens a `pipeline-failure` issue.

## Definition of done

- Acceptance criteria met and covered by tests or a pipeline check
- CI green on the pull request
- Merged to `main` and deployed to staging
- Docs updated when behaviour or setup changed
