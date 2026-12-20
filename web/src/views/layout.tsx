import { html } from "hono/html";
import type { Child } from "hono/jsx";
import type { Settings } from "../lib/settings.ts";
import { showPhone } from "../lib/ids.ts";

export interface SiteInfo { url: string; email: string; settings: Settings }

interface PageProps {
  site: SiteInfo;
  title: string;
  description?: string;
  path?: string; // set for pages search engines should index
  script?: string;
  bare?: boolean; // no Book button in the header, for the booking flow itself
  jsonLd?: object;
  children?: Child;
}

const Head = (p: { title: string; description?: string; canonical?: string; styles: string[]; image?: string; script?: string }) => (
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{p.title}</title>
    {p.description && <meta name="description" content={p.description} />}
    {p.canonical ? <link rel="canonical" href={p.canonical} /> : <meta name="robots" content="noindex" />}
    <meta name="theme-color" content="#0f6fe2" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="icon" href="/favicon.png" sizes="48x48" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    {p.image && (
      <>
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Laundry Dispatch" />
        <meta property="og:title" content={p.title} />
        <meta property="og:description" content={p.description} />
        <meta property="og:url" content={p.canonical} />
        <meta property="og:image" content={p.image} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </>
    )}
    <link rel="preload" href="/fonts/archivo.woff2" as="font" type="font/woff2" crossorigin="anonymous" />
    <link rel="preload" href="/fonts/archivo-italic.woff2" as="font" type="font/woff2" crossorigin="anonymous" />
    {p.styles.map((s) => <link rel="stylesheet" href={s} />)}
    {p.script && <script type="module" src={p.script}></script>}
  </head>
);

export const Contact = ({ site }: { site: SiteInfo }) => (
  <>
    {site.settings.phone && (
      <>
        <a href={`sms:+1${site.settings.phone}`}>Text {showPhone(site.settings.phone)}</a>{" or "}
      </>
    )}
    <a href={`mailto:${site.email}`}>{site.settings.phone ? "email us" : site.email}</a>
  </>
);

export const Page = (p: PageProps) => (
  <html lang="en">
    <Head
      title={p.title}
      description={p.description}
      canonical={p.path === undefined ? undefined : p.site.url + p.path}
      image={p.path === undefined ? undefined : `${p.site.url}/share.png`}
      styles={["/site.css"]}
      script={p.script}
    />
    <body>
      <a class="skip" href="#main">Skip to content</a>
      <header class="top">
        <div class="wrap top-in">
          <a href="/" class="logo" aria-label="Laundry Dispatch home"><img src="/logo.svg" width="180" height="48" alt="Laundry Dispatch" /></a>
          {!p.bare && (
            <nav class="top-nav" aria-label="Main">
              <a class="hide-s" href="/#prices">Prices</a>
              <a class="hide-s" href="/#area">Where we go</a>
              <a class="btn btn-s" href="/book">Book a pickup</a>
            </nav>
          )}
        </div>
      </header>
      <main id="main">{p.children}</main>
      <footer class="foot">
        <div class="wrap foot-in">
          <div>
            <img src="/logo-white.svg" width="210" height="56" alt="Laundry Dispatch" loading="lazy" />
            <p class="foot-tag">We pick up. We wash. We deliver.</p>
          </div>
          <div class="foot-cols">
            <p>
              Whittier and La Habra, California<br />
              <Contact site={p.site} />
            </p>
            <p>
              <a href="/book">Book a pickup</a><br />
              <a href="/terms">Terms</a><br />
              <a href="/privacy">Privacy</a>
            </p>
          </div>
        </div>
      </footer>
      {p.jsonLd && <JsonLd data={p.jsonLd} />}
    </body>
  </html>
);

/** Data for a page script. "<" is escaped so a value can never close the tag. */
export const JsonData = ({ id, data }: { id: string; data: unknown }) => (
  <script type="application/json" id={id} dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}></script>
);
const JsonLd = ({ data }: { data: object }) => (
  <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}></script>
);

/** The shell for the dispatch board and the driver's route sheet. */
export const ToolPage = (p: { title: string; script?: string; children?: Child }) => (
  <html lang="en">
    <Head title={p.title} styles={["/site.css", "/board.css"]} script={p.script} />
    <body class="tool">{p.children}</body>
  </html>
);

export const doc = (node: Child) => html`<!DOCTYPE html>${node}`;
