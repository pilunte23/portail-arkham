import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const origin = process.env.TEST_ORIGIN;
const server = process.env.TEST_SERVER;
const mail = process.env.TEST_MAIL;
if (!origin || !server || !mail) throw new Error("TEST_ORIGIN, TEST_SERVER et TEST_MAIL sont requis.");

async function call(path, { method = "GET", body, cookie, requestOrigin = origin, redirect = "follow" } = {}) {
  const headers = { Origin: requestOrigin };
  if (body) headers["Content-Type"] = "application/json";
  if (cookie) headers.Cookie = cookie;
  return fetch(`${server}${path}`, { method, headers, body: body && JSON.stringify(body), redirect });
}

async function messageFor(email, subject) {
  for (let i = 0; i < 50; i++) {
    const list = await (await fetch(`${mail}/api/v1/messages`)).json();
    const item = list.messages.find(message => message.Subject === subject &&
      message.To.some(recipient => recipient.Address === email));
    if (item) return (await (await fetch(`${mail}/api/v1/message/${item.ID}`)).json()).Text;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("E-mail de test non reçu.");
}

async function register(email, password) {
  const response = await call("/api/auth/sign-up/email", {
    method: "POST", body: { name: "Test", email, password },
  });
  assert.equal(response.status, 200);
  const text = await messageFor(email, "Confirmer votre adresse e-mail");
  const link = text.match(/https?:\/\/\S+\/api\/auth\/verify-email\?\S+/)?.[0];
  assert.ok(link);
  const url = new URL(link);
  assert.ok((await call(url.pathname + url.search, { redirect: "manual" })).status < 400);
}

async function login(email, password) {
  const response = await call("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
  assert.equal(response.status, 200);
  return response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
}

test("comptes isolés, sauvegarde concurrente et récupération", async () => {
  const first = `${randomUUID()}@example.invalid`, second = `${randomUUID()}@example.invalid`;
  const password = "test-password-12345";
  await register(first, password);
  await register(second, password);
  const cookie = await login(first, password);
  const otherCookie = await login(second, password);
  assert.equal((await call("/api/collection")).status, 401);
  assert.equal((await call("/api/preferences")).status, 401);
  assert.deepEqual(await (await call("/api/preferences", { cookie })).json(), { gravatarEnabled: false });
  assert.equal((await call("/api/preferences", {
    method: "PUT", cookie, requestOrigin: "https://example.invalid", body: { gravatarEnabled: true },
  })).status, 403);
  assert.equal((await call("/api/preferences", {
    method: "PUT", cookie, body: { gravatarEnabled: "true" },
  })).status, 400);
  assert.equal((await call("/api/preferences", {
    method: "PUT", cookie, body: { gravatarEnabled: true },
  })).status, 200);
  assert.deepEqual(await (await call("/api/preferences", { cookie })).json(), { gravatarEnabled: true });
  assert.deepEqual(await (await call("/api/preferences", { cookie: otherCookie })).json(), { gravatarEnabled: false });
  assert.equal((await call("/api/preferences", {
    method: "PUT", cookie, body: { gravatarEnabled: false },
  })).status, 200);
  assert.deepEqual(await (await call("/api/preferences", { cookie })).json(), { gravatarEnabled: false });
  assert.deepEqual((await (await call("/api/collection", { cookie })).json()).collection.packs, []);
  const saved = await call("/api/collection", {
    method: "PUT", cookie, body: { collection: { packs: ["core_2026"], secondCore: false }, revision: 0 },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual((await (await call("/api/collection", { cookie: otherCookie })).json()).collection.packs, []);
  assert.deepEqual((await (await call("/api/collection", { cookie })).json()).collection.packs, ["core_2026"]);
  const stale = await call("/api/collection", {
    method: "PUT", cookie, body: { collection: { packs: [], secondCore: false }, revision: 0 },
  });
  assert.equal(stale.status, 409);
  const csrf = await call("/api/collection", {
    method: "PUT", cookie, requestOrigin: "https://example.invalid",
    body: { collection: { packs: [], secondCore: false }, revision: 1 },
  });
  assert.equal(csrf.status, 403);
  assert.equal((await call("/api/auth/request-password-reset", {
    method: "POST", body: { email: first, redirectTo: `${origin}/account.html` },
  })).status, 200);
  const text = await messageFor(first, "Réinitialiser votre mot de passe");
  const link = text.match(/https?:\/\/\S+\/api\/auth\/reset-password\/\S+/)?.[0];
  assert.ok(link);
  const url = new URL(link);
  const redirect = await call(url.pathname + url.search, { redirect: "manual" });
  const token = new URL(redirect.headers.get("location"), origin).searchParams.get("token");
  assert.ok(token);
  assert.equal((await call("/api/auth/reset-password", {
    method: "POST", body: { token, newPassword: "new-test-password-12345" },
  })).status, 200);
  assert.equal((await call("/api/collection", { cookie })).status, 401);
  assert.equal((await call("/api/collection", { cookie: await login(first, "new-test-password-12345") })).status, 200);
});
