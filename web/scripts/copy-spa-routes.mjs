import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "..", "dist");
const indexFile = path.join(distDir, "index.html");
const SITE_URL = "https://finubria.amplify.app";

const SPA_ROUTES = [
  "login",
  "register",
  "overview",
  "dashboard",
  "finance",
  "transactions",
  "reports",
  "loans",
  "recovery",
  "community",
  "groups",
  "messages",
  "reminders",
  "notes",
  "split",
  "agreements",
  "blogs",
  "settings",
];

// Route-level static SEO metadata baked into physical HTML files for crawlers
const ROUTE_SEO_META = {
  login: {
    title: "Sign In | Finubria — Personal Finance & Smart Loans",
    description:
      "Sign in securely to Finubria using password or Google Sign-In to manage your personal finance, loans, and reminders.",
    robots: "index, follow",
  },
  register: {
    title: "Create Account | Finubria — Free Personal Finance Beta",
    description:
      "Join Finubria for free to track cash flow, floating-rate loans, encrypted receipts, reminders, and multi-language finance insights.",
    robots: "index, follow",
  },
};

function upsertMeta(html, name, content) {
  const tag = `<meta name="${name}" content="${content}" />`;
  const re = new RegExp(`<meta\\s+name="${name}"\\s+content="[^"]*"\\s*\\/?>`);
  return re.test(html) ? html.replace(re, tag) : html.replace("</head>", `    ${tag}\n  </head>`);
}

function upsertPropertyMeta(html, property, content) {
  const tag = `<meta property="${property}" content="${content}" />`;
  const re = new RegExp(`<meta\\s+property="${property}"\\s+content="[^"]*"\\s*\\/?>`);
  return re.test(html) ? html.replace(re, tag) : html.replace("</head>", `    ${tag}\n  </head>`);
}

function upsertCanonical(html, url) {
  const tag = `<link rel="canonical" href="${url}" />`;
  const re = /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/;
  return re.test(html) ? html.replace(re, tag) : html.replace("</head>", `    ${tag}\n  </head>`);
}

function upsertTitle(html, title) {
  return html.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
}

if (!fs.existsSync(indexFile)) {
  console.error("dist/index.html not found; skipping SPA route copies.");
  process.exit(1);
}

const timestamp = Date.now(); // 13-digit Unix epoch ms
const builtAt = new Date(timestamp).toISOString();
const shortHash = crypto.randomBytes(4).toString("hex");
const buildId = `${timestamp}-${shortHash}`;

let html = fs.readFileSync(indexFile, "utf-8");
html = upsertMeta(html, "app-build-timestamp", String(timestamp));
html = upsertMeta(html, "app-build-id", buildId);

// Update root dist/index.html
fs.writeFileSync(indexFile, html, "utf-8");

// Emit dist/version.json atomically with the exact same 13-digit epoch timestamp
fs.writeFileSync(
  path.join(distDir, "version.json"),
  JSON.stringify({ timestamp, buildId, builtAt }, null, 2) + "\n",
  "utf-8",
);

// Emit physical route entry copies with route-appropriate SEO meta & robots directives
for (const route of SPA_ROUTES) {
  const routeDir = path.join(distDir, route);
  fs.mkdirSync(routeDir, { recursive: true });
  const meta = ROUTE_SEO_META[route];
  const canonicalUrl = `${SITE_URL}/${route}`;
  let routeHtml = html;
  if (meta) {
    routeHtml = upsertTitle(routeHtml, meta.title);
    routeHtml = upsertMeta(routeHtml, "description", meta.description);
    routeHtml = upsertMeta(routeHtml, "robots", meta.robots);
    routeHtml = upsertPropertyMeta(routeHtml, "og:title", meta.title);
    routeHtml = upsertPropertyMeta(routeHtml, "og:description", meta.description);
    routeHtml = upsertPropertyMeta(routeHtml, "og:url", canonicalUrl);
    routeHtml = upsertCanonical(routeHtml, canonicalUrl);
  } else {
    routeHtml = upsertMeta(routeHtml, "robots", "noindex, nofollow");
    routeHtml = upsertPropertyMeta(routeHtml, "og:url", canonicalUrl);
    routeHtml = upsertCanonical(routeHtml, canonicalUrl);
  }
  fs.writeFileSync(path.join(routeDir, "index.html"), routeHtml, "utf-8");
}

const notFoundHtml = upsertMeta(html, "robots", "noindex, nofollow");
fs.writeFileSync(path.join(distDir, "404.html"), notFoundHtml, "utf-8");

console.log(`Generated version.json (timestamp=${timestamp}), ${SPA_ROUTES.length} SEO-aware SPA route files, and 404.html`);
