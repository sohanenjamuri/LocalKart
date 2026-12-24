import { MongoMemoryServer } from "mongodb-memory-server-core";
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import mongoose from "mongoose";
const binary = { downloadDir: process.cwd() + "/.local/bin" };
const target = process.cwd() + "/.local/db-27018";
const old = process.cwd() + "/.local/db";
const marker = target + "/localkart-imported";
const port = 27018;
// Start an offline copy as a standalone server. Copy only application collections, never replica metadata.
async function importPrevious(destination) {
  const snapshot = process.cwd() + "/.local/previous-db-snapshot";
  if (!existsSync(snapshot))
    cpSync(old, snapshot, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  const source = await MongoMemoryServer.create({
    binary,
    instance: { port: 27019, dbPath: snapshot },
    portGeneration: false,
  });
  try {
    const connection = await mongoose
      .createConnection(source.getUri("localkart"))
      .asPromise();
    try {
      let count = 0;
      for (const { name } of await connection.db
        .listCollections({ type: "collection" })
        .toArray()) {
        if (name.startsWith("system.")) continue;
        const from = connection.db.collection(name),
          to = destination.collection(name);
        for await (const doc of from.find()) {
          await to.updateOne(
            { _id: doc._id },
            { $setOnInsert: doc },
            { upsert: true },
          );
          count++;
        }
        if ((await to.countDocuments()) !== (await from.countDocuments()))
          throw Error("Collection count mismatch: " + name);
      }
      if (!count) throw Error("No records found in previous database");
      console.log("Verified imported documents:", count);
    } finally {
      await connection.close();
    }
  } finally {
    await source.stop({ doCleanup: false });
  }
}
export async function localMongo() {
  const first = !existsSync(target + "/WiredTiger");
  mkdirSync(target, { recursive: true });
  const mongo = await MongoMemoryServer.create({
    binary,
    instance: { port, dbPath: target, replSet: "rs0" },
    portGeneration: false,
  });
  const uri = mongo.getUri("localkart");
  try {
    const client = await mongoose
      .createConnection(uri, { directConnection: true })
      .asPromise();
    try {
      const admin = client.db.admin();
      try {
        await admin.command({ replSetGetStatus: 1 });
      } catch (e) {
        if (e.code !== 94) throw e;
        await admin.command({
          replSetInitiate: {
            _id: "rs0",
            members: [{ _id: 0, host: "127.0.0.1:" + port }],
          },
        });
      }
      for (let i = 0; i < 100; i++) {
        if ((await admin.command({ hello: 1 })).isWritablePrimary) break;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      if (!existsSync(marker)) {
        if (existsSync(old + "/WiredTiger")) {
          if (
            !first &&
            !existsSync(process.cwd() + "/.local/previous-db-snapshot")
          )
            throw Error("Check existing target before importing.");
          await importPrevious(client.db);
        }
        writeFileSync(marker, "ready");
      }
    } finally {
      await client.close();
    }
    process.env.MONGODB_URI = uri + "?replicaSet=rs0";
    return mongo;
  } catch (e) {
    await mongo.stop({ doCleanup: false });
    throw e;
  }
}
