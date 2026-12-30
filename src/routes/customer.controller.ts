import { Controller, Get, UseGuards } from "@nestjs/common";
import { checkoutUrl } from "../config/clients.ts";
import { Bearer, FieldsOf, PostOk, text, type Fields } from "../http/request.ts";
import { ShopKeyGuard } from "../http/shop-key.guard.ts";
import { listAddresses, removeAddress, saveAddress } from "../server/services/addresses.ts";
import { addToCart, cartOf, removeFromCart } from "../server/services/cart.ts";
import { changePassword, customerOrders, hasPassword, logOut, requireCustomer, updateProfile } from "../server/services/customers.ts";

/** A logged-in customer's account. Logging in itself happens in sso.controller.ts. */
@Controller("api/customer")
@UseGuards(ShopKeyGuard)
export class CustomerController {
  /** The customer's details, saved addresses, orders and paid course links. */
  @Get("me")
  async me(@Bearer() token: string) {
    const { id, name, email, phone } = await requireCustomer(token);
    const [orders, addresses, withPassword] = await Promise.all([customerOrders(id), listAddresses(id), hasPassword(id)]);
    return { name, email, phone, hasPassword: withPassword, addresses, orders };
  }

  @Get("cart")
  async cart(@Bearer() token: string) {
    return cartOf((await requireCustomer(token)).id, checkoutUrl());
  }

  @PostOk("cart/add")
  async addItem(@Bearer() token: string, @FieldsOf() body: Fields) {
    await addToCart((await requireCustomer(token)).id, text(body, "id"));
    return { ok: true };
  }

  @PostOk("cart/remove")
  async removeItem(@Bearer() token: string, @FieldsOf() body: Fields) {
    await removeFromCart((await requireCustomer(token)).id, text(body, "id"));
    return { ok: true };
  }

  /** Logs out of every website in this browser. */
  @PostOk("logout")
  async logout(@Bearer() token: string) {
    await logOut(token);
    return { ok: true };
  }

  @PostOk("password")
  async password(@Bearer() token: string, @FieldsOf() body: Fields) {
    return { token: await changePassword(token, text(body, "current"), text(body, "password")) };
  }

  @PostOk("profile")
  async profile(@Bearer() token: string, @FieldsOf() body: Fields) {
    await updateProfile(token, { name: text(body, "name"), phone: text(body, "phone") });
    return { ok: true };
  }

  /** Adds an address, or changes the one with this `id`. */
  @PostOk("addresses")
  async address(@Bearer() token: string, @FieldsOf() body: Fields) {
    const { id } = await requireCustomer(token);
    await saveAddress(id, {
      id: Number(text(body, "id")) || undefined, label: text(body, "label"), isDefault: text(body, "isDefault") === "yes",
      address: text(body, "address"), city: text(body, "city"), state: text(body, "state"), pin: text(body, "pin"),
    });
    return { ok: true };
  }

  @PostOk("addresses/remove")
  async remove(@Bearer() token: string, @FieldsOf() body: Fields) {
    const { id } = await requireCustomer(token);
    await removeAddress(id, Number(text(body, "id")) || 0);
    return { ok: true };
  }
}
