import assert from "node:assert/strict";

import {
  connect,
  connectWorker,
  launch,
  sleep,
  targets,
  waitFor,
} from "./cdp.mjs";
import { blockedPageUrl } from "./schedule.js";

const ORIGINAL = "https://example.com/some/page?q=1#frag";
const ALWAYS = { startHour: 0, endHour: 24, days: [0, 1, 2, 3, 4, 5, 6] };

const close = await launch(process.argv[2]);

try {
  const { ext, extBase } = await connectWorker();
  const setCfg = (cfg) =>
    ext.evaluate(`chrome.storage.sync.set(${JSON.stringify(cfg)})`);
  const openTab = (url, active = true) =>
    ext.evaluate(
      `chrome.tabs.create(${JSON.stringify({ url, active })}).then(t => t.id)`,
    );
  const tabUrl = (id) =>
    ext.evaluate(`chrome.tabs.get(${id}).then(t => t.url)`);
  const landsOn = (id, url, what, timeout) =>
    waitFor(what, async () => (await tabUrl(id)) === url, timeout);

  await setCfg({ sites: [], ...ALWAYS });
  const tab = await openTab(ORIGINAL);
  await landsOn(tab, ORIGINAL, "example.com to load");

  await setCfg({ sites: ["example.com"] });
  const swept = await waitFor("tab to be swept", async () => {
    const u = await tabUrl(tab);
    return u?.startsWith(extBase) && u;
  });
  console.log("swept tab url:", swept);
  assert.equal(
    new URL(swept).searchParams.get("url"),
    ORIGINAL,
    "blocked tab keeps the original URL",
  );

  const page = await connect(
    (
      await waitFor("blocked page target", async () =>
        (await targets()).find((t) =>
          t.url.startsWith(extBase + "blocked.html"),
        ),
      )
    ).webSocketDebuggerUrl,
  );
  await waitFor(
    "link to render",
    async () =>
      (await page.evaluate(`document.querySelector("a")?.href`)) === ORIGINAL,
  );

  await setCfg({ sites: [] });
  await landsOn(tab, ORIGINAL, "tab to return once unblocked");
  await waitFor(
    "the returned tab to show the site, not the browser error",
    async () => (await page.evaluate("location.href")) === ORIGINAL,
    5000,
  );
  page.close();
  console.log("ok - swept tab returns once unblocked");

  const reopened = await openTab(swept);
  await landsOn(reopened, ORIGINAL, "reopened blocked tab to return");
  console.log("ok - blocked tab reopened from a saved group returns");

  const hiddenUrl = "https://example.com/hidden";
  const hidden = await openTab(hiddenUrl, false);
  await landsOn(hidden, hiddenUrl, "background tab to load");
  await setCfg({ sites: ["example.com"] });
  await waitFor("background tab to be swept", async () =>
    (await tabUrl(hidden))?.startsWith(extBase),
  );
  await setCfg({ sites: [] });
  await sleep(3000);
  assert.ok(
    (await tabUrl(hidden)).startsWith(extBase),
    "background tab waits until it is viewed",
  );
  await ext.evaluate(
    `chrome.tabs.update(${hidden}, { active: true }).then(() => true)`,
  );
  await landsOn(hidden, hiddenUrl, "background tab to return when viewed");
  console.log("ok - background tab returns when viewed, not before");

  const legacyUrl = "https://example.com/legacy";
  const legacy = await openTab(legacyUrl);
  await landsOn(legacy, legacyUrl, "legacy tab to load");
  await ext.evaluate(
    `chrome.tabs.update(${legacy}, { url: ${JSON.stringify(extBase + "blocked.html")} }).then(() => true)`,
  );
  await setCfg({ days: [] });
  await landsOn(
    legacy,
    legacyUrl,
    "bare blocked tab to step back once off the clock",
  );
  console.log(
    "ok - tab swept by the old version steps back once off the clock",
  );

  const freshUrl = "https://example.com/fresh";
  await setCfg({ sites: ["example.com"], ...ALWAYS });
  await waitFor("block rules", () =>
    ext.evaluate(
      `chrome.declarativeNetRequest.getDynamicRules().then(r => r.length > 0)`,
    ),
  );
  const fresh = await openTab(freshUrl);
  await landsOn(
    fresh,
    blockedPageUrl(extBase + "blocked.html", freshUrl),
    "new visit to land on the blocked page",
    5000,
  );
  console.log(
    "ok - a new visit during a block lands on the blocked page, not the browser error",
  );

  const savedUpper = "https://example.com/saved-uppercase";
  await setCfg({ sites: ["Example.com"], ...ALWAYS });
  await waitFor("block rules", () =>
    ext.evaluate(
      `chrome.declarativeNetRequest.getDynamicRules().then(r => r.length > 0)`,
    ),
  );
  const upper = await openTab(savedUpper);
  await landsOn(
    upper,
    blockedPageUrl(extBase + "blocked.html", savedUpper),
    "a site saved as Example.com to block",
    5000,
  );
  await sleep(3000);
  assert.equal(
    await tabUrl(upper),
    blockedPageUrl(extBase + "blocked.html", savedUpper),
    "the blocked page does not send the tab back",
  );
  console.log("ok - a site saved with capitals still blocks");

  const ruleCount = () =>
    ext.evaluate(
      `chrome.declarativeNetRequest.getDynamicRules().then(r => r.length)`,
    );
  await setCfg({ days: [] });
  await waitFor("rules cleared", async () => (await ruleCount()) === 0);
  await ext.evaluate(`Promise.all([
		chrome.storage.sync.set({ days: ${JSON.stringify(ALWAYS.days)} }),
		chrome.storage.sync.set({ sites: ["example.com", "example.org"] }),
	]).then(() => true)`);
  await sleep(2000);
  assert.equal(
    await ruleCount(),
    2,
    "rules match the last settings after overlapping syncs",
  );
  assert.deepEqual(ext.errors, [], "background script threw nothing");
  console.log(
    "ok - overlapping syncs leave one consistent rule set and no errors",
  );

  const pageAt = async (url) =>
    connect(
      (
        await waitFor(`a page at ${url}`, async () =>
          (await targets()).find((t) => t.type === "page" && t.url === url),
        )
      ).webSocketDebuggerUrl,
    );
  const blockedAt = (url) => blockedPageUrl(extBase + "blocked.html", url);

  await setCfg({ days: [] });
  await waitFor("rules cleared", async () => (await ruleCount()) === 0);
  const purgedUrl = "https://example.com/purged";
  const purged = await openTab(purgedUrl);
  await landsOn(purged, purgedUrl, "a tab to load before the purge");
  const purgedPage = await pageAt(purgedUrl);
  await purgedPage.send("Network.setCookie", {
    name: "workblock",
    value: "kept",
    url: "https://example.com/",
    expires: Math.floor(Date.now() / 1000) + 3600,
  });
  await ext.evaluate(`(() => {
		globalThis.evictionSteps = [];
		const update = chrome.tabs.update.bind(chrome.tabs);
		const remove = chrome.browsingData.remove.bind(chrome.browsingData);
		chrome.tabs.update = (id, props) => {
			if (id === ${purged}) evictionSteps.push("sweep");
			return update(id, props);
		};
		chrome.browsingData.remove = (...args) => {
			evictionSteps.push("purge");
			return remove(...args).then(() => evictionSteps.push("purged"));
		};
		return true;
	})()`);
  await setCfg({ sites: ["example.com"], ...ALWAYS });
  await landsOn(purged, blockedAt(purgedUrl), "the open tab to be swept", 5000);
  await waitFor("service workers to be removed", async () =>
    (await ext.evaluate("evictionSteps")).includes("purged"),
  );
  assert.deepEqual(
    (await ext.evaluate("evictionSteps")).slice(0, 2),
    ["sweep", "purge"],
    "the sweep runs before service workers are removed",
  );
  console.log("ok - the sweep runs before service workers are removed");

  const blockedPage = await pageAt(blockedAt(purgedUrl));
  const { cookies } = await blockedPage.send("Network.getCookies", {
    urls: ["https://example.com/"],
  });
  assert.ok(
    cookies.some((c) => c.name === "workblock" && c.value === "kept"),
    "cookies on a blocked site stay",
  );
  console.log("ok - cookies on a blocked site stay");

  await waitFor(
    "the host and the end time on the blocked page",
    async () =>
      (await blockedPage.evaluate(
        `document.getElementById("time").textContent`,
      )) === "24:00",
  );
  assert.deepEqual(
    await blockedPage.evaluate(
      `[document.getElementById("host").textContent, document.getElementById("time").textContent]`,
    ),
    ["example.com", "24:00"],
    "the blocked page names the site and the time the block ends",
  );
  blockedPage.close();
  purgedPage.close();
  console.log(
    "ok - the blocked page names the site and the time the block ends",
  );

  assert.equal(
    await ext.evaluate(`chrome.action.getBadgeText({})`),
    "ON",
    "the badge reads ON during a block",
  );
  console.log("ok - the badge reads ON during a block");

  for (const subUrl of [
    "https://www.example.com/sub",
    "https://deep.www.example.com/sub",
  ]) {
    const sub = await openTab(subUrl);
    await landsOn(
      sub,
      blockedAt(subUrl),
      `${new URL(subUrl).hostname} to be blocked`,
      5000,
    );
  }
  console.log("ok - a subdomain of a blocked site is blocked");

  const unlistedUrl = "https://example.org/";
  const unlisted = await openTab(unlistedUrl);
  await landsOn(unlisted, unlistedUrl, "example.org to load", 5000);
  await sleep(2000);
  assert.equal(
    await tabUrl(unlisted),
    unlistedUrl,
    "a site that is not listed still loads during a block",
  );
  console.log("ok - a site that is not listed still loads during a block");

  const host = await pageAt(unlistedUrl);
  await host.evaluate(`new Promise((done) => {
		const frame = document.createElement("iframe");
		frame.src = "https://example.com/embedded";
		frame.onload = () => done(true);
		document.body.append(frame);
	})`);
  const frameTarget = await waitFor("the embedded frame target", async () =>
    (await targets()).find(
      (t) => t.type === "iframe" && t.url === "https://example.com/embedded",
    ),
  );
  const frame = await connect(frameTarget.webSocketDebuggerUrl);
  assert.deepEqual(
    await frame.evaluate(`[location.href, document.title]`),
    ["https://example.com/embedded", "Example Domain"],
    "an embedded frame of a blocked site still loads",
  );
  frame.close();
  host.close();
  assert.equal(await tabUrl(unlisted), unlistedUrl);
  console.log("ok - an embedded frame of a blocked site still loads");

  const popupUrl = extBase + "options.html";
  const popupTab = await openTab(popupUrl);
  const popup = await pageAt(popupUrl);
  const statusAfter = async (cfg, want) => {
    await setCfg(cfg);
    await popup.evaluate("globalThis.stale = true");
    await popup.send("Page.reload");
    await waitFor(`the popup status to read ${want}`, async () =>
      popup.evaluate(
        `!globalThis.stale && document.getElementById("status")?.textContent === ${JSON.stringify(want)}`,
      ),
    );
    return popup.evaluate(`document.getElementById("status").textContent`);
  };
  assert.equal(
    await statusAfter(
      { sites: ["example.com"], ...ALWAYS },
      "Blocking now, until 24:00",
    ),
    "Blocking now, until 24:00",
    "Blocking now, until the end hour",
  );
  console.log(
    "ok - during the window the status says Blocking now, until 24:00",
  );

  const hour = await popup.evaluate("new Date().getHours()");
  const elsewhere =
    hour < 23 ? { startHour: 23, endHour: 24 } : { startHour: 0, endHour: 1 };
  assert.equal(
    await statusAfter(
      { ...ALWAYS, ...elsewhere },
      "Off the clock. Nothing blocked.",
    ),
    "Off the clock. Nothing blocked.",
    "Off the clock. Nothing blocked.",
  );
  console.log(
    "ok - off the clock the status says Off the clock. Nothing blocked.",
  );

  assert.equal(
    await statusAfter(
      { sites: ["example.com"], ...ALWAYS, days: [] },
      "Inactive: add sites and days.",
    ),
    "Inactive: add sites and days.",
    "Inactive: add sites and days.",
  );
  console.log(
    "ok - with no days the status says Inactive: add sites and days.",
  );

  const typed = [
    "https://www.Example.com/some/path",
    "# a comment",
    "",
    "  news.ycombinator.com/item  ",
  ].join("\n");
  await popup.evaluate(`(() => {
		document.getElementById("sites").value = ${JSON.stringify(typed)};
		document.getElementById("save").click();
		return true;
	})()`);
  await waitFor(
    "save to store the sites",
    async () =>
      (await ext.evaluate(`chrome.storage.sync.get("sites")`)).sites.length ===
      2,
  );
  assert.deepEqual(
    (await ext.evaluate(`chrome.storage.sync.get("sites")`)).sites,
    ["example.com", "news.ycombinator.com"],
    "save keeps only the domain and drops comments and blank lines",
  );
  console.log(
    "ok - save keeps only the domain and drops comments and blank lines",
  );

  const before = await ext.evaluate(`chrome.storage.sync.get(null)`);
  const refusal = await popup.evaluate(`(() => {
		document.getElementById("startHour").value = "10";
		document.getElementById("endHour").value = "10";
		document.getElementById("save").click();
		return document.getElementById("endHour").validationMessage;
	})()`);
  await sleep(1000);
  assert.ok(refusal, "the end hour field explains the refusal");
  assert.deepEqual(
    await ext.evaluate(`chrome.storage.sync.get(null)`),
    before,
    "the popup refuses an end hour that is not after the start",
  );
  popup.close();
  await ext.evaluate(`chrome.tabs.remove(${popupTab}).then(() => true)`);
  console.log("ok - the popup refuses an end hour that is not after the start");

  const safariUrl = "https://example.com/safari";
  const safariTab = await openTab(safariUrl);
  await setCfg({ days: [] });
  await waitFor("rules cleared", async () => (await ruleCount()) === 0);
  await landsOn(
    safariTab,
    safariUrl,
    "a tab to load before the browsingData-less block",
  );
  assert.equal(
    await ext.evaluate(`delete chrome.browsingData, "browsingData" in chrome`),
    false,
    "browsingData can be removed to mimic Safari",
  );
  await setCfg({ sites: ["example.com"], ...ALWAYS });
  await waitFor(
    "a browser without browsingData, like Safari, to show the badge",
    async () => (await ext.evaluate(`chrome.action.getBadgeText({})`)) === "ON",
    5000,
  );
  await waitFor(
    "a browser without browsingData, like Safari, to sweep the tab",
    async () => (await tabUrl(safariTab))?.startsWith(extBase),
    5000,
  );
  assert.deepEqual(
    ext.errors,
    [],
    "a browser without browsingData, like Safari, blocks without throwing",
  );
  console.log(
    "ok - a browser without browsingData, like Safari, still blocks, sweeps and shows the badge",
  );

  const staleUrl = "https://example.com/stale";
  const blockedStale = blockedPageUrl(extBase + "blocked.html", staleUrl);
  await setCfg({ days: [] });
  await waitFor("rules cleared", async () => (await ruleCount()) === 0);
  const stale = await openTab(staleUrl);
  await landsOn(
    stale,
    staleUrl,
    "a tab to load before Safari reports its old address",
  );
  await ext.evaluate(`(() => {
		const update = chrome.tabs.update.bind(chrome.tabs);
		globalThis.sendsToBlockedPage = 0;
		chrome.tabs.update = (id, props) => {
			if (id === ${stale} && props.url?.startsWith(${JSON.stringify(extBase)})) sendsToBlockedPage++;
			return update(id, props);
		};
		return true;
	})()`);
  const reportOldAddress = () =>
    ext.evaluate(`chrome.tabs.get(${stale}).then((tab) => {
			for (let i = 0; i < 3; i++) chrome.tabs.onUpdated.dispatch(${stale}, { url: ${JSON.stringify(staleUrl)} }, { ...tab, url: ${JSON.stringify(staleUrl)} });
			return true;
		})`);
  await setCfg({ ...ALWAYS });
  await reportOldAddress();
  await landsOn(
    stale,
    blockedStale,
    "the swept tab to reach the blocked page",
    5000,
  );
  await reportOldAddress();
  await sleep(3000);
  await reportOldAddress();
  await sleep(1000);
  assert.equal(
    await tabUrl(stale),
    blockedStale,
    "the tab stays on the blocked page",
  );
  assert.equal(
    await ext.evaluate("sendsToBlockedPage"),
    1,
    "a tab Safari still reports at its old address is not sent to the blocked page again, which loops Safari",
  );
  console.log(
    "ok - a tab Safari still reports at its old address is sent to the blocked page once, so Safari does not loop",
  );

  console.log("ok - e2e passed");
} finally {
  await close();
}
