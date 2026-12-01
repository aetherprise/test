import fs from "node:fs";
import { execSync } from "node:child_process";

const API_KEY = process.env.API_KEY;
const UNIVERSE_ID = process.env.UNIVERSE_ID;
const PLACE_ID = process.env.PLACE_ID;

const BUCKETS = [
  [24 * 3600, 85341708577368],
  [10 * 3600, 133982799195574],
  [6 * 3600, 127532442689687],
  [3 * 3600, 79087656593370],
  [2 * 3600, 98918817592593],
  [1 * 3600, 99646876775967],
  [45 * 60, 76104622830538],
  [30 * 60, 87619222753515],
  [15 * 60, 97230822640374],
  [10 * 60, 107045989948448],
  [5 * 60, 102119533504681],
];

const NOW_ICON = 94061750704224;

if (!API_KEY || !UNIVERSE_ID || !PLACE_ID) {
  console.error("Missing API_KEY, UNIVERSE_ID, or PLACE_ID.");
  process.exit(1);
}

async function roblox(url, options = {}) {
  const resp = await fetch(url, {
    ...options,
    headers: {
      "x-api-key": API_KEY,
      ...(options.headers || {}),
    },
  });

  const text = await resp.text();

  if (!resp.ok) {
    throw new Error(`${resp.status} ${url}: ${text}`);
  }

  return text ? JSON.parse(text) : {};
}

async function fetchEvents() {
  const data = await roblox(
    `https://apis.roblox.com/virtual-events/v3/universes/${UNIVERSE_ID}/game-events?fields=id,startTime,endTime&pageSize=100`
  );

  return (data.gameEvents || [])
    .map((ev) => ({
      start: Date.parse(ev.startTime),
      end: Date.parse(ev.endTime),
    }))
    .filter((ev) => !isNaN(ev.start) && !isNaN(ev.end));
}

async function readCurrentIcon() {
  const data = await roblox(
    `https://apis.roblox.com/assets/v1/assets/${PLACE_ID}?readMask=icon`
  );

  const m =
    typeof data.icon === "string"
      ? data.icon.match(/assets\/(\d+)/)
      : null;

  return m ? Number(m[1]) : null;
}

async function applyIcon(assetId) {
  const boundary =
    "robloxicon" + Math.random().toString(36).slice(2);

  const body = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="request"',
    "Content-Type: application/json",
    "",
    JSON.stringify({
      assetId: PLACE_ID,
      icon: `assets/${assetId}`,
    }),
    `--${boundary}--`,
    "",
  ].join("\r\n");

  const data = await roblox(
    `https://apis.roblox.com/assets/v1/assets/${PLACE_ID}?updateMask=icon`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": `multipart/form-data; boundary=${boundary}`,
      },
      body,
    }
  );

  console.log("PATCH response:");
  console.log(JSON.stringify(data, null, 2));

  const state = data.moderationResult?.moderationState;

  console.log(
    state
      ? `Icon ${assetId} submitted; moderation: ${state}`
      : `Icon set to ${assetId}`
  );
}

function findRelevantEvent(events, now) {
  let active;
  let upcoming;

  for (const ev of events) {
    if (now >= ev.start && now <= ev.end) {
      if (!active || ev.start < active.start) {
        active = ev;
      }
    } else if (ev.start > now) {
      if (!upcoming || ev.start < upcoming.start) {
        upcoming = ev;
      }
    }
  }

  return active || upcoming || null;
}

function loadDefaultIcon() {
  try {
    return JSON.parse(
      fs.readFileSync("default-icon.json", "utf8")
    ).assetId;
  } catch {
    return null;
  }
}

function saveDefaultIcon(assetId) {
  fs.writeFileSync(
    "default-icon.json",
    JSON.stringify({ assetId }, null, 2) + "\n"
  );

  try {
    execSync(
      'git config user.name "github-actions[bot]"'
    );
    execSync(
      'git config user.email "41898282+github-actions[bot]@users.noreply.github.com"'
    );
    execSync("git add default-icon.json");
    execSync('git commit -m "chore: remember default icon"');
    execSync("git push");

    console.log(`Remembered default icon: ${assetId}`);
  } catch (e) {
    console.error(
      "Could not commit default-icon.json:",
      e.message
    );
  }
}

const events = await fetchEvents();
const now = Date.now();
const ev = findRelevantEvent(events, now);

let target;

if (!ev) {
  target = loadDefaultIcon();

  if (!target) {
    const current = await readCurrentIcon();

    if (current) {
      saveDefaultIcon(current);
      target = current;
    }
  }
} else if (now >= ev.start && now <= ev.end) {
  target = NOW_ICON;
} else {
  const remaining = (ev.start - now) / 1000;

  if (remaining > BUCKETS[0][0]) {
    target = loadDefaultIcon();

    if (!target) {
      const current = await readCurrentIcon();

      if (
        current &&
        !BUCKETS.some(([, id]) => id === current) &&
        current !== NOW_ICON
      ) {
        saveDefaultIcon(current);
        target = current;
      }
    }
  } else {
    for (let i = BUCKETS.length - 1; i >= 0; i--) {
      if (remaining <= BUCKETS[i][0]) {
        target = BUCKETS[i][1];
        break;
      }
    }
  }
}

if (!target) {
  console.log("No target icon determined; nothing to do.");
} else if (target === loadDefaultIcon() && !ev) {
  console.log("No event upcoming; default icon already in place.");
} else {
  await applyIcon(target);
}
