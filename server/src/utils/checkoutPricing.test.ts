import { Decimal } from "@prisma/client/runtime/library";
import { calculateCheckoutPricing } from "./checkoutPricing";

describe("calculateCheckoutPricing", () => {
  const now = new Date("2026-12-16T12:00:00.000Z");

  beforeEach(() => {
    delete process.env.CHECKOUT_SHIPPING_FEE;
    delete process.env.CHECKOUT_FREE_SHIPPING_THRESHOLD;
    delete process.env.CHECKOUT_TAX_RATE;
  });

  afterEach(() => {
    delete process.env.CHECKOUT_SHIPPING_FEE;
    delete process.env.CHECKOUT_FREE_SHIPPING_THRESHOLD;
    delete process.env.CHECKOUT_TAX_RATE;
  });

  it("calculates subtotal and active discounts from product records", () => {
    const pricing = calculateCheckoutPricing(
      [{ product_id: 12, quantity: 2 }],
      [
        {
          id: 12,
          name: "Discounted product",
          price: new Decimal("1250.00"),
          discounts: [
            {
              id: 1,
              discount_type: "PERCENTAGE",
              value: new Decimal("10"),
              start_date: new Date("2026-12-01T00:00:00.000Z"),
              end_date: new Date("2026-12-31T23:59:59.000Z"),
              is_active: true,
            },
          ],
        },
      ],
      now,
    );

    expect(pricing.subtotal.toString()).toBe("2500");
    expect(pricing.discount.toString()).toBe("250");
    expect(pricing.tax.toString()).toBe("0");
    expect(pricing.shipping.toString()).toBe("0");
    expect(pricing.total.toString()).toBe("2250");
  });

  it("applies a fixed discount per unit", () => {
    const pricing = calculateCheckoutPricing(
      [{ product_id: 12, quantity: 3 }],
      [
        {
          id: 12,
          name: "Fixed discount product",
          price: new Decimal("1000.00"),
          discounts: [
            {
              id: 2,
              discount_type: "FIXED",
              value: new Decimal("100"),
              start_date: new Date("2026-12-01T00:00:00.000Z"),
              end_date: new Date("2026-12-31T23:59:59.000Z"),
              is_active: true,
            },
          ],
        },
      ],
      now,
    );

    expect(pricing.discount.toString()).toBe("300");
    expect(pricing.total.toString()).toBe("2700");
  });

  it("uses the configured flat shipping fee for a non-empty checkout", () => {
    process.env.CHECKOUT_SHIPPING_FEE = "300";

    const pricing = calculateCheckoutPricing(
      [{ product_id: 12, quantity: 1 }],
      [
        {
          id: 12,
          name: "Product",
          price: new Decimal("1000.00"),
          discounts: [],
        },
      ],
      now,
    );

    expect(pricing.shipping.toString()).toBe("300");
    expect(pricing.total.toString()).toBe("1300");
  });

  it("uses free shipping at the configured merchandise threshold", () => {
    process.env.CHECKOUT_SHIPPING_FEE = "300";
    process.env.CHECKOUT_FREE_SHIPPING_THRESHOLD = "2000";

    const pricing = calculateCheckoutPricing(
      [{ product_id: 12, quantity: 2 }],
      [
        {
          id: 12,
          name: "Product",
          price: new Decimal("1000.00"),
          discounts: [],
        },
      ],
      now,
    );

    expect(pricing.shipping.toString()).toBe("0");
    expect(pricing.total.toString()).toBe("2000");
  });

  it("calculates configured tax on the discounted merchandise subtotal", () => {
    process.env.CHECKOUT_TAX_RATE = "16";

    const pricing = calculateCheckoutPricing(
      [{ product_id: 12, quantity: 2 }],
      [
        {
          id: 12,
          name: "Product",
          price: new Decimal("1000.00"),
          discounts: [],
        },
      ],
      now,
    );

    expect(pricing.tax.toString()).toBe("320");
    expect(pricing.total.toString()).toBe("2320");
  });
});
