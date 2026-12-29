import { Controller, UseGuards } from "@nestjs/common";
import { later } from "../http/later.ts";
import { AdminGuard } from "../http/admin.guard.ts";
import { Bearer, CurrentAdmin, Form, PostOk } from "../http/request.ts";
import { ShopKeyGuard } from "../http/shop-key.guard.ts";
import { UserError } from "../server/errors.ts";
import * as forms from "../server/services/admin-forms.ts";
import { addAdmin, adminLogIn, adminLogOut, changeAdminPassword, removeAdmin, setUpAdmin, type Admin } from "../server/services/admins.ts";
import { deleteCoupon } from "../server/services/coupons.ts";
import { resetPassword } from "../server/services/customers.ts";
import { sendOrderEmail, sendPostedEmail } from "../server/services/emails.ts";
import { markPosted } from "../server/services/orders.ts";

/** Exactly as typed, for names, emails and passwords. */
const typed = (f: URLSearchParams, name: string) => f.get(name) ?? "";
const person = (f: URLSearchParams) => ({ name: typed(f, "name"), email: typed(f, "email"), password: typed(f, "password") });

/** The forms of the admin. Each answers { ok } to show a message, { go } to open a page, or { error }. */
@Controller("api/admin/forms")
@UseGuards(ShopKeyGuard)
export class AdminFormsController {
  /* Without a login */

  @PostOk("setup")
  async setup(@Form() f: URLSearchParams) {
    return { token: await setUpAdmin(forms.text(f, "code"), person(f)), go: "/admin" };
  }

  @PostOk("login")
  async login(@Form() f: URLSearchParams) {
    return { token: await adminLogIn(typed(f, "email"), typed(f, "password")), go: "/admin" };
  }

  @PostOk("logout")
  async logout(@Bearer() token: string) {
    await adminLogOut(token);
    return { go: "/admin/login" };
  }

  /* Admins */

  @PostOk("admins/add")
  @UseGuards(AdminGuard)
  async addAdmin(@Form() f: URLSearchParams) {
    return forms.saved("settings", await addAdmin(person(f)));
  }

  @PostOk("admins/remove")
  @UseGuards(AdminGuard)
  async removeAdmin(@CurrentAdmin() me: Admin, @Form() f: URLSearchParams) {
    await removeAdmin(me, Number(f.get("id")));
    return { go: "/admin/settings" };
  }

  @PostOk("admins/password")
  @UseGuards(AdminGuard)
  async password(@CurrentAdmin() me: Admin, @Form() f: URLSearchParams) {
    return { token: await changeAdminPassword(me, typed(f, "current"), typed(f, "password")), ok: "Password changed. Other devices have been logged out." };
  }

  /* The shop */

  @PostOk("products/save")
  @UseGuards(AdminGuard)
  saveProduct(@Form() f: URLSearchParams) { return forms.saveProduct(f); }

  @PostOk("previews/save")
  @UseGuards(AdminGuard)
  savePreviews(@Form() f: URLSearchParams) { return forms.savePreviews(f); }

  @PostOk("bumps/save")
  @UseGuards(AdminGuard)
  saveBump(@Form() f: URLSearchParams) { return forms.saveBump(f); }

  @PostOk("bumps/delete")
  @UseGuards(AdminGuard)
  deleteBump(@Form() f: URLSearchParams) { return forms.deleteBump(f); }

  @PostOk("coupons/save")
  @UseGuards(AdminGuard)
  saveCoupon(@Form() f: URLSearchParams) { return forms.saveCouponForm(f); }

  @PostOk("coupons/delete")
  @UseGuards(AdminGuard)
  async deleteCoupon(@Form() f: URLSearchParams) {
    await deleteCoupon(forms.text(f, "id"));
    return { go: "/admin/coupons" };
  }

  @PostOk("testimonials/save")
  @UseGuards(AdminGuard)
  saveTestimonial(@Form() f: URLSearchParams) { return forms.saveTestimonial(f); }

  @PostOk("testimonials/delete")
  @UseGuards(AdminGuard)
  deleteTestimonial(@Form() f: URLSearchParams) { return forms.deleteTestimonial(f); }

  @PostOk("policies/save")
  @UseGuards(AdminGuard)
  savePolicy(@Form() f: URLSearchParams) { return forms.savePolicyPage(f); }

  @PostOk("shipping/save")
  @UseGuards(AdminGuard)
  saveShipping(@Form() f: URLSearchParams) { return forms.saveShipping(f); }

  /* Orders and customers */

  /** The buyer sees this in their account, and gets an email. */
  @PostOk("orders/posted")
  @UseGuards(AdminGuard)
  async posted(@Form() f: URLSearchParams) {
    const id = forms.text(f, "id");
    if (await markPosted(id, forms.text(f, "tracking", 120))) later(sendPostedEmail(id));
    return { ok: "Marked as posted." };
  }

  /** Sends the "thank you" email with the course links once more, or for the first time if it failed. */
  @PostOk("orders/email")
  @UseGuards(AdminGuard)
  async email(@Form() f: URLSearchParams) {
    const sent = await sendOrderEmail(forms.text(f, "id"), true).catch((error) => {
      console.error(error);
      throw new UserError("The email service didn’t accept it. Please try again later.");
    });
    if (!sent) throw new UserError("Emails aren’t switched on yet.");
    return { ok: "Email sent." };
  }

  @PostOk("customers/password")
  @UseGuards(AdminGuard)
  async customerPassword(@Form() f: URLSearchParams) {
    const { customer, password } = await resetPassword(Number(f.get("id")));
    return { ok: `New password for ${customer.email}: ${password} — send it privately. It is shown only once.` };
  }
}
