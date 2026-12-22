import request from "supertest";
import app from "../../src/app/app";

describe("Daraja readiness routes", () => {
  it("returns a controlled API health response", async () => {
    const response = await request(app).get("/api/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, status: "healthy" });
  });

  it("registers the M-Pesa callback at the canonical route", async () => {
    const response = await request(app)
      .post("/api/payments/callback/mpesa")
      .send({ malformed: true });

    expect(response.status).toBe(400);
  });

  it("does not expose the incorrect callback route", async () => {
    const response = await request(app)
      .post("/api/mpesa/callback")
      .send({ malformed: true });

    expect(response.status).not.toBe(200);
  });
});
