const $ = (id) => document.getElementById(id);
chrome.storage.local.get(["appUrl", "token"]).then(({ appUrl, token }) => {
  $("appUrl").value = appUrl || "http://localhost:3000";
  $("token").value = token || "";
});
$("save").addEventListener("click", async () => {
  await chrome.storage.local.set({ appUrl: $("appUrl").value.trim(), token: $("token").value.trim() });
  $("status").textContent = "Saved.";
  $("status").style.color = "#1a7f37";
});
$("test").addEventListener("click", async () => {
  await chrome.storage.local.set({ appUrl: $("appUrl").value.trim(), token: $("token").value.trim() });
  const r = await chrome.runtime.sendMessage({ type: "ping" });
  $("status").textContent = r?.ok ? "Connected to the app." : `Not connected: ${r?.error}`;
  $("status").style.color = r?.ok ? "#1a7f37" : "#d1242f";
});
