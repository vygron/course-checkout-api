import { Controller, Get, Query, Req, Res, UseGuards } from "@nestjs/common";
import { brands, type BrandId } from "../config/brands.ts";
import { apiUrl, clients } from "../config/clients.ts";
import { later } from "../http/later.ts";
import { cookie, FieldsOf, isOnline, PostOk, setCookie, text, type Fields, type Reply, type Request } from "../http/request.ts";
import { ShopKeyGuard } from "../http/shop-key.guard.ts";
import { forgotPage, loginPage, problemPage, resetDonePage, resetPage, signupPage } from "../pages/login-page.ts";
import { UserError } from "../server/errors.ts";
import { checkPassword, finishReset, register, requestReset } from "../server/services/customers.ts";
import { sendResetEmail } from "../server/services/emails.ts";
import { authQuery, issueCode, readAuthRequest, redeemCode, returnTo, SSO_DAYS, startSso } from "../server/services/sso.ts";

// Browsers accept a "__Host-" cookie only from this exact address, over HTTPS
const ssoCookie = () => (isOnline() ? "__Host-shop_sso" : "shop_sso");

function html(reply: Reply, content: string, status = 200) {
  // After logging in, the form leads on to a website, and browsers check that address too
  const goes = Object.values(clients()).map((c) => new URL(c.url).origin);
  return reply.status(status).headers({
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' ${[...new Set(goes)].join(" ")}`,
    "referrer-policy": "same-origin",
  }).send(content);
}

/** Only our own pages may send these forms. Otherwise another website could log a visitor in to someone else's account. */
function checkOwnForm(request: Request) {
  if (request.headers.origin !== new URL(apiUrl()).origin) throw new UserError("Please open the login page again.", 403);
}

/** Shows what went wrong on a page. Unexpected errors go on to the ErrorFilter. */
async function orProblem(reply: Reply, work: () => Promise<unknown>, show = (e: UserError) => problemPage(e.message)) {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    return html(reply, show(error), error.status);
  }
}

const brandOf = (value: unknown): BrandId => (typeof value === "string" && Object.hasOwn(brands, value) ? (value as BrandId) : "rainbow");

/** One login for every website. How it works is explained in server/services/sso.ts. */
@Controller()
export class SsoController {
  /** `prompt=none` never shows a page, for quietly checking. `prompt=login` always does, for "Not you?". */
  @Get("sso/authorize")
  authorize(@Req() request: Request, @Res() reply: Reply, @Query() params: Fields) {
    return orProblem(reply, async () => {
      const asked = readAuthRequest(params);
      const code = params.prompt === "login" ? null : await issueCode(asked, cookie(request, ssoCookie()));
      if (code) return reply.redirect(returnTo(asked, { code }), 303);
      if (params.prompt === "none") return reply.redirect(returnTo(asked, { error: "login_required" }), 303);
      return reply.redirect(`/sso/login?${authQuery(asked)}`, 303);
    });
  }

  @Get("sso/login")
  login(@Res() reply: Reply, @Query() params: Fields) {
    return orProblem(reply, async () => html(reply, loginPage(this.shown(params))));
  }

  @Get("sso/signup")
  signup(@Res() reply: Reply, @Query() params: Fields) {
    return orProblem(reply, async () => html(reply, signupPage(this.shown(params))));
  }

  @Get("sso/forgot")
  forgot(@Res() reply: Reply, @Query() params: Fields) {
    return orProblem(reply, async () => html(reply, forgotPage(this.shown(params))));
  }

  @PostOk("sso/login")
  sendLogin(@Req() request: Request, @Res() reply: Reply, @Query() params: Fields, @FieldsOf() body: Fields) {
    return orProblem(reply, async () => {
      checkOwnForm(request);
      const shown = this.shown(params), email = text(body, "email");
      return orProblem(reply, async () => this.enter(request, reply, params, await checkPassword(email, text(body, "password"))),
        (e) => loginPage({ ...shown, email, error: e.message }));
    });
  }

  @PostOk("sso/signup")
  sendSignup(@Req() request: Request, @Res() reply: Reply, @Query() params: Fields, @FieldsOf() body: Fields) {
    return orProblem(reply, async () => {
      checkOwnForm(request);
      const shown = this.shown(params), name = text(body, "name"), email = text(body, "email");
      return orProblem(reply, async () => this.enter(request, reply, params, await register({ name, email, password: text(body, "password") })),
        (e) => signupPage({ ...shown, name, email, error: e.message }));
    });
  }

  /** Always answers the same, and just as fast, so nobody can find out who has an account. */
  @PostOk("sso/forgot")
  sendForgot(@Req() request: Request, @Res() reply: Reply, @Query() params: Fields, @FieldsOf() body: Fields) {
    return orProblem(reply, async () => {
      checkOwnForm(request);
      const shown = this.shown(params), email = text(body, "email");
      return orProblem(reply, async () => {
        const reset = await requestReset(shown.brand, email);
        if (reset) later(sendResetEmail(reset));
        return html(reply, forgotPage(shown, true));
      }, (e) => forgotPage({ ...shown, email, error: e.message }));
    });
  }

  /** Opened from the email. */
  @Get("sso/reset")
  reset(@Res() reply: Reply, @Query() params: Fields) {
    const brand = brandOf(params.brand);
    return html(reply, resetPage({ site: brands[brand].short, brand, token: text(params, "token") }));
  }

  @PostOk("sso/reset")
  sendReset(@Req() request: Request, @Res() reply: Reply, @Query() params: Fields, @FieldsOf() body: Fields) {
    const brand = brandOf(params.brand), { short: site, url } = brands[brand], token = text(body, "token");
    return orProblem(reply, async () => {
      checkOwnForm(request);
      await finishReset(token, text(body, "password"));
      return html(reply, resetDonePage({ site, brand, url }));
    }, (e) => resetPage({ site, brand, token, error: e.message }));
  }

  /** A website's server swaps the code it got for the customer's login token. */
  @PostOk("api/sso/token")
  @UseGuards(ShopKeyGuard)
  async token(@FieldsOf() body: Fields) {
    return { token: await redeemCode({ client: text(body, "client"), code: text(body, "code"), verifier: text(body, "code_verifier"), redirectUri: text(body, "redirect_uri") }) };
  }

  private shown(params: Fields) {
    const asked = readAuthRequest(params), { name, brand } = clients()[asked.client];
    return { site: name, brand, query: authQuery(asked) };
  }

  /** Keeps the central login in this browser, then goes back to the website through /sso/authorize. */
  private async enter(request: Request, reply: Reply, params: Fields, customerId: number) {
    const asked = readAuthRequest(params);
    setCookie(reply, ssoCookie(), await startSso(customerId, cookie(request, ssoCookie())), SSO_DAYS * 86400);
    return reply.redirect(`/sso/authorize?${authQuery(asked)}`, 303);
  }
}
