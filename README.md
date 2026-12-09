# Veloura Med Spa

The current website lives in `dist/`. Open `dist/index.html` through a local HTTP server (for example `python -m http.server 8080 --directory dist`). No build step is required.

## Deploy on Vercel

This is a static HTML/CSS/JavaScript site. The repository-root `vercel.json` configures Vercel to publish the existing `dist/` directory without installing dependencies or running a build.

1. Push the committed changes to GitHub.
2. In Vercel, import the `owais6153/medspa` repository, or redeploy the existing project.
3. Keep the Root Directory at the repository root (`./`), not `dist/`.
4. Deploy. The configuration selects the **Other** framework preset, skips the install/build commands and sets the output directory to `dist`. No environment variables are required.

For a CLI deployment, run `npx vercel` from the repository root for a preview, or `npx vercel --prod` for production after signing in and linking the project.

## Experience

- Scroll-driven facial sequence with coordinated camera motion and a compact chapter scrubber.
- Keyboard-operable before/after comparison and treatment gallery.
- Optional original ambient audio; muted until activated and automatically muted when leaving the ritual.
- Interactive treatment finder, ingredient gallery, and two-step consultation preview.
- Responsive and reduced-motion styles.

## Before using for a real clinic

The prices, time estimates, studio imagery and illustrated facial are concept content. Replace them with verified service information and consented patient photos. Supply practitioner credentials and verified client reviews. The consultation form is a client-side preview only; connect a clinic-controlled booking service before accepting real appointments or collecting patient data. No request is sent in the current build.
