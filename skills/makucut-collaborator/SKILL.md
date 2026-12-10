---
name: makucut-collaborator
description: Work as an external Makucut collaborator when orienting in the repositories, requesting private-repository access, using temporary test and task credentials, or claiming development work. Use for external contributions, repository selection, test-station access, issue-based feedback, and Agent Ops isolation guidance.
---

# Makucut External Collaborator

Makucut is a pre-render creative tool for short-form video. It turns an idea into
a Fountain outline, production units, storyboards, reference frames, voice, BGM,
subtitles, an H5 preview, and a video-production pack. Final rendering,
distribution, and publishing happen outside Makucut.

Treat repository access, test access, and task eligibility as separate
permissions. Never infer one permission from another.

## Start Without Assuming A Checkout

Do not assume the user already has a Makucut working directory or that the
current directory belongs to this project. First inspect the current location:

```bash
pwd
git rev-parse --show-toplevel 2>/dev/null || true
git remote -v 2>/dev/null || true
git status --short 2>/dev/null || true
```

If no checkout exists, select the repository relevant to the request and ask
the user where to clone it. If the user leaves the location open, use a
dedicated directory:

```bash
export MAKUCUT_WORK_ROOT="${MAKUCUT_WORK_ROOT:-$HOME/makucut}"
mkdir -p "$MAKUCUT_WORK_ROOT"
cd "$MAKUCUT_WORK_ROOT"
```

Clone only the repositories needed for the current work. Use HTTPS for public
repositories and an authenticated GitHub identity for private repositories:

```bash
git clone https://github.com/makucut/<repository>.git
```

Before editing, read the repository's `README.md`, nearest `AGENTS.md`, and
relevant docs. Work only inside the repository that owns the change.

## Repository Map

### Public Infrastructure Repositories

These repositories are public and can be developed independently. They are
infrastructure that supports Makucut without requiring a checkout of the
private core product.

| Repository | Purpose |
| --- | --- |
| `https://github.com/makucut/keyrotator` | macOS local key lifecycle, Keychain storage, key rotation, backups, and no-secret Agent access. It does not own Makucut deployment manifests. |
| `https://github.com/makucut/agent-ops` | A standalone task-coordination system for local Agents, claims, handoffs, and board tooling. A collaborator's local instance remains isolated from Makucut's authoritative board. |
| `https://github.com/makucut/skills` | Public Makucut Agent Skills, including the creator Skill and the instructions in this file. It contains public integration guidance and scripts, not the Makucut product source. |

Public-repository contributions still follow each repository's license,
documentation, tests, and branch conventions. Their independence from the
private core is part of the design.

### Private Core Repositories

These repositories are private and invitation-only. A collaborator needs an
explicit GitHub invitation for the specific repository before cloning it.

| Repository | Purpose |
| --- | --- |
| `https://github.com/makucut/makucut` | Main backend and deployment repository. Owns the API server, platform worker, shared contracts, Creative Engine integration, infrastructure, and release operations. It consumes a checksummed UI site artifact and does not own the active UI source. |
| `https://github.com/makucut/makucut-ui` | Frontend workspace for Studio, Portal, the Player, and `packages/ui-contracts`. Produces the checksummed site artifacts consumed by the main repository. |
| `https://github.com/makucut/creative-engine` | Offline-testable creative-domain library for strategies, prompts, outlines, storyboards, scenes, shots, and frame semantics. It does not provide an HTTP service, persist a database, manage credentials, or call providers directly. |
| `https://github.com/makucut/makucut-keys` | Deployment-time key manifests, private target metadata, and the secret-sink CLI. It stores selectors and metadata and must never contain real secret values. |

For private repositories, verify both GitHub access and the current assignment:

```bash
gh auth status
git ls-remote https://github.com/makucut/<repository>.git
```

If access is denied, stop and ask the Makucut administrator without attempting
to bypass authentication. Do not ask another collaborator to copy private code.

## Private Access Onboarding

