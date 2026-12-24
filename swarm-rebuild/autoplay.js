(() => {
    let sent = false;
    const go = () => {
        if (sent || document.readyState !== "complete" || document.prerendering || document.visibilityState !== "visible") return;
        sent = true;
        browser.runtime.sendMessage({
            type: "swarm:autoplay"
        }).catch(() => { });
    };
    addEventListener("load", go);
    document.addEventListener("visibilitychange", go);
    document.addEventListener("prerenderingchange", go);
    go();
})();
