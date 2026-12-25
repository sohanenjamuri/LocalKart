import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
process.env.MONITOR_TOKEN = randomBytes(32).toString("hex");
Object.assign(process.env, { NODE_ENV: "test", SMTP_HOST: "", REDIS_URL: "" });
const { createApp } = await import("../src/app.js");
const { digest } = await import("../src/mail.js");
const { User } = await import("../src/models.js");
test("LocalKart authentication and account lifecycle", async (t) => {
  const mongo = await MongoMemoryServer.create({
    binary: { downloadDir: process.cwd() + "/../.local/bin" },
  });
  t.after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });
  await mongoose.connect(mongo.getUri());
  await User.init();
  const api = request(createApp());
  const path = "/api/v1/";
  await t.test(
    "rejects untrusted writes and protects API responses",
    async () => {
      await api
        .post(path + "auth/login")
        .set("Origin", "https://outside.invalid")
        .send({})
        .expect(403);
      await api.get(path + "monitor").expect(401);
      await api
        .get(path + "monitor")
        .set("Authorization", "Bearer bogus")
        .expect(401);
      const report = await api
        .get(path + "monitor")
        .set("Authorization", "Bearer " + process.env.MONITOR_TOKEN)
        .expect(503);
      assert.equal(report.body.mongo, true);
      assert.equal(report.body.redis, false);
      assert.equal(report.body.cloudinary, false);
      assert.equal(report.body.failed, 0);
      assert.equal(report.body.overdue, 0);
      assert.ok(!report.text.includes(process.env.MONITOR_TOKEN!));
      const result = await api.get(path + "health").expect(200);
      assert.equal(result.headers["x-powered-by"], undefined);
      assert.equal(result.headers["cache-control"], "no-store");
      assert.equal(result.headers["x-content-type-options"], "nosniff");
      assert.equal(result.headers["access-control-allow-credentials"], "true");
    },
  );
  const post = (p: string) => api.post(path + "auth/" + p);
  const data = {
    email: "test@example.test",
    password: randomBytes(14).toString("hex"),
    name: "Local Tester",
  };
  const link = async (type: string) =>
    (
      await readFile(
        "../.local/mail/" + digest(data.email) + "-" + type + ".txt",
        "utf8",
      )
    ).split("#")[1];
  await t.test(
    "rejects admin signup, short passwords and anonymous access",
    async () => {
      await post("register")
        .send({ ...data, role: "admin" })
        .expect(400);
      await post("register")
        .send({ ...data, password: "x" })
        .expect(400);
      await api.get(path + "auth/me").expect(401);
    },
  );
  const r = await post("register").send(data).expect(201);
  const bearer = "Bearer " + r.body.accessToken;
  const cookie = r.headers["set-cookie"][0].split(";")[0];
  await t.test("enforces roles and profile ownership", async () => {
    assert.match(r.headers["set-cookie"][0], /HttpOnly/);
    assert.equal(r.body.user.password, undefined);
    await api
      .get(path + "admin/dashboard")
      .set("Authorization", bearer)
      .expect(403);
    await api
      .get(path + "customer/dashboard")
      .set("Authorization", bearer)
      .expect(200);
    await api
      .patch(path + "users/profile")
      .set("Authorization", bearer)
      .send({ name: "Changed", role: "admin" })
      .expect(400);
    await post("login")
      .send({ ...data, password: "incorrect123" })
      .expect(401);
  });
  await t.test("consumes verification only once", async () => {
    const token = await link("verify");
    await post("verify-email").send({ token }).expect(200);
    await post("verify-email").send({ token }).expect(400);
  });
  await t.test("rotates cookies and revokes access at logout", async () => {
    const result = await post("refresh").set("Cookie", cookie).expect(200);
    await post("refresh").set("Cookie", cookie).expect(401);
    await post("logout")
      .set("Cookie", result.headers["set-cookie"][0].split(";")[0])
      .expect(200);
    await api
      .get(path + "auth/me")
      .set("Authorization", bearer)
      .expect(401);
  });
  await t.test(
    "resets credentials and invalidates existing sessions",
    async () => {
      const result = await post("login").send(data).expect(200);
      await post("forgot-password").send({ email: data.email }).expect(200);
      const token = await link("reset");
      await post("reset-password")
        .send({ token, password: data.password + "2" })
        .expect(200);
      await api
        .get(path + "auth/me")
        .set("Authorization", "Bearer " + result.body.accessToken)
        .expect(401);
      await post("login").send(data).expect(401);
    },
  );
  await t.test(
    "administrators can suspend customers and revoke sessions",
    async () => {
      const login = { ...data, password: data.password + "2" };
      const customer = await post("login").send(login).expect(200);
      const original = await User.findOne({ email: data.email })
        .select("+password")
        .orFail();
      const email = "admin@example.test";
      await User.create({
        email,
        name: "Admin",
        role: "admin",
        password: original.password,
      });
      const admin = await post("login")
        .send({ ...login, email })
        .expect(200);
      await api
        .patch(path + "users/" + original.id + "/suspension")
        .set("Authorization", "Bearer " + admin.body.accessToken)
        .send({ suspended: true })
        .expect(200);
      await api
        .get(path + "auth/me")
        .set("Authorization", "Bearer " + customer.body.accessToken)
        .expect(401);
      await post("login").send(login).expect(401);
    },
  );
});
