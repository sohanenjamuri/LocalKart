export function checkHosted(env: NodeJS.ProcessEnv) {
  const missing = [
    "CLOUDINARY_CLOUD_NAME",
    "CLOUDINARY_API_KEY",
    "CLOUDINARY_API_SECRET",
    ...(env.HOSTED_PROFILE === "limited" ? [] : ["SMTP_HOST", "SMTP_FROM"]),
    "MONITOR_TOKEN",
  ].filter((k) => !env[k]?.trim());
  if (missing.length)
    throw Error("Missing hosted settings: " + missing.join(", "));
  if (
    (env.MONITOR_TOKEN?.length ?? 0) < 32 ||
    [env.JWT_ACCESS_SECRET, env.JWT_REFRESH_SECRET].includes(env.MONITOR_TOKEN)
  )
    throw Error("Use a distinct MONITOR_TOKEN of at least 32 characters");
  let uri: URL;
  try {
    uri = new URL(env.MONGODB_URI || "");
  } catch {
    throw Error("Invalid Atlas connection string");
  }
  if (
    uri.protocol !== "mongodb+srv:" ||
    !uri.hostname.endsWith(".mongodb.net") ||
    !/^\/[a-zA-Z0-9_-]+$/.test(uri.pathname) ||
    ["/admin", "/local", "/config", "/test"].includes(uri.pathname) ||
    uri.hash
  )
    throw Error(
      "Set MONGODB_URI to an Atlas SRV connection with an explicit application database",
    );
  for (const [key, value] of uri.searchParams) {
    if (
      (/^(tls|ssl)$/i.test(key) && value !== "true") ||
      (/^tls(insecure|allowinvalidcertificates|allowinvalidhostnames)$/i.test(
        key,
      ) &&
        value !== "false")
    )
      throw Error("Atlas requires verified TLS");
  }
  if (
    (env.REDIS_URL || env.HOSTED_PROFILE !== "limited") &&
    !env.REDIS_URL?.startsWith("rediss://")
  )
    throw Error("Hosted Redis requires rediss://");
}
