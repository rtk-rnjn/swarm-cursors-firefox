const ALL = ["<all_urls>"];
const $ = s => document.querySelector(s);
const radios = [...document.querySelectorAll('input[name="mode"]')];
let current = "off";
const patternsFor = host => /^[\d.]+$|^localhost$/.test(host) ? [`*://${host}/*`] : [`*://${host}/*`, `*://*.${host}/*`];
function parseHost(text) {
    const t = text.trim();
    if (!t) return null;
    try {
        const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(t) ? t : `https://${t}`);
        if (!/^https?:$/.test(u.protocol) || !u.hostname || u.hostname.includes("*")) return null;
        if (!u.hostname.includes(".") && u.hostname !== "localhost") return null;
        return u.hostname.replace(/^www\./, "");
    } catch (_) {
        return null;
    }
}
async function grantedSites() {
    const { origins = [] } = await browser.permissions.getAll();
    const sites = new Map;
    for (const o of origins) {
        const m = o.match(/^(?:\*|https?):\/\/(?:\*\.)?([^/*]+)\/\*$/);
        if (m) sites.set(m[1], [...sites.get(m[1]) || [], o]);
    }
    return new Map([...sites].sort(([a], [b]) => a.localeCompare(b)));
}
async function revoke(origins) {
    for (const o of origins) {
        try {
            await browser.permissions.remove({ origins: [o] });
        } catch (_) { }
    }
    const { origins: left = [] } = await browser.permissions.getAll();
    return !origins.some(o => left.includes(o));
}
const say = text => $("#status").textContent = text;
async function render() {
    ({ autoplay: current = "off" } = await browser.storage.local.get("autoplay"));
    for (const r of radios) r.checked = r.value === current;
    $("#sites").hidden = current !== "sites";
    const list = $("#list");
    list.textContent = "";
    const sites = await grantedSites();
    if (!sites.size) {
        const li = document.createElement("li");
        li.className = "empty";
        li.textContent = "No sites yet.";
        list.append(li);
    }
    for (const [host, origins] of sites) {
        const li = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = host;
        const rm = document.createElement("button");
        rm.type = "button";
        rm.textContent = "Remove";
        rm.addEventListener("click", async () => {
            say(await revoke(origins) ? `Removed ${host}.` : `Your browser kept access to ${host}. You can change it in the extension settings.`);
            render();
        });
        li.append(name, rm);
        list.append(li);
    }
}
async function setMode(mode) {
    try {
        if (mode === "all" && !await browser.permissions.request({ origins: ALL })) {
            say("Permission wasn't granted, so nothing changed.");
            return;
        }
        if (mode === "sites") await revoke(ALL);
        const revoked = mode !== "off" || await revoke((await browser.permissions.getAll()).origins || []);
        await browser.storage.local.set({ autoplay: mode });
        say(mode === "off" ? revoked ? "The swarm only plays when you click it. Site access removed." : "The swarm only plays when you click it. Your browser kept some site access; you can change it in the extension settings." : mode === "all" ? "The swarm will play on every page you open." : "Add the sites you want the swarm to play on.");
    } finally {
        render();
    }
}
for (const r of radios) r.addEventListener("change", () => r.checked && setMode(r.value));
$("#add").addEventListener("submit", async e => {
    e.preventDefault();
    const host = parseHost($("#host").value);
    if (!host) {
        say("Enter a site like example.com.");
        return;
    }
    const ok = await browser.permissions.request({ origins: patternsFor(host) });
    if (!ok) {
        say(`Permission wasn't granted for ${host}.`);
        return;
    }
    $("#host").value = "";
    if (current !== "sites") await browser.storage.local.set({ autoplay: "sites" });
    say(`The swarm will play on ${host}.`);
    render();
});
render();