Before starting private work, provide the administrator with:

- the GitHub username that needs access;
- the specific repositories required;
- the intended issue, task, or contribution;
- the expected duration of access.

The administrator controls the repository invitation and may issue a temporary
work key by email. GitHub access and the work key serve different purposes:

- GitHub access permits private repository collaboration.
- The work key permits temporary access to the development test surface and
  task-claim endpoint.

A typical work-key email contains values similar to this template:

```text
1. Test station
URL: https://internal-test.invalid
Username: <applicant email>
Password: <temporary work key>
Expires at: <timestamp>

2. Task board
URL: https://internal-task.invalid
Browser access is read-only.

3. Job endpoint
URL: https://internal-job.invalid
This endpoint is development-only and is not intended for manual browser use.
Authorization: Bearer <temporary work key>
```

Use the email address as the Basic Auth username. Never use the applicant's
Gmail account password. Stop using the work key after its stated expiration.

## Test Station

The current test station is:

```text
https://internal-test.invalid
```

Use the credentials from the work-key email in the browser's Basic Auth prompt.
This is a test environment. Do not treat test data, generated content, or
availability as production commitments.

## Task Board And Work Claims

The task board exists so external collaborators can see and claim eligible
development work while staying synchronized with Makucut's internal planning.

Browser behavior:

- `https://internal-task.invalid` is read-only.
- Do not attempt browser writes, workflow changes, closure, dispatch, reassignment,
  or administrative actions.

Agent behavior:

- `https://internal-job.invalid` is a development API surface, not a browser UI.
- Use it only to claim an eligible task that is visible on the board and within
  the current assignment.
- Send the temporary work key exactly as:

```http
Authorization: Bearer <temporary work key>
```

- Use only the task API route exposed by the visible task or supplied by the
  administrator. Do not guess undocumented routes.
- Do not print the work key, include it in command output, write it to repository
  files, or place it in logs and screenshots.

The task board does not replace normal project communication. Use GitHub Issues
for:

- questions and scope clarification;
- blockers and design feedback;
- requests for review or administrator attention;
- completion notices and follow-up work.

Use a pull request for code changes. Do not use task-board comments or arbitrary
job-endpoint writes as an issue tracker.

## Agent Ops Isolation

If the collaborator uses `makucut/agent-ops`, treat it as a local task system.
It may coordinate the collaborator's own Agents and local tasks. It cannot join
or synchronize with Makucut's authoritative internal Agent Ops area.

- Do not point the public Agent Ops checkout at Makucut's authority host.
- Do not copy or merge Makucut's internal task database into a local board.
- Do not hand-edit generated `TASKS.md` files.
- Use the Makucut task board for eligible task claims and GitHub Issues for
  communication with the Makucut team.

## Contribution Workflow

1. Confirm the owning repository and read its local instructions.
2. For `makucut/makucut` and `makucut/makucut-ui`, create the feature branch from
   `test` and target the pull request at `test`. The `main` branch is the
   production channel.
3. For infrastructure or library repositories, follow their local default-branch
   and release guidance.
4. Keep changes inside the confirmed scope. Avoid cross-repository rewrites.
5. Run the repository's documented tests and include the exact commands and
   results in the pull request.
6. Put discussion, blockers, and completion updates in GitHub Issues. Do not put
   them in the task board.

## Credential Boundaries

- The work key is temporary and personal. Never share it with another person or
  Agent outside the assigned work context.
- Prefer a password manager or protected secret storage. Inject the value only
  into the current process when possible.
- Never commit the key, echo it, include it in a URL, or send it through Slack,
  GitHub Issues, pull requests, chat transcripts, logs, or screenshots.
- The work key grants only temporary test-station and task-claim access.
- It never grants SSH, repository administration, Cloudflare or Cloud Run admin
  tokens, database access, provider keys, production access, or the ability to
  close or dispatch internal tasks.
- If the key is exposed, stop using it and ask the Makucut operator to revoke it
  immediately.
