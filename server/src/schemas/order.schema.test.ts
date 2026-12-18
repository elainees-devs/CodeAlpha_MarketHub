import { CreateOrderSchema } from "./order.schema";

describe("CreateOrderSchema checkout validation", () => {
  const validCheckout = {
    shipping_address: "123 Market Street",
    phone: "+254700000000",
    customer_name: "Test Customer",
    customer_email: "customer@example.com",
    city: "Nairobi",
    cartItems: [{ product_id: 1, quantity: 2 }],
  };

  it("accepts checkout items without client-submitted prices", () => {
    const result = CreateOrderSchema.safeParse(validCheckout);

    expect(result.success).toBe(true);
  });

  it("requires product_id", () => {
    const result = CreateOrderSchema.safeParse({
      ...validCheckout,
      cartItems: [{ quantity: 1 }],
    });

    expect(result.success).toBe(false);
  });

  it("requires quantity to be an integer", () => {
    const result = CreateOrderSchema.safeParse({
      ...validCheckout,
      cartItems: [{ product_id: 1, quantity: 1.5 }],
    });

    expect(result.success).toBe(false);
  });
});
