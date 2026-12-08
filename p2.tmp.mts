import { chromium } from "playwright-core";
import { CHROME } from "./tests/chrome.ts";
const b = await chromium.launch({ executablePath: CHROME });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
await p.goto("http://127.0.0.1:8479/top.html");
await p.waitForTimeout(3000);
await p.waitForTimeout(1500); const f = p.frames().find(x => x.url().includes("/office/web/docs/")); if(!f){console.log("no frame", p.frames().map(x=>x.url())); process.exit(1);}
await f.waitForSelector(".ProseMirror p", {timeout:20000}); await f.click(".ProseMirror p", { button: "right" });
await p.waitForTimeout(500);
console.log("menu:", await f.evaluate(() => !!document.getElementById("autora-pmenu")));
console.log("groups:", await f.evaluate(() => [...document.querySelectorAll("#autora-pmenu .pm-group")].map(g => g.dataset.group)));
await f.click("#autora-pmenu .pm-group[data-group=Page]").catch(e => console.log("clickErr", e.message.slice(0,80)));
await p.waitForTimeout(400);
console.log("zoomin after:", await f.evaluate(() => !!document.querySelector("#autora-pmenu [data-entry=zoomin]")));
await b.close();
