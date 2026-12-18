import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import nodemailer from "nodemailer";

const origin = new URL(process.env.PORTAL_ORIGIN).origin;
const development = process.env.PORTAL_DEVELOPMENT === "true";
if (!development && !origin.startsWith("https://")) throw new Error("PORTAL_ORIGIN doit utiliser HTTPS.");
const secretPath = "/data/session-secret";
if (!existsSync(secretPath)) writeFileSync(secretPath, randomBytes(48).toString("base64url"), { mode: 0o600, flag: "wx" });
const secret = readFileSync(secretPath, "utf8").trim();
if (secret.length < 32) throw new Error("Secret de session invalide.");
for (const name of ["SMTP_HOST", "SMTP_PORT", "SMTP_FROM"]) {
  if (!process.env[name]) throw new Error(`${name} est obligatoire.`);
}

const db = new DatabaseSync(process.env.DATABASE_PATH || "/data/portal.sqlite");
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
const mail = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT),
  secure: process.env.SMTP_SECURE === "true",
  requireTLS: !development && process.env.SMTP_SECURE !== "true",
  ...(process.env.SMTP_USER ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } } : {}),
});

function sendMail(to, subject, url) {
  mail.sendMail({ from: process.env.SMTP_FROM, to, subject, text: `${subject}\n\n${url}` })
    .catch(error => console.error("Échec de l'envoi d'un e-mail :", error.message));
}

const auth = betterAuth({
  baseURL: origin,
  secret,
  database: db,
  trustedOrigins: [origin],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => sendMail(user.email, "Réinitialiser votre mot de passe", url),
  },
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }) => sendMail(user.email, "Confirmer votre adresse e-mail", url),
  },
  advanced: {
    useSecureCookies: !development,
    ipAddress: { ipAddressHeaders: ["x-portal-client-ip"] },
  },
  rateLimit: { enabled: true, window: 60, max: 60 },
});
const { runMigrations } = await getMigrations(auth.options);
await runMigrations();
db.exec(`CREATE TABLE IF NOT EXISTS collection (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  revision INTEGER NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS user_preferences (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  gravatar_enabled INTEGER NOT NULL CHECK (gravatar_enabled IN (0, 1))
)`);

const handleAuth = toNodeHandler(auth);
const read = db.prepare("SELECT data, revision FROM collection WHERE user_id = ?");
const insert = db.prepare("INSERT INTO collection (user_id, data, revision) VALUES (?, ?, 1)");
const update = db.prepare("UPDATE collection SET data = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?");
const readPreferences = db.prepare("SELECT gravatar_enabled FROM user_preferences WHERE user_id = ?");
const writePreferences = db.prepare(`INSERT INTO user_preferences (user_id, gravatar_enabled) VALUES (?, ?)
  ON CONFLICT(user_id) DO UPDATE SET gravatar_enabled = excluded.gravatar_enabled`);

function reply(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}

async function readJsonWrite(req, res) {
  if (req.headers.origin !== origin || !req.headers["content-type"]?.startsWith("application/json")) {
    reply(res, 403, { error: "Requête non autorisée." });
    return null;
  }
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 65536) {
      reply(res, 413, { error: "Requête trop volumineuse." });
      return null;
    }
  }
  try { return { value: JSON.parse(text) }; }
  catch { reply(res, 400, { error: "JSON invalide." }); return null; }
}

async function handleCollection(req, res) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return reply(res, 401, { error: "Connectez-vous pour accéder à votre collection." });
  const user = session.user.id;
  if (req.method === "GET") {
    const row = read.get(user);
    return reply(res, 200, row ? { collection: JSON.parse(row.data), revision: row.revision } :
      { collection: { packs: [], secondCore: false }, revision: 0 });
  }
  if (req.method !== "PUT") return reply(res, 405, { error: "Méthode non autorisée." });
  const parsed = await readJsonWrite(req, res);
  if (!parsed) return;
  const body = parsed.value;
  const { collection, revision } = body || {};
  if (!collection || !Array.isArray(collection.packs) || collection.packs.length > 2000 ||
      !collection.packs.every(code => typeof code === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(code)) ||
      new Set(collection.packs).size !== collection.packs.length ||
      typeof collection.secondCore !== "boolean" || !Number.isSafeInteger(revision) || revision < 0) {
    return reply(res, 400, { error: "Collection invalide." });
  }
  const row = read.get(user);
  if ((row?.revision ?? 0) !== revision) return reply(res, 409, { error: "La collection a changé sur un autre appareil. Rechargez la page." });
  const data = JSON.stringify({ packs: collection.packs, secondCore: collection.secondCore });
  if (row) {
    if (update.run(data, user, revision).changes !== 1) return reply(res, 409, { error: "La collection a changé sur un autre appareil. Rechargez la page." });
  } else insert.run(user, data);
  reply(res, 200, { revision: revision + 1 });
}

async function handlePreferences(req, res) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return reply(res, 401, { error: "Connectez-vous pour accéder à vos préférences." });
  if (req.method === "GET") {
    const row = readPreferences.get(session.user.id);
    return reply(res, 200, { gravatarEnabled: row?.gravatar_enabled === 1 });
  }
  if (req.method !== "PUT") return reply(res, 405, { error: "Méthode non autorisée." });
  const parsed = await readJsonWrite(req, res);
  if (!parsed) return;
  if (typeof parsed.value?.gravatarEnabled !== "boolean") {
    return reply(res, 400, { error: "Préférences invalides." });
  }
  writePreferences.run(session.user.id, parsed.value.gravatarEnabled ? 1 : 0);
  return reply(res, 200, { gravatarEnabled: parsed.value.gravatarEnabled });
}

createServer((req, res) => {
  if (req.url.startsWith("/api/auth/")) return handleAuth(req, res);
  if (req.url === "/api/collection" || req.url === "/api/preferences") {
    const handler = req.url === "/api/collection" ? handleCollection : handlePreferences;
    handler(req, res).catch(error => {
      console.error("Erreur API :", error.message);
      if (!res.headersSent) reply(res, 500, { error: "Erreur du serveur." });
      else res.end();
    });
    return;
  }
  reply(res, 404, { error: "Route inconnue." });
}).listen(3000, "0.0.0.0", () => console.log("Serveur de comptes prêt."));
