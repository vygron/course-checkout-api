import type { BrandId } from "../config/brands.ts";

/** The login pages, as plain HTML without scripts, so they work everywhere and nothing can be slipped into them. */
export const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const colours: Record<BrandId, string> = { rainbow: "#c22a68", siddhi: "#be007c" };

const STYLE = `*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px 16px;background:#f5f3f4;color:#222;font:17px/1.5 system-ui,sans-serif}
main{width:100%;max-width:420px;padding:32px 28px;border-radius:16px;background:#fff;box-shadow:0 1px 3px rgb(0 0 0/.12)}
.site{margin:0;font-weight:700;color:var(--c)}h1{margin:4px 0 20px;font-size:27px;line-height:1.2}
label{display:block;margin-bottom:16px;font-weight:600}input{display:block;width:100%;min-height:48px;margin-top:6px;padding:0 14px;border:1px solid #84777d;border-radius:10px;font:inherit}
button{width:100%;min-height:50px;border:1px solid var(--c);border-radius:10px;background:var(--c);color:#fff;font:inherit;font-weight:700;cursor:pointer}
a{color:var(--c);text-underline-offset:3px}
:focus-visible{outline:3px solid #1d5fd1;outline-offset:2px}.links{margin:20px 0 0}.links a{display:inline-block;padding:6px 0}
.note{color:#5c5257;margin:0 0 20px}.bad,.good{margin:0 0 20px;padding:12px 14px;border-radius:10px;font-weight:600}
.bad{background:#fdecec;color:#9b1c1c}.good{background:#e8f5ec;color:#17603a}`;

type Page = { title: string; site: string; brand: BrandId; body: string; error?: string; done?: string };

const page = ({ title, site, brand, body, error, done }: Page) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escape(title)} · ${escape(site)}</title><style>:root{--c:${colours[brand]}}${STYLE}</style></head><body><main><p class="site">${escape(site)}</p><h1>${escape(title)}</h1>${error ? `<p class="bad" role="alert">${escape(error)}</p>` : ""}${done ? `<p class="good" role="status">${escape(done)}</p>` : ""}${body}</main></body></html>`;

const input = (label: string, name: string, type: string, autocomplete: string, value = "", more = "") =>
  `<label>${label}<input name="${name}" type="${type}" autocomplete="${autocomplete}" value="${escape(value)}" required ${more}></label>`;
const newPassword = (label: string) => input(label, "password", "password", "new-password", "", 'minlength="10" maxlength="200"');
const link = (path: string, query: string, words: string) => `<a href="${path}?${escape(query)}">${words}</a>`;

type Shown = { site: string; brand: BrandId; query: string; error?: string; name?: string; email?: string };

export const loginPage = ({ site, brand, query, error, email }: Shown) =>
  page({
    title: "Log in", site, brand, error,
    body: `<p class="note">One login for all our websites.</p><form method="post" action="/sso/login?${escape(query)}">${input("Email", "email", "email", "username", email)}${input("Password", "password", "password", "current-password")}<button>Log in</button></form><p class="links">${link("/sso/signup", query, "Make an account")}<br>${link("/sso/forgot", query, "Forgot your password?")}</p>`,
  });

export const signupPage = ({ site, brand, query, error, name, email }: Shown) =>
  page({
    title: "Make an account", site, brand, error,
    body: `<p class="note">One account for all our websites.</p><form method="post" action="/sso/signup?${escape(query)}">${input("Your name", "name", "text", "name", name, 'maxlength="80"')}${input("Email", "email", "email", "username", email)}${newPassword("Password (at least 10 characters)")}<button>Make my account</button></form><p class="links">${link("/sso/login", query, "I already have an account")}</p>`,
  });

export const forgotPage = ({ site, brand, query, error, email }: Shown, sent = false) =>
  page({
    title: "Forgot your password?", site, brand, error,
    done: sent ? "If that email has an account, a link to choose a new password is on its way." : undefined,
    body: `${sent ? "" : `<form method="post" action="/sso/forgot?${escape(query)}">${input("Email", "email", "email", "username", email)}<button>Send me a link</button></form>`}<p class="links">${link("/sso/login", query, "Back to log in")}</p>`,
  });

export const resetPage = ({ site, brand, token, error }: { site: string; brand: BrandId; token: string; error?: string }) =>
  page({
    title: "Choose a new password", site, brand, error,
    body: `<form method="post" action="/sso/reset?brand=${brand}"><input type="hidden" name="token" value="${escape(token)}">${newPassword("New password (at least 10 characters)")}<button>Save my password</button></form>`,
  });

export const resetDonePage = ({ site, brand, url }: { site: string; brand: BrandId; url: string }) =>
  page({ title: "Your password is changed", site, brand, done: "You are logged out everywhere else. Please log in with your new password.", body: `<p class="links"><a href="${escape(url)}">Go to ${escape(site)}</a></p>` });

export const problemPage = (error: string) => page({ title: "We couldn’t open that", site: "Log in", brand: "rainbow", error, body: '<p class="note">Please go back to the website and try again.</p>' });
