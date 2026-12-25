import mongoose from "mongoose";
import { parse } from "dotenv";
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { MongoMemoryServer } from "mongodb-memory-server-core";

const { MongoClient, BSON } = mongoose.mongo;
const source = new MongoClient(
  "mongodb://127.0.0.1:27018/localkart?directConnection=true",
);
let target,
  temporary,
  stage = "source snapshot";

async function snapshot(client, consistent) {
  const db = client.db("localkart");
  const collections = await db.listCollections().toArray();
  const data = [];
  const session = client.startSession({ snapshot: consistent });
  try {
    for (const { name, type, options } of collections.sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (type !== "collection" || Object.keys(options).length)
        throw Error("Unsupported collection");
      const col = db.collection(name);
      const indexes = (await col.indexes())
        .map((index) => {
          const spec = { ...index };
          delete spec.v;
          delete spec.ns;
          // Use the destination server's supported geospatial index format.
          delete spec["2dsphereIndexVersion"];
          return spec;
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      const rows = await col
        .find({}, { session, raw: true })
        .sort({ _id: 1 })
        .toArray();
      data.push({ name, indexes, rows });
    }
    return data;
  } finally {
    await session.endSession();
  }
}

try {
  const data = await snapshot(source, true);
  if (!data.some((c) => c.name === "users" && c.rows.length))
    throw Error("Empty source");
  const file = ".local/localkart-" + Date.now() + ".bson";
  writeFileSync(file, BSON.serialize({ data }), { flag: "wx", mode: 0o600 });
  const backup = BSON.deserialize(readFileSync(file), {
    promoteBuffers: true,
  }).data;
  if (!isDeepStrictEqual(backup, data)) throw Error("Backup mismatch");
  console.log(
    file,
    data.length,
    "collections",
    data.reduce((n, c) => n + c.rows.length, 0),
    "documents",
  );
  stage = "destination configuration";
  const resume = process.argv[2] === "--resume";
  if (process.argv[2] === "--apply" || resume) {
    const uri = parse(readFileSync(".env.atlas")).ATLAS_URI;
    const url = new URL(uri);
    if (
      url.protocol !== "mongodb+srv:" ||
      !url.hostname.endsWith(".mongodb.net") ||
      url.pathname !== "/localkart" ||
      url.hash ||
      !url.username ||
      !url.password ||
      [...url.searchParams.keys()].some(
        (k) => !["retryWrites", "w", "appName", "authSource"].includes(k),
      )
    )
      throw Error("Invalid destination");
    target = new MongoClient(uri, {
      tls: true,
      writeConcern: { w: "majority" },
    });
  } else {
    temporary = await MongoMemoryServer.create({
      binary: { downloadDir: process.cwd() + "/.local/bin" },
    });
    target = new MongoClient(temporary.getUri());
  }
  stage = "checking for an empty destination";
  const db = target.db("localkart");
  const existing = await snapshot(target, false);
  if (existing.length && !resume) throw Error("Occupied");
  for (const prior of existing) {
    stage = "validating partial copy of " + prior.name;
    const original = backup.find((c) => c.name === prior.name);
    if (
      !original ||
      !isDeepStrictEqual(prior.rows, original.rows) ||
      prior.indexes.some(
        (i) => !original.indexes.some((j) => isDeepStrictEqual(i, j)),
      )
    )
      throw Error("Conflicting destination");
  }
  for (const { name, rows, indexes } of backup) {
    stage = "copying " + name;
    const prior = existing.find((c) => c.name === name);
    const col = prior ? db.collection(name) : await db.createCollection(name);
    if (!prior && rows.length)
      await col.insertMany(
        rows.map((row) => BSON.deserialize(row, { promoteValues: false })),
      );
    const extra = indexes.filter(
      (index) =>
        index.name !== "_id_" &&
        !prior?.indexes.some((i) => i.name === index.name),
    );
    if (extra.length) await db.command({ createIndexes: name, indexes: extra });
  }
  stage = "comparing destination content and indexes";
  if (!isDeepStrictEqual(data, await snapshot(target, false)))
    throw Error("Mismatch");
  stage = "checking for concurrent local changes";
  if (!isDeepStrictEqual(data, await snapshot(source, true)))
    throw Error("Changed");
  console.log(temporary ? "Local rehearsal verified" : "Atlas copy verified");
} catch (error) {
  console.error(
    "Stopped during",
    stage,
    error.name,
    Number.isInteger(error.code) ? error.code : "",
  );
  process.exitCode = 1;
} finally {
  await Promise.all([source.close(), target?.close()]);
  await temporary?.stop();
}
