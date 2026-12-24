import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
if (!existsSync(".env"))
  writeFileSync(
    ".env",
    readFileSync(".env.example", "utf8").replace(/_SECRET=$/gm, (m, i, s) =>
      s.slice(0, i).split("\n").pop().startsWith("JWT_")
        ? m + randomBytes(48).toString("hex")
        : m,
    ),
    { flag: "wx", mode: 0o600 },
  );
