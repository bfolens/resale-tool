const $ = (id) => document.getElementById(id);
chrome.storage.local.get(["appUrl", "token"]).then(({ appUrl, token }) => {
  $("appUrl").value = appUrl || "http://localhost:3000";
  $("token").value = token || "";
});
$("save").addEventListener("click", async () => {
  await chrome.storage.local.set({ appUrl: $("appUrl").value.trim(), token: $("token").value.trim() });
  $("status").textContent = "Saved.";
});
