import {
  Router,
  type RequestHandler,
  type Response,
  type Request,
} from "express";
import { z } from "zod";
import sharp from "sharp";
import {
  avatarLink,
  uploadImage,
  destroyImage,
  enabled as cloudEnabled,
} from "./cloud.js";
import { raw } from "express";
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
  phone: user.phone,
  gender: user.gender,
  priceAlerts: user.priceAlerts,
  dark: user.dark,
  language: user.language,
  emailUpdates: user.emailUpdates,
  pendingEmail: user.pendingEmail,
});
const limit = rateLimit({
  windowMs: 900000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts. Try again in 15 minutes." },
});
const accountLimit = rateLimit({
  windowMs: 900000,
  limit: 8,
  keyGenerator: (_req, res) => res.locals.user.id,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many account changes. Try again in 15 minutes." },
});
const verificationLimit = rateLimit({
  windowMs: 900000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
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
        device: res.req.get("user-agent")?.slice(0, 180),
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
export async function authenticate(
  token: string,
  locals?: Record<string, unknown>,
) {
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
  if (locals) locals.sid = decoded.sid;
  return user;
}
export const protect: RequestHandler = async (req, res, next) => {
  res.locals.user = await authenticate(
    req.get("authorization")?.replace(/^Bearer /, "") || "",
    res.locals,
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
auth.post("/verify-email", verificationLimit, async (req, res) => {
  const change = await User.findOneAndUpdate(
    {
      verifyHash: digest(token.parse(req.body?.token)),
      verifyUntil: { $gt: new Date() },
      pendingEmail: { $type: "string" },
      suspended: false,
    },
    [
      { $set: { email: "$pendingEmail", verified: true } },
      {
        $unset: [
          "pendingEmail",
          "resetHash",
          "resetUntil",
          "verifyHash",
          "verifyUntil",
        ],
      },
    ],
    { updatePipeline: true },
  );
  if (change) return res.json({ ok: true });
  const result = await User.updateOne(
    {
      verifyHash: digest(token.parse(req.body?.token)),
      verifyUntil: { $gt: new Date() },
      pendingEmail: { $exists: false },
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
      $unset: {
        resetHash: 1,
        resetUntil: 1,
        pendingEmail: 1,
        verifyHash: 1,
        verifyUntil: 1,
      },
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
profiles.patch("/appearance", async (req, res) => {
  const patch = z
    .object({
      dark: z.boolean().optional(),
      language: z.enum(["en", "hi", "te"]).optional(),
    })
    .strict()
    .parse(req.body);
  const user = await User.findByIdAndUpdate(res.locals.user.id, patch, {
    returnDocument: "after",
  }).orFail();
  res.json(publicUser(user));
});
profiles.patch("/profile", async (req, res) => {
  const data = z
    .object({
      name,
      phone: z
        .union([z.literal(""), z.string().regex(/^\+?[0-9]{7,15}$/)])
        .optional(),
      gender: z
        .enum(["", "Female", "Male", "Non-binary", "Prefer not to say"])
        .optional(),
      dark: z.boolean().optional(),
      priceAlerts: z.boolean().optional(),
      language: z.enum(["en", "hi", "te"]).optional(),
      emailUpdates: z.boolean().optional(),
    })
    .strict()
    .parse(req.body);
  const user = await User.findByIdAndUpdate(res.locals.user.id, data, {
    returnDocument: "after",
  });
  if (!user) throw unauthorized();
  res.json(publicUser(user));
});
profiles.get("/avatar", async (_, res) => {
  const u = await User.findById(res.locals.user.id).select(
    "+avatar +avatarCloudId",
  );
  res.json({
    avatar: u?.avatarCloudId
      ? avatarLink(u.avatarCloudId)
      : u?.avatar
        ? "data:image/webp;base64," + u.avatar.toString("base64")
        : "",
  });
});
profiles.put(
  "/avatar",
  raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "3mb" }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body)) return res.sendStatus(415);
    const image = sharp(req.body, { limitInputPixels: 16000000 });
    const meta = await image.metadata().catch(() => null);
    if (!meta || !["png", "jpeg", "webp"].includes(meta.format))
      return res.sendStatus(415);
    const avatar = await image.rotate().resize(256, 256).webp().toBuffer();
    if (cloudEnabled) {
      const { publicId } = await uploadImage(avatar, "avatars", true);
      const old = await User.findByIdAndUpdate(
        res.locals.user.id,
        { $set: { avatarCloudId: publicId }, $unset: { avatar: 1 } },
        { returnDocument: "before" },
      )
        .select("+avatarCloudId")
        .orFail()
        .catch(async (e) => {
          await destroyImage(publicId, true);
          throw e;
        });
      if (old.avatarCloudId) await destroyImage(old.avatarCloudId, true);
      return res.json({ avatar: avatarLink(publicId) });
    }
    await User.updateOne(
      { _id: res.locals.user.id },
      { avatar, $unset: { avatarCloudId: 1 } },
    );
    res.json({ avatar: "data:image/webp;base64," + avatar.toString("base64") });
  },
);
profiles.delete("/avatar", async (_, res) => {
  const old = await User.findByIdAndUpdate(
    res.locals.user.id,
    { $unset: { avatar: 1, avatarCloudId: 1 } },
    { returnDocument: "before" },
  ).select("+avatarCloudId");
  if (old?.avatarCloudId) await destroyImage(old.avatarCloudId, true);
  res.json({ avatar: "" });
});
profiles.get("/sessions", async (_, res) => {
  const rows = await Session.find({
    user: res.locals.user.id,
    expires: { $gt: new Date() },
  })
    .select("device started expires")
    .sort("-started");
  res.json(
    rows.map((s) => ({ ...s.toObject(), current: s.id === res.locals.sid })),
  );
});
profiles.delete("/sessions/:id", async (req, res) => {
  const id = z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .parse(req.params.id);
  if (id === res.locals.sid)
    return res.status(409).json({ message: "Use Sign out for this session." });
  await Session.deleteOne({ _id: id, user: res.locals.user.id });
  res.json({ ok: true });
});
profiles.post(["/password", "/email"], accountLimit, async (req, res) => {
  const user = await User.findById(res.locals.user.id)
    .select("+password")
    .orFail();
  if (!(await bcrypt.compare(password.parse(req.body.current), user.password)))
    return res.status(403).json({ message: "Incorrect current password." });
  if (req.path === "/email") {
    const next = email.parse(req.body.email);
    if (await User.exists({ email: next }))
      return res.status(409).json({ message: "Email unavailable." });
    await sendLink(user.email, "verify", next, user.version);
    return res.json({ ok: true });
  }
  const value = password.parse(req.body.password);
  if (value === req.body.current)
    return res.status(400).json({ message: "Choose a different password." });
  const updated = await User.findOneAndUpdate(
    { _id: user.id, version: user.version },
    {
      $set: { password: await bcrypt.hash(value, 12) },
      $inc: { version: 1 },
      $unset: {
        resetHash: 1,
        resetUntil: 1,
        pendingEmail: 1,
        verifyHash: 1,
        verifyUntil: 1,
      },
    },
    { returnDocument: "after" },
  );
  if (!updated) throw unauthorized();
  await Session.deleteMany({ user: user.id });
  await issue(res, updated);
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
