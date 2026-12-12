---
name: makucut-collaborator
description: Work as an external Makucut collaborator when orienting in the repositories, requesting private-repository access, using temporary test and task credentials, or claiming development work. Use for external contributions, repository selection, test-station access, and issue-based feedback.
---

# Makucut External Collaborator

Makucut is a pre-render creative tool for short-form video. It turns an idea into
a Fountain outline, production units, storyboards, reference frames, voice, BGM,
subtitles, an H5 preview, and a video-production pack. Final rendering,
distribution, and publishing happen outside Makucut.

Treat repository access, test access, and task eligibility as separate
permissions. Never infer one permission from another.

## Development Status

Makucut is under active development. APIs, test environments, repository
boundaries, and collaboration workflows may change.

If an external collaborator finds a bug, inaccurate documentation, a missing
case, or an improvement opportunity, open a GitHub Issue in the owning
repository. Use `makucut/skills` Issues for feedback about this Skill. Access
requests and account details belong in the administrator's private channel, not
in a public Issue.

Task API comments are part of normal task collaboration. GitHub Issues remain
the durable channel for formal feedback, proposals, decisions, and outcomes.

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

The collaborator Skill can be installed without cloning this repository:

```bash
npx skills add makucut/skills --skill makucut-collaborator -a <agent> -y
```

Before editing, read the repository's `README.md`, nearest `AGENTS.md`, and
relevant docs. Work only inside the repository that owns the change.

## Repository Map

This table is an orientation map. Each repository's `README.md` is the source
for its current setup, architecture, branch policy, tests, and release process.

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
  the external task API within Makucut's collaboration policy.

A typical work-key email contains values similar to this template:

```text
1. Test station
URL: <supplied privately in the work-key email>
Username: <applicant email>
Password: <temporary work key>
Expires at: <timestamp>

2. Task board
URL: <supplied privately in the work-key email>
Browser access is read-only.

3. Job endpoint
URL: <supplied privately in the work-key email>
This endpoint is development-only and is not intended for manual browser use.
Authorization: Bearer <temporary work key>
```

Use the email address as the Basic Auth username. Never use the applicant's
Gmail account password. Stop using the work key after its stated expiration.

## Test Station Access

The test-station URL is supplied privately in the work-key email. Do not publish
or hard-code internal hostnames. Use the exact URL and credentials from the
email in the browser's Basic Auth prompt.

Keep the three credential types separate:

- Browser Basic Auth uses the email address as the username and the temporary
  work-key email password as the password.
- The task API uses the same temporary work key as `Authorization: Bearer`.
- A Makucut delegation token (`mc_dlg_...`) is separate and is used only by the
  Creator Skill through its private connection flow. Never use a delegation token
  as Basic Auth or a Basic Auth password as a delegation token.

If the `dev-viewer` toolkit is installed, save the browser credential in its
private site file instead of editing shell startup files or environment
variables:

```bash
dev-viewer connect <email-from-invite> \
  --url "<test-station URL from invite>" \
  --password-stdin
```

Run the command, paste the temporary password on stdin, and end stdin with
Ctrl-D. The command writes a `0600` private dotenv file and returns its path. It
must not be given the password in chat, command arguments, logs, screenshots, or
`.zshrc`. For one HTTP request, load that generated file in the current process
and clear the variables afterward; do not export them globally.

Operators with both SSH aliases may select the management path with
`dev-viewer use mac-local` or `dev-viewer use mac-remote`, or override one call
with `--host`. External collaborators normally do not need and must not request
SSH access.

This is a test environment. Do not treat test data, generated content, or
availability as production commitments.

## Task Board And Work Claims

The task board exists so external collaborators can see and claim eligible
development work while staying synchronized with Makucut's internal planning.

Browser behavior:

- The task-board URL supplied in the work-key email is read-only.
- Do not attempt browser writes, workflow changes, closure, dispatch, reassignment,
  or administrative actions.

Agent behavior:

- The Job endpoint URL supplied in the work-key email is a development API
  surface, not a browser UI.
