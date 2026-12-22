import { prisma } from "../../src/utils";
import { orderService } from "../../src/services/order.service";

const databaseUrl = process.env.DATABASE_URL ?? "";
const runPgConcurrency =
  process.env.RUN_PG_CONCURRENCY_TESTS === "true" &&
  databaseUrl.startsWith("postgres");

const describePg = runPgConcurrency ? describe : describe.skip;

describePg("PostgreSQL checkout concurrency", () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const fixtureIdBase = 1_000_000_000 + (Date.now() % 1_000_000_000);
  const emailA = `stock-race-a-${suffix}@example.test`;
  const emailB = `stock-race-b-${suffix}@example.test`;
  const userAId = fixtureIdBase;
  const userBId = fixtureIdBase + 1;
  const categoryId = fixtureIdBase + 2;
  const productId = fixtureIdBase + 3;
  const secondProductId = fixtureIdBase + 4;

  const checkout = (
    userId: number,
    email: string,
    key: string,
    cartItems: { product_id: number; quantity: number }[],
  ) =>
    orderService.placeOrder({
      user_id: userId,
      checkout_idempotency_key: key,
      shipping_address: "Nairobi",
      phone: "0712345678",
      customer_name: `Race ${userId}`,
      customer_email: email,
      city: "Nairobi",
      payment_method: "MPESA",
      cartItems,
    });

  beforeAll(async () => {
    await Promise.all([
      prisma.users.create({
        data: {
          id: userAId,
          name: "Race User A",
          email: emailA,
          password_hash: "hash",
        },
      }),
      prisma.users.create({
        data: {
          id: userBId,
          name: "Race User B",
          email: emailB,
          password_hash: "hash",
        },
      }),
      prisma.categories.create({
        data: { id: categoryId, name: `stock-race-${suffix}` },
      }),
    ]);

    await Promise.all([
      prisma.products.create({
        data: {
          id: productId,
          name: `stock-race-product-${suffix}`,
          price: 100,
          stock: 1,
          category_id: categoryId,
        },
      }),
      prisma.products.create({
        data: {
          id: secondProductId,
          name: `stock-race-product-2-${suffix}`,
          price: 50,
          stock: 0,
          category_id: categoryId,
        },
      }),
    ]);
  });

  beforeEach(async () => {
    await prisma.orders.deleteMany({
      where: { user_id: { in: [userAId, userBId] } },
    });
    await prisma.products.update({
      where: { id: productId },
      data: { stock: 1 },
    });
    await prisma.products.update({
      where: { id: secondProductId },
      data: { stock: 0 },
    });
  });

  afterAll(async () => {
    await prisma.orders.deleteMany({
      where: { user_id: { in: [userAId, userBId] } },
    });
    await prisma.products.deleteMany({
      where: { id: { in: [productId, secondProductId] } },
    });
    await prisma.categories.deleteMany({ where: { id: categoryId } });
    await prisma.users.deleteMany({
      where: { id: { in: [userAId, userBId] } },
    });
    await prisma.$disconnect();
  });

  it("allows only one checkout to claim the final stock unit", async () => {
    const results = await Promise.allSettled([
      checkout(userAId, emailA, `final-stock-a-${suffix}`, [
        { product_id: productId, quantity: 1 },
      ]),
      checkout(userBId, emailB, `final-stock-b-${suffix}`, [
        { product_id: productId, quantity: 1 },
      ]),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason?.message).toContain(
      "Insufficient stock",
    );

    const [product, orders] = await Promise.all([
      prisma.products.findUniqueOrThrow({ where: { id: productId } }),
      prisma.orders.findMany({
        where: { user_id: { in: [userAId, userBId] } },
        include: { order_items: true },
      }),
    ]);

    expect(product.stock).toBe(0);
    expect(orders).toHaveLength(1);
    expect(orders[0].order_items).toHaveLength(1);
    expect(orders[0].order_items[0]).toMatchObject({
      product_id: productId,
      quantity: 1,
    });
  });

  it("aggregates duplicate product lines before concurrent stock allocation", async () => {
    await prisma.products.update({
      where: { id: productId },
      data: { stock: 3 },
    });

    const duplicateLines = [
      { product_id: productId, quantity: 1 },
      { product_id: productId, quantity: 1 },
    ];
    const results = await Promise.allSettled([
      checkout(userAId, emailA, `duplicate-lines-a-${suffix}`, duplicateLines),
      checkout(userBId, emailB, `duplicate-lines-b-${suffix}`, duplicateLines),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);

    const orders = await prisma.orders.findMany({
      where: { user_id: { in: [userAId, userBId] } },
      include: { order_items: true },
    });
    const product = await prisma.products.findUniqueOrThrow({
      where: { id: productId },
    });

    expect(product.stock).toBe(1);
    expect(orders).toHaveLength(1);
    expect(orders[0].order_items).toHaveLength(1);
    expect(orders[0].order_items[0]).toMatchObject({
      product_id: productId,
      quantity: 2,
    });
  });

  it("rolls back stock decrements when a later product allocation fails", async () => {
    const cartItems = [
      { product_id: productId, quantity: 1 },
      { product_id: secondProductId, quantity: 1 },
    ];
    const results = await Promise.allSettled([
      checkout(userAId, emailA, `rollback-a-${suffix}`, cartItems),
      checkout(userBId, emailB, `rollback-b-${suffix}`, cartItems),
    ]);

    expect(results.filter((result) => result.status === "rejected")).toHaveLength(2);

    const products = await prisma.products.findMany({
      where: { id: { in: [productId, secondProductId] } },
      orderBy: { id: "asc" },
    });
    const orders = await prisma.orders.count({
      where: { user_id: { in: [userAId, userBId] } },
    });

    expect(products.find((product) => product.id === productId)?.stock).toBe(1);
    expect(products.find((product) => product.id === secondProductId)?.stock).toBe(0);
    expect(orders).toBe(0);
  });
});
