import { Decimal } from "@prisma/client/runtime/library";
import { discount_type } from "@prisma/client";

export type CheckoutCartItem = {
  product_id: number;
  quantity: number;
};

export type CheckoutProduct = {
  id: number;
  name: string;
  price: Decimal;
  discounts: {
    id: number;
    discount_type: discount_type;
    value: Decimal;
    start_date: Date;
    end_date: Date;
    is_active: boolean;
  }[];
};

export type CheckoutPricing = {
  subtotal: Decimal;
  discount: Decimal;
  tax: Decimal;
  shipping: Decimal;
  total: Decimal;
  items: {
    product_id: number;
    quantity: number;
    unit_price: Decimal;
    subtotal: Decimal;
    discount: Decimal;
    total: Decimal;
  }[];
};

const cents = (value: Decimal) => value.toDecimalPlaces(2);

const getNonNegativeDecimalEnv = (name: string): Decimal => {
  const configured = process.env[name];
  if (!configured) return new Decimal(0);

  const parsed = new Decimal(configured);
  return parsed.isFinite() && parsed.greaterThanOrEqualTo(0)
    ? cents(parsed)
    : new Decimal(0);
};

export const getCheckoutShippingFee = (subtotal = new Decimal(0)): Decimal => {
  const freeShippingThreshold = getNonNegativeDecimalEnv(
    "CHECKOUT_FREE_SHIPPING_THRESHOLD",
  );

  if (
    freeShippingThreshold.greaterThan(0) &&
    subtotal.greaterThanOrEqualTo(freeShippingThreshold)
  ) {
    return new Decimal(0);
  }

  return getNonNegativeDecimalEnv("CHECKOUT_SHIPPING_FEE");
};

export const getCheckoutTax = (discountedSubtotal: Decimal): Decimal => {
  const taxRate = getNonNegativeDecimalEnv("CHECKOUT_TAX_RATE");
  return cents(discountedSubtotal.mul(taxRate).div(100));
};

export const calculateCheckoutPricing = (
  cartItems: CheckoutCartItem[],
  products: CheckoutProduct[],
  now = new Date(),
): CheckoutPricing => {
  const productMap = new Map(products.map((product) => [product.id, product]));
  let subtotal = new Decimal(0);
  let totalDiscount = new Decimal(0);

  const items = cartItems.map((cartItem) => {
    const product = productMap.get(cartItem.product_id);
    if (!product) {
      return null;
    }

    const unitPrice = new Decimal(product.price);
    const itemSubtotal = cents(unitPrice.mul(cartItem.quantity));
    const activeDiscount = product.discounts.find(
      (discount) =>
        discount.is_active &&
        discount.start_date <= now &&
        discount.end_date >= now,
    );

    let itemDiscount = new Decimal(0);
    if (activeDiscount?.discount_type === "PERCENTAGE") {
      itemDiscount = cents(itemSubtotal.mul(activeDiscount.value).div(100));
    } else if (activeDiscount?.discount_type === "FIXED") {
      itemDiscount = cents(
        new Decimal(activeDiscount.value).mul(cartItem.quantity),
      );
    }

    if (itemDiscount.greaterThan(itemSubtotal)) {
      itemDiscount = itemSubtotal;
    }

    subtotal = subtotal.add(itemSubtotal);
    totalDiscount = totalDiscount.add(itemDiscount);

    return {
      product_id: cartItem.product_id,
      quantity: cartItem.quantity,
      unit_price: unitPrice,
      subtotal: itemSubtotal,
      discount: itemDiscount,
      total: cents(itemSubtotal.sub(itemDiscount)),
    };
  }).filter((item): item is NonNullable<typeof item> => item !== null);

  subtotal = cents(subtotal);
  totalDiscount = cents(totalDiscount);
  const discountedSubtotal = cents(subtotal.sub(totalDiscount));
  const tax = getCheckoutTax(discountedSubtotal);
  const shipping = getCheckoutShippingFee(subtotal);
  const total = cents(discountedSubtotal.add(tax).add(shipping));

  return { subtotal, discount: totalDiscount, tax, shipping, total, items };
};
