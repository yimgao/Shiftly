# Project memory

## Product intent & audience

- Marketing landing page for "Shiftly," a fictional Homebase-style employee scheduling & workforce management platform (modeled on joinhomebase.com), plus a SaaS dashboard app.
- Target: small businesses needing scheduling, time tracking, payroll, and hiring tools.
- Landing sections: Hero, Features + stats band, Testimonials (masonry, award badges), Pricing (3 tiers), FAQ accordion, working signup/waitlist form, footer.
- Dashboard at `/app` (react-router-dom) inspired by Homebase admin UI, with pages: Quick Start (onboarding accordion checklist, progress pills like "3 tasks • 2 min", task links + sidebar badge), Schedule, Checklists, Team.
- Schedule: weekly 2D grid (rows = employees, cols = Mon–Sun); cell click opens modal to add/edit/delete shift (start/end time, role); week navigation with "Today" reset; Publish button with draft/published status pill; edits revert week to draft; total-hours display.
- Checklists: expandable Opening/Closing cards, checkboxes, progress bar (turns green when complete), per-task delete on hover, "Add Task" input.
- Team: CRUD employee list via modal (name, role, avatar color); deleting an employee clears their shifts.
- All dashboard pages share one mock data store; changes propagate (e.g., new employee gets a schedule row). Data persists via localStorage.

## Brand personality & voice

- Confident, modern SaaS tone; tagline-style copy ("Schedule. Manage. Pay.").
- Trust-building via stats (e.g., 20 hrs saved monthly, 3.5M workers) and customer quotes/ratings.

## Visual design & UX direction

- Landing: green brand palette; dark hero contrasting with lighter sections; fixed navbar fading transparent→solid on scroll; scroll-in animations; interactive FAQ; personalized form confirmation; hero has animated schedule mockup with live clock-in notifications.
- Dashboard: deep purple `#260A4A` left sidebar, light-gray `#F7F8FA` workspace, white rounded cards, purple primary buttons; shared banner with progress bar on Quick Start.
- Responsive from mobile to desktop across both landing and dashboard.

## Decisions, constraints & rationale

- Stack: Vite + React + Tailwind + lucide-react icons + react-router-dom; `@/` path alias (per `.bolt/prompt`; no other UI/icon packages).
- Routing: landing at `/`, dashboard under `/app` (e.g., `/app/schedule`).
- Signup form (business name, email, team size, industry) persists to Supabase leads table; Supabase client in `src/`.
- Dashboard mock data lives in React state + localStorage first (no backend) so all interactions are testable immediately.
- Modular components under `src/components/` (Hero, Features, Testimonials, Pricing, FAQ, SignupForm, Footer, navbar) plus dashboard modules; shared exports from a dashboard data module.
- "Demo Login" buttons added to landing Navbar and under SignupForm; navigate directly to `/app/schedule`.

## Open questions & assumptions

- Shiftly is fictional/placeholder branding — real brand identity TBD.
- Actual Supabase credentials/project binding and production deployment TBD.
- Pricing tiers are demo copy; no auth or real backend for dashboard yet (mock/localStorage data, Demo Login bypasses auth).
- Dashboard scope may later need real auth, persistence beyond localStorage, and backend-synced shifts/team data.