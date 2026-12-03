# Project memory

## Product intent & audience

- Marketing landing page for "Shiftly," a fictional Homebase-style employee scheduling & workforce management platform (modeled on joinhomebase.com).
- Target: small businesses needing scheduling, time tracking, payroll, and hiring tools.
- Page sections: Hero, Features + stats band, Testimonials (masonry, award badges), Pricing (3 tiers: free Basic / featured Plus / All-in-One), FAQ accordion, working signup/waitlist form, footer.

## Brand personality & voice

- Confident, modern SaaS tone; tagline-style copy ("Schedule. Manage. Pay.").
- Trust-building via stats (e.g., 20 hrs saved monthly, 3.5M workers) and customer quotes/ratings.

## Visual design & UX direction

- Green brand palette; dark hero section contrasting with lighter content sections.
- Fixed navbar that fades from transparent to solid on scroll.
- Subtle scroll-in animations throughout; interactive FAQ accordion; personalized confirmation after form submission.
- Responsive layouts from mobile to desktop.
- Feature cards; hero includes animated weekly schedule mockup with live clock-in notifications.

## Decisions, constraints & rationale

- Stack: Vite + React + Tailwind + lucide-react icons; `@/` path alias for imports (per `.bolt/prompt`; no extra UI packages).
- Signup form (business name, email, team size, industry) persists to Supabase via a dedicated leads table; Supabase client in `src/`.
- Components are modular under `src/components/` (Hero, Features, Testimonials, Pricing, FAQ, SignupForm, Footer, navbar).

## Open questions & assumptions

- Shiftly is fictional/placeholder branding — real brand identity TBD.
- Actual Supabase credentials/project binding and production deployment TBD.
- Pricing tiers are demo copy, not real products; no auth or dashboard yet (landing-only scope).