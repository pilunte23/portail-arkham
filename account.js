const $ = id => document.getElementById(id);
const resetToken = new URLSearchParams(location.search).get("token");
const linkError = new URLSearchParams(location.search).has("error");
let refreshGeneration = 0;
if (resetToken) history.replaceState(null, "", location.pathname + location.hash);
const status = (text, error = false) => {
  $("account-status").textContent = text;
  $("account-status").className = error ? "error" : "load-message";
};

async function request(path, body) {
  const response = await fetch(`/api/auth/${path}`, body ? {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  } : { cache: "no-store" });
  if (!response.ok) {
    if (response.status === 429) throw new Error("Trop de tentatives. Réessayez plus tard.");
    throw new Error("Opération impossible. Vérifiez vos informations et votre adresse e-mail confirmée.");
  }
  return response.json();
}

async function refresh() {
  const current = ++refreshGeneration;
  $("gravatar-enabled").disabled = true;
  const session = await request("get-session");
  if (current !== refreshGeneration) return;
  $("signed-in").hidden = !session?.user;
  $("signed-out").hidden = Boolean(session?.user);
  $("identifiants").hidden = !session?.user;
  if (session?.user) {
    $("account-user").textContent = `Connecté : ${session.user.name} (${session.user.email})`;
    const response = await fetch("/api/preferences", { cache: "no-store" });
    if (!response.ok) throw new Error("Impossible de charger les préférences.");
    const preferences = await response.json();
    if (current !== refreshGeneration) return;
    $("gravatar-enabled").checked = preferences.gravatarEnabled;
    $("gravatar-enabled").disabled = false;
  } else {
    $("gravatar-enabled").checked = false;
  }
  status(session?.user ? "Votre compte est connecté." : "Connectez-vous ou créez un compte.");
}

function form(id, action) {
  $(id).addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button");
    button.disabled = true;
    try { await action(Object.fromEntries(new FormData(form))); }
    catch (error) { status(error.message, true); }
    finally { button.disabled = false; }
  });
}

form("sign-up", async data => {
  await request("sign-up/email", { ...data, callbackURL: `${location.origin}/account.html` });
  status("Si cette adresse peut être inscrite, un e-mail de confirmation a été envoyé.");
});
form("sign-in", async data => {
  await request("sign-in/email", data);
  localStorage.setItem("portails-arkham-collection-changed", String(Date.now()));
  notifyAccountChanged();
  await refresh();
});
form("request-reset", async ({ email }) => {
  await request("request-password-reset", { email, redirectTo: `${location.origin}/account.html` });
  status("Si ce compte existe, un lien de réinitialisation a été envoyé.");
});
form("reset-password", async ({ password }) => {
  if (!resetToken) throw new Error("Lien de réinitialisation invalide.");
  await request("reset-password", { newPassword: password, token: resetToken });
  $("reset-password").hidden = true;
  await refresh();
  status("Mot de passe modifié. Vous pouvez vous connecter.");
});
$("sign-out").addEventListener("click", async () => {
  try {
    await request("sign-out", {});
    localStorage.setItem("portails-arkham-collection-changed", String(Date.now()));
    notifyAccountChanged();
    await refresh();
  }
  catch (error) { status(error.message, true); }
});

$("gravatar-enabled").addEventListener("change", async event => {
  const input = event.currentTarget;
  const enabled = input.checked;
  const current = refreshGeneration;
  input.disabled = true;
  try {
    const response = await fetch("/api/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gravatarEnabled: enabled }),
    });
    if (!response.ok) throw new Error("Impossible d'enregistrer la préférence Gravatar.");
    notifyAccountChanged();
    status(enabled ? "Gravatar activé." : "Gravatar désactivé.");
  } catch (error) {
    input.checked = !enabled;
    status(error.message, true);
  } finally {
    if (current === refreshGeneration) input.disabled = false;
  }
});

window.addEventListener("storage", event => {
  if (event.key === "portails-arkham-account-changed" || event.key === null) {
    refresh().catch(error => status(error.message, true));
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refresh().catch(error => status(error.message, true));
});

if (resetToken) $("reset-password").hidden = false;
refresh().then(() => {
  if (linkError) status("Lien expiré ou invalide.", true);
}).catch(error => status(`Service de comptes indisponible : ${error.message}`, true));
import { notifyAccountChanged } from "./account-menu.js?v=1";

