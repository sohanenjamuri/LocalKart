import { operations } from "./operations.js";
import { audit } from "./operationsModels.js";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { monitoring, mongoReady } from "./monitoring.js";
import { market } from "./market.js";
import { shopping } from "./shopping.js";
import { dashboard } from "./dashboard.js";
import { commerce, webhook } from "./checkout.js";
import { ZodError } from "zod";
import { env, emailDisabled } from "./config.js";
import { gatewayMode } from "./gateway.js";
import { auth, profiles, role, protect, publicUser } from "./auth.js";
export function createApp(redisReady = () => false) {
  const app = express();
  app.disable("x-powered-by");
  if (env.TRUST_PROXY_HOPS) app.set("trust proxy", env.TRUST_PROXY_HOPS);
  app.use(helmet());
  monitoring(app, redisReady);
  app.get("/api/v1/features", (_req, res) => {
    res
      .set("Cache-Control", "no-store")
      .json({
        payments: gatewayMode,
        email: emailDisabled ? false : env.EMAIL_TEST_RECIPIENT ? "test" : true,
      });
  });
  if (gatewayMode === "disabled") {
    app.use(["/api/v1/checkout", "/api/v1/payments"], (req, res, next) => {
      if (
        req.baseUrl.toLowerCase() === "/api/v1/checkout" &&
        req.path === "/quote"
      )
        return next();
      res.status(503).json({ message: "Payments are currently unavailable." });
    });
  }
  if (emailDisabled) {
    app.use(
      [
        "/api/v1/auth/resend",
        "/api/v1/auth/forgot-password",
        "/api/v1/users/email",
      ],
      (_req, res) => {
        res
          .status(503)
          .json({ message: "Email delivery is currently unavailable." });
      },
    );
  }
  app.post(
    "/api/v1/payments/webhook",
    express.raw({ type: "application/json", limit: "256kb" }),
    webhook,
  );
  app.use(
    cors({ origin: env.CLIENT_URL, credentials: true }),
    cookieParser(),
    express.json({ limit: "32kb" }),
  );
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      req.method !== "GET" &&
      req.headers.origin &&
      req.headers.origin !== env.CLIENT_URL
    )
      return res.sendStatus(403);
    next();
  });
  app.get("/api/v1/health", async (_req, res) => {
    const mongo = await mongoReady();
    res
      .status(mongo && (!env.REDIS_URL || redisReady()) ? 200 : 503)
      .json({ mongo, redis: env.REDIS_URL ? redisReady() : "disabled" });
  });
  app.use("/api/v1", (req, res, next) => {
    const path = req.originalUrl.split("?")[0];
    if (req.method !== "GET")
      res.once("finish", () => {
        const u = res.locals.user;
        if (
          u?.role === "admin" &&
          res.statusCode < 300 &&
          /^\/api\/v1\/(admin|users|categories|products|vendors|orders)\//.test(
            path,
          )
        )
          void audit(u.id, req.method, path).catch(() =>
            console.error("Admin audit write failed"),
          );
      });
    next();
  });
  app.use("/api/v1", operations);
  app.use("/api/v1/auth", auth);
  app.use("/api/v1/users", profiles);
  for (const r of ["customer", "vendor", "admin"])
    app.get("/api/v1/" + r + "/dashboard", protect, role(r), (_req, res) =>
      res.json(publicUser(res.locals.user)),
    );
  app.use("/api/v1", market);
  app.use("/api/v1", shopping);
  app.use("/api/v1", commerce);
  app.use("/api/v1", dashboard);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const errors: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ZodError)
      return res.status(400).json({
        message: "Please check your details.",
        fields: err.flatten().fieldErrors,
      });
    if (err.code === 11000)
      return res.status(409).json({
        message: err.keyPattern?.email
          ? "Email already registered."
          : "That SKU, store or category already exists.",
      });
    const status = err.status || 500;
    if (status >= 500) console.error(err.name, err.code);
    res.status(status).json({
      message:
        status >= 500
          ? "Service unavailable. Please try again."
          : status === 400
            ? "Invalid request."
            : err.message,
    });
  };
  app.use(errors);
  return app;
}
