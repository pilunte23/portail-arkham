const menu = document.querySelector(".account-menu");
const avatar = menu.querySelector(".account-avatar");
let generation = 0;

export function notifyAccountChanged() {
  localStorage.setItem("portails-arkham-account-changed", `${Date.now()}-${Math.random()}`);
  window.dispatchEvent(new Event("portal-account-changed"));
}

async function updateMenu() {
  const current = ++generation;
  const error = menu.querySelector("[data-menu-error]");
  avatar.hidden = true;
  avatar.removeAttribute("src");
  error.hidden = true;
  menu.querySelector("[data-menu-guest]").hidden = false;
  for (const link of menu.querySelectorAll("[data-menu-user]")) link.hidden = true;
  try {
    const response = await fetch("/api/auth/get-session", { cache: "no-store" });
    if (!response.ok) throw new Error("Impossible de vérifier la connexion.");
    const session = await response.json();
    if (current !== generation) return;
    const user = session?.user;
    menu.querySelector("[data-menu-guest]").hidden = Boolean(user);
    for (const link of menu.querySelectorAll("[data-menu-user]")) link.hidden = !user;
    if (!user) return;
    const preferencesResponse = await fetch("/api/preferences", { cache: "no-store" });
    if (!preferencesResponse.ok) throw new Error("Impossible de charger les préférences du compte.");
    const preferences = await preferencesResponse.json();
    if (current !== generation || preferences.gravatarEnabled !== true) return;
    const normalizedEmail = user.email.trim().toLowerCase();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalizedEmail));
    if (current !== generation) return;
    const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
    avatar.onload = () => { if (current === generation) avatar.hidden = false; };
    avatar.onerror = () => {
      if (current !== generation) return;
      avatar.hidden = true;
      error.textContent = "Avatar Gravatar introuvable ou indisponible.";
      error.hidden = false;
    };
    avatar.src = `https://www.gravatar.com/avatar/${hash}?s=80&d=404`;
  } catch (reason) {
    if (current !== generation) return;
    error.textContent = reason.message;
    error.hidden = false;
  }
}

window.addEventListener("portal-account-changed", updateMenu);
window.addEventListener("storage", event => {
  if (event.key === "portails-arkham-account-changed" || event.key === null) updateMenu();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) updateMenu();
});
updateMenu();
