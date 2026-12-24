import {
  Router,
  type RequestHandler,
  type Response,
  type Request,
} from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { randomBytes, createHmac } from "node:crypto";
import { env, production } from "./config.js";
import { User, Session } from "./models.js";
import { sendLink, digest } from "./mail.js";
import { rateLimit } from "express-rate-limit";
export const auth = Router();
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const name = z.string().trim().min(2).max(60);
export const password = z
  .string()
  .min(10)
  .refine((v) => Buffer.byteLength(v) <= 72, "Use at most 72 bytes");
const credentials = z.object({ email, password });
const token = z.string().regex(/^[a-f0-9]{64}$/);
const cookies = {
  httpOnly: true,
  secure: production,
  sameSite: "lax" as const,
  domain: env.COOKIE_DOMAIN || undefined,
  path: "/api/v1/auth",
};
const refreshHash = (value: string) =>
  createHmac("sha256", env.JWT_REFRESH_SECRET).update(value).digest("hex");
const refreshValue = (req: Request) =>
  refreshHash(String(req.cookies.refresh ?? ""));
const unauthorized = () =>
  Object.assign(Error("Please sign in again."), { status: 401 });
const publicUser = (user: InstanceType<typeof User>) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  verified: user.verified,
});
const limit = rateLimit({
  windowMs: 900000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts. Try again in 15 minutes." },
});
async function issue(
  res: Response,
  user: InstanceType<typeof User>,
  previous?: string,
) {
  const raw = randomBytes(48).toString("hex");
  const hash = refreshHash(raw);
  const session = previous
    ? await Session.findOneAndUpdate(
        { hash: previous, user: user._id, expires: { $gt: new Date() } },
        { hash },
        { returnDocument: "after" },
      )
    : await Session.create({
        hash,
        user: user._id,
        expires: new Date(Date.now() + env.JWT_REFRESH_EXPIRY * 1000),
      });
  if (!session) throw unauthorized();
  res.cookie("refresh", raw, { ...cookies, expires: session.expires });
  res.json({
    user: publicUser(user),
    accessToken: jwt.sign(
      { sub: user.id, sid: session.id, v: user.version },
      env.JWT_ACCESS_SECRET,
      { expiresIn: env.JWT_ACCESS_EXPIRY },
    ),
  });
}
export async function authenticate(token: string) {
  let decoded;
  try {
    decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ["HS256"],
    });
  } catch {
    throw unauthorized();
  }
  if (typeof decoded === "string" || !decoded.sub) throw unauthorized();
  const user = await User.findOne({
    _id: decoded.sub,
    version: decoded.v,
    suspended: false,
  });
  if (
    !user ||
    !(await Session.exists({
      _id: decoded.sid,
      user: user._id,
      expires: { $gt: new Date() },
    }))
  )
    throw unauthorized();
  return user;
}
export const protect: RequestHandler = async (req, res, next) => {
  res.locals.user = await authenticate(
    req.get("authorization")?.replace(/^Bearer /, "") || "",
  );
  next();
};
export const role =
  (required: string): RequestHandler =>
  (_req, res, next) => {
    if (res.locals.user.role !== required)
      return next(Object.assign(Error("Access denied."), { status: 403 }));
    next();
  };
auth.post("/register", limit, async (req, res) => {
  const data = credentials
    .extend({ name, role: z.enum(["customer", "vendor"]).default("customer") })
    .strict()
    .parse(req.body);
  const user = await User.create({
    ...data,
    password: await bcrypt.hash(data.password, 12),
  });
  await sendLink(user.email, "verify");
  res.status(201);
  await issue(res, user);
});
const dummy = bcrypt.hashSync(randomBytes(20).toString("hex"), 12);
auth.post("/login", limit, async (req, res) => {
  const input = credentials.parse(req.body);
  const user = await User.findOne({ email: input.email }).select("+password");
  if (
    !(await bcrypt.compare(input.password, user?.password ?? dummy)) ||
    !user ||
    user.suspended
  )
    return res.status(401).json({ message: "Invalid email or password." });
  await issue(res, user);
});
auth.post("/refresh", async (req, res) => {
  const old = refreshValue(req);
  const session = await Session.findOne({ hash: old });
  const user =
    session && (await User.findOne({ _id: session.user, suspended: false }));
  if (!user) throw unauthorized();
  await issue(res, user, old);
});
auth.post("/logout", async (req, res) => {
  await Session.deleteOne({ hash: refreshValue(req) });
  res.clearCookie("refresh", cookies).json({ ok: true });
});
auth.get("/me", protect, (_req, res) => res.json(publicUser(res.locals.user)));
auth.post("/resend", protect, limit, async (_req, res) => {
  await sendLink(res.locals.user.email, "verify");
  res.json({ ok: true });
});
auth.post("/forgot-password", limit, async (req, res) => {
  await sendLink(email.parse(req.body?.email), "reset");
  res.json({ ok: true });
});
auth.post("/verify-email", limit, async (req, res) => {
  const result = await User.updateOne(
    {
      verifyHash: digest(token.parse(req.body?.token)),
      verifyUntil: { $gt: new Date() },
    },
    { verified: true, $unset: { verifyHash: 1, verifyUntil: 1 } },
  );
  if (!result.matchedCount)
    return res
      .status(400)
      .json({ message: "Invalid or expired verification link." });
  res.json({ ok: true });
});
auth.post("/reset-password", limit, async (req, res) => {
  const data = z.object({ token, password }).parse(req.body);
  const user = await User.findOneAndUpdate(
    { resetHash: digest(data.token), resetUntil: { $gt: new Date() } },
    {
      password: await bcrypt.hash(data.password, 12),
      $unset: { resetHash: 1, resetUntil: 1 },
      $inc: { version: 1 },
    },
  );
  if (!user)
    return res.status(400).json({ message: "Invalid or expired reset link." });
  await Session.deleteMany({ user: user._id });
  res.clearCookie("refresh", cookies).json({ ok: true });
});
export const profiles = Router();
profiles.use(protect);
profiles.get("/profile", (_req, res) => res.json(publicUser(res.locals.user)));
profiles.patch("/profile", async (req, res) => {
  const data = z.object({ name }).strict().parse(req.body);
  const user = await User.findByIdAndUpdate(res.locals.user.id, data, {
    returnDocument: "after",
  });
  if (!user) throw unauthorized();
  res.json(publicUser(user));
});
profiles.patch("/:id/suspension", role("admin"), async (req, res) => {
  const suspended = z.boolean().parse(req.body?.suspended);
  const user = await User.findOneAndUpdate(
    {
      _id: z
        .string()
        .regex(/^[\da-f]{24}$/)
        .parse(req.params.id),
      role: { $ne: "admin" },
    },
    { suspended, $inc: { version: 1 } },
  );
  if (!user) return res.sendStatus(404);
  await Session.deleteMany({ user: user._id });
  res.json({ ok: true });
});
export { publicUser };
