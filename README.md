# JobDone

JobDone is a personal job-search management platform inspired by CRM systems and sales pipelines. It brings company research, applications, professional contacts and interview dates into one workspace, helping job seekers follow each opportunity from initial research to the next conversation.

Created by [Weronika Szulim](https://github.com/weronikaszulim). I led product conception, defined requirements and workflows, guided interface design and implementation, and tested the product iteratively. JobDone was built through AI-assisted development with Codex, which supported code implementation and technical verification.

## Features and workflows

- **Research companies:** capture websites, industry, location and notes. Each company creates one Researching pipeline entry, separate from job applications.
- **Manage applications:** add and edit opportunities, search and filter, and move between To Apply, Applied, Next Steps and Rejected. Switch between a five-stage Kanban board and a compact list; status controls support keyboard use.
- **Organize relationships and dates:** maintain contacts and company links, and create all-day or timed calendar events linked to applications.
- **Keep personal data private:** sign in with email/password and access your own Supabase records. Existing browser applications can be imported only after explicit confirmation; the original local copy is retained.
- **Review Gmail suggestions:** optional integration code detects recruitment messages, matches existing applications and proposes status changes. The user must approve a proposal before an application changes.

The interface uses a warm burgundy, ivory and powder-blue palette, DM Serif Display headings and DM Sans interface text.

## Architecture

React 19, TypeScript, Vite and Tailwind CSS power the frontend; Supabase provides authentication and PostgreSQL storage. Lucide supplies interface icons.

- `src/components` and `src/hooks`: interface, loading/error states and account-scoped workflows.
- `src/data` and `src/integrations/supabase`: domain validation and data access.
- `supabase/migrations`: versioned schema, ownership constraints, RLS and restricted functions.
- `supabase/functions`: optional Gmail OAuth and synchronization handlers.
- `scripts` and `supabase/tests`: offline regression checks and separately configured database tests.

Researching represents companies; it is deliberately not a fifth application status.

## Security and privacy

Database row-level security restricts access to the signed-in owner. Related-record checks prevent cross-account links. Transactional imports prevent duplicate imports, and version checks protect supported edits and Gmail approvals against stale changes.

Gmail requests read-only access, with no send or delete permission. OAuth state is short-lived and single-use; refresh tokens are encrypted server-side with an environment-supplied key. Browser roles cannot read token storage. Proposals and approvals have an audit trail and duplicate protection. Disconnect and lifecycle cleanup are implemented, but require deployment validation.

Supabase **authentication sessions** persist in browser storage through its SDK; Gmail credentials do not. Only public Supabase configuration belongs in `VITE_` variables. Server secrets and test credentials belong in ignored environment files. Company favicons may contact the company's website and reveal the viewer's IP address.

## Run locally

Use Node.js 24 and npm, and your own Supabase development project.

```sh
git clone https://github.com/weronikaszulim/jobdone.git
cd jobdone
npm ci
cp .env.example .env.local
```

Fill `.env.local` privately with your project's URL and **publishable** key. Never put a service-role or secret key in frontend configuration.

For a fresh database, review and apply the applications, companies/research, and people/calendar migrations in that order:

1. `202610300001_applications.sql`
2. `202611060001_companies_research.sql`
3. `202611070001_people_calendar.sql`

Do not rerun migrations on an existing database. Enable email/password authentication and configure `http://127.0.0.1:5173/` as the local authentication redirect. See [Supabase setup](supabase/SETUP.md) for confirmation and test-account guidance.

```sh
npm run dev
```

Open `http://127.0.0.1:5173/` and create an account. Gmail is optional: its separate migrations, Google consent configuration and server-only secrets are documented in [Gmail setup](supabase/GMAIL_SETUP.md). Do not deploy it as part of the basic frontend setup. Test helpers require explicit configuration for a separate test project and reject the main application project.

## Tests and development status

Core application, company, contact and calendar workflows are implemented. Previous development runs verified the production build and isolated Supabase CRUD/RLS tests. The publication audit reruns offline regression suites only; it does not certify the current hosted configuration.

```sh
npm run test:supabase
npm run test:dashboard
npm run test:companies
npm run test:pipeline
npm run test:organizer
npm run test:gmail
npm run test:gmail:handlers
npm run test:gmail:target
npm run test:gmail:lifecycle
npm run build
```

Live tests require dedicated disposable accounts in a separate test project. Never point them at personal production data.

This is a portfolio project under active development, not an independently audited production service. Gmail's real consent/refresh/revocation flow and hosted lifecycle scheduling still need end-to-end validation. Google restricted-scope requirements may limit wider distribution. Apple Calendar subscriptions are not implemented in this checkout. No public deployment is provided here.

Bundled fonts include their SIL Open Font License notices in `public/fonts`. Dependencies retain their respective licenses. This repository is publicly available for portfolio review; no additional license to reuse or redistribute JobDone’s own code is granted.