- No Agent Ops installation or `oa` command is required. Use a normal HTTP
  client for task reads, claims, and comments.
- Claim only an eligible task that is visible on the board and within the
  current assignment. After claiming it, use API comments for task-specific
  progress, working notes, and coordination.
- Send the temporary work key exactly as:

```http
Authorization: Bearer <temporary work key>
```

- Use only the task API route exposed by the visible task or supplied by the
  administrator. Do not guess undocumented routes.
- The current external API registration exposes `read`, `claim`, and `comment`
  capabilities. All three are permitted for external collaboration.
- Do not print the work key, include it in command output, write it to repository
  files, or place it in logs and screenshots.

Task API comments support day-to-day work on a claimed task. Use GitHub Issues
for formal project feedback:

- questions and scope clarification;
- blockers and design feedback;
- requests for review or administrator attention;
- completion notices and follow-up work.

Use an Issue in the repository that owns the affected code or documentation.
Use `makucut/skills` Issues for this collaboration guide. Use a pull request for
code changes. Do not use arbitrary job-endpoint writes as an issue tracker.

## Agent Ops Is Optional

External collaborators do not need `oa` or `makucut/agent-ops` installed. The
Makucut task board and Job endpoint can be used without either.

If the collaborator independently chooses to use the public `agent-ops`
repository, treat it as a separate local task system.

- Operate it against its own local authority and local tasks.
- Do not run `ao web connect` against Makucut task or Job hosts.
- Do not point the public Agent Ops checkout at Makucut's internal authority.
- Do not copy or merge Makucut's internal task database into a local board.
- Do not hand-edit generated `TASKS.md` files.
- Use the Makucut task API for reads, claims, and task comments. Use GitHub
  Issues for formal feedback and durable project communication.

## Private Repository Branch Convention

In private Makucut repositories, the following is a team convention and an
acceptance requirement:

- Develop on a feature branch and open a pull request targeting `test`.
- Do not deploy a feature branch directly to the test station.
- Do not merge a feature branch directly into `main`.
- Treat the `test` CI result, deployment checks, and project acceptance as part
  of the review evidence.
- After `test` passes those checks, promote the same tested integration state
  from `test` to `main`.
- `main` receives tested changes only. Production releases follow the `test` to
  `main` path.

Automated test-station deployment applies to repositories configured with that
release channel. For those repositories, pushing to `test` starts the configured
CI/CD. Follow the repository's workflow files and README for the exact behavior.

This branch convention is enforced by team review and handoff discipline.
GitHub branch protection and rulesets do not currently block alternate paths,
so collaborators and reviewers must apply the rule explicitly.

## Contribution Workflow

1. Confirm the owning repository and read its local instructions.
2. For private repositories, create the feature branch from `test` and target the
   pull request at `test`. Do not target `main` from a feature branch.
3. For infrastructure or library repositories, follow their local default-branch
   and release guidance.
4. Keep changes inside the confirmed scope. Avoid cross-repository rewrites.
5. Run the repository's documented tests and include the exact commands and
   results in the pull request.
6. Use task API comments for task-local coordination. Put formal feedback,
   accepted proposals, blockers, and completion decisions in GitHub Issues.

## Credential Boundaries

- The work key is temporary and personal. Never share it with another person or
  Agent outside the assigned work context.
- Prefer a password manager or protected secret storage. Inject the value only
  into the current process when possible.
- Never commit the key, echo it, include it in a URL, or send it through Slack,
  GitHub Issues, pull requests, chat transcripts, logs, or screenshots.
- Never publish or hard-code internal test-station, task-board, or Job endpoint
  hostnames in public Skills, documentation, Issues, or pull requests.
- The work key grants temporary test-station access and external task API
  capabilities for reading, claiming eligible tasks, and task comments.
- It never grants SSH, repository administration, Cloudflare or Cloud Run admin
  tokens, database access, provider keys, production access, or the ability to
  close or dispatch internal tasks.
- If the key is exposed, stop using it and ask the Makucut operator to revoke it
  immediately.
