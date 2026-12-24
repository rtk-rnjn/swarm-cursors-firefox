const MEDIA_ONLY_CSS = `
html body *:not(canvas):not(video):not(iframe):not(embed):not(object) { visibility: hidden !important; }
html body canvas, html body video, html body iframe, html body embed, html body object { visibility: visible !important; }
`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const firefoxMajor = Number(navigator.userAgent.match(/Firefox\/(\d+)/)?.[1]);
const supportsDocumentTargets = !firefoxMajor || firefoxMajor >= 153;

function injectionTarget(tabId, documentId, frameId) {
    if (documentId && supportsDocumentTargets) return {
        tabId,
        documentIds: [documentId]
    };
    if (Number.isInteger(frameId)) return {
        tabId,
        frameIds: [frameId]
    };
    return {
        tabId
    };
}

const chains = new Map();

function rebuild(tab, {
    auto = false,
    documentId,
    frameId
} = {}) {
    if (!tab || tab.id == null) return Promise.resolve();
    const last = chains.get(tab.id);
    const stopOnly = !auto && !!last && last.auto;
    const entry = {
        auto
    };
    entry.p = (last ? last.p : Promise.resolve()).then(() => run(tab, {
        auto,
        documentId,
        frameId,
        stopOnly
    })).catch(() => { });
    chains.set(tab.id, entry);
    entry.p.then(() => chains.get(tab.id) === entry && chains.delete(tab.id));
    return entry.p;
}

async function isShowing(tab) {
    try {
        return (await browser.tabs.get(tab.id)).active;
    } catch (_) {
        return false;
    }
}

async function run(tab, {
    auto,
    documentId,
    frameId,
    stopOnly
}) {
    const target = injectionTarget(tab.id, documentId, frameId);
    let hidden = false;
    try {
        const [probe] = await browser.scripting.executeScript({
            target,
            func: () => {
                const running = !!(window.__swarmRebuild && window.__swarmRebuild.app);
                let media = false;
                if (!running) {
                    for (const el of document.querySelectorAll("canvas, video, iframe, embed, object")) {
                        const r = el.getBoundingClientRect();
                        if (r.width > 8 && r.height > 8 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth) {
                            media = true;
                            break;
                        }
                    }
                }
                return {
                    running,
                    media
                };
            },
        });
        const {
            running,
            media
        } = probe.result || {};
        if ((auto && running) || (stopOnly && !running)) return;
        const mayShoot = !auto || (await browser.permissions.contains({
            origins: ["<all_urls>"]
        }));
        if (!running && media && mayShoot && (await isShowing(tab))) {
            try {
                await browser.scripting.insertCSS({
                    target,
                    css: MEDIA_ONLY_CSS
                });
                hidden = true;
                await sleep(90);
                if (!(await isShowing(tab))) throw new Error("tab no longer on screen");
                const shot = await browser.tabs.captureVisibleTab(tab.windowId, {
                    format: "png"
                });
                if (!(await isShowing(tab))) throw new Error("tab left the screen during capture");
                await browser.scripting.executeScript({
                    target,
                    func: (s) => {
                        window.__swarmShot = s;
                        window.__swarmHidden = true;
                    },
                    args: [shot],
                });
            } catch (_) {
                if (hidden) {
                    await browser.scripting.removeCSS({
                        target,
                        css: MEDIA_ONLY_CSS
                    }).catch(() => { });
                    hidden = false;
                }
            }
        }
        await browser.scripting.executeScript({
            target,
            files: ["swarm.js"]
        });
        if (hidden) {
            const [check] = await browser.scripting.executeScript({
                target,
                func: () => {
                    if (window.__swarmRebuild && window.__swarmRebuild.app) return true;
                    window.__swarmShot = null;
                    window.__swarmHidden = false;
                    return false;
                },
            });
            if (!(check && check.result)) await browser.scripting.removeCSS({
                target,
                css: MEDIA_ONLY_CSS
            }).catch(() => { });
        }
    } catch (err) {
        if (hidden) await browser.scripting.removeCSS({
            target,
            css: MEDIA_ONLY_CSS
        }).catch(() => { });
        if (auto) return;
        await browser.action.setBadgeBackgroundColor({
            tabId: tab.id,
            color: "#F24822"
        });
        await browser.action.setBadgeText({
            tabId: tab.id,
            text: "×"
        });
        await browser.action.setTitle({
            tabId: tab.id,
            title: "Swarm Rebuild can't run on this page"
        });
        setTimeout(() => {
            browser.action.setBadgeText({
                tabId: tab.id,
                text: ""
            });
            browser.action.setTitle({
                tabId: tab.id,
                title: "Swarm Rebuild (Alt+Shift+S)"
            });
        }, 2500);
    }
}

browser.action.onClicked.addListener((tab) => rebuild(tab));

browser.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg && msg.type === "swarm:unhide" && sender.tab) {
        const target = injectionTarget(sender.tab.id, sender.documentId, sender.frameId);
        browser.scripting
            .removeCSS({
                target,
                css: MEDIA_ONLY_CSS
            })
            .catch(() => { })
            .then(() => reply(true));
        return true;
    }

    const top = sender.frameType ? sender.frameType === "outermost_frame" : sender.frameId === 0;
    if (msg && msg.type === "swarm:autoplay" && sender.tab && top) {
        browser.storage.local.get("autoplay").then(({
            autoplay = "off"
        }) => {
            if (autoplay !== "off") rebuild(sender.tab, {
                auto: true,
                documentId: sender.documentId,
                frameId: sender.frameId
            });
        });
    }
});

const AUTOPLAY_ID = "autoplay";
let syncing = Promise.resolve();

function syncAutoplay() {
    syncing = syncing.then(async () => {
        try {
            const {
                autoplay = "off"
            } = await browser.storage.local.get("autoplay");
            const {
                origins = []
            } = await browser.permissions.getAll();
            const broad = (o) => o === "<all_urls>" || /^(\*|https?):\/\/\*\//.test(o);
            const web = (o) => o === "<all_urls>" || /^(\*|https?):\/\//.test(o);

            const allowed = origins.filter((o) => web(o) && !(autoplay === "sites" && broad(o)));
            const matches = autoplay === "off" ? [] : [...new Set(allowed.map((o) => (o === "<all_urls>" ? "*://*/*" : o)))];
            await browser.scripting.unregisterContentScripts({
                ids: [AUTOPLAY_ID]
            }).catch(() => { });
            if (matches.length)
                await browser.scripting.registerContentScripts([{
                    id: AUTOPLAY_ID,
                    js: ["autoplay.js"],
                    matches,
                    runAt: "document_idle"
                }]);
        } catch (err) {
            console.warn("[swarm-rebuild] autoplay sync failed", err);
        }
    });
    return syncing;
}

browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.autoplay) syncAutoplay();
});
browser.permissions.onAdded.addListener(() => syncAutoplay());
browser.permissions.onRemoved.addListener(() => syncAutoplay());
browser.runtime.onInstalled.addListener(() => syncAutoplay());
browser.runtime.onStartup.addListener(() => syncAutoplay());
