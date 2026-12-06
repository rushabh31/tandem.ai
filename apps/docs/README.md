# Tandem docs

Documentation site and home page for Tandem, built with [Fumadocs](https://fumadocs.dev) (Next.js) and styled with the Tandem theme (the same tokens as web/app.css).

```bash
cd apps/docs
pnpm install --frozen-lockfile
pnpm dev            # http://localhost:3000/docs
pnpm build          # static build, fails on any MDX error
pnpm types:check
```

The home page is `app/(home)/page.tsx`; the docs live under `/docs`. GitHub Pages publishes it from `.github/workflows/docs-pages.yml` on every push to `main` that touches `apps/docs/`.

## Layout

- `content/docs/<section>/*.mdx`: pages. Each section's `meta.json` sets page order, title and icon. Icon names must be canonical lucide names (`require('lucide-react').icons`).
- `app/global.css`: Tandem theme. It maps the app's tokens onto Fumadocs' `--color-fd-*` variables (light by default, dark under `.dark`) and holds the logo animation.
- `components/logo.tsx`: the Tandem mark (`<TandemIcon animated />`). `components/brand.tsx`: the nav title and the `<Member who="one">` chip for MDX.
- `components/mdx.tsx`: components available in MDX without imports (Callout, Cards, Tabs, Steps, Files, Accordions, TypeTable, Member).

## Writing rules

- Quote frontmatter values: `title: "..."`. A colon in an unquoted value breaks the build.
- Put `<`, `{` and `}` in backticks in prose. `<=` outside code breaks the build.
- Inside a component, leave blank lines around markdown blocks (lists, fences, tables).
- Internal links use absolute `/docs/...` paths.
- The code and `API.md` are the source of truth.
