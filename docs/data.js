import { demos } from "./demo.js?v=beta1";
import { browserTestMode, discordSignIn, supabaseUrl, supabaseKey } from "./config.js?v=beta1";

const pageSize = 18;
const zone = "America/Los_Angeles";
const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit"
});
export const shared = !browserTestMode && Boolean(supabaseUrl && supabaseKey);
export const dayKey = () => {
  const parts = Object.fromEntries(dateFormat.formatToParts().map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join("-");
};

let dbPromise;
function openDatabase() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open("street-tape", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("spots", { keyPath: "day" });
      request.result.createObjectStore("reactions", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function localRequest(store, mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = operation(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(request.error || transaction.error);
  });
}

let clientPromise;
export function connect() {
  if (!clientPromise) clientPromise = import("./assets/supabase.js")
    .then(({ createClient }) => createClient(supabaseUrl, supabaseKey, {
      auth: { storageKey: "street-tape-account", flowType: discordSignIn ? "pkce" : "implicit" }
    }));
  return clientPromise;
}

async function rpc(name, params) {
  const client = await connect();
  const { data, error } = await client.rpc(name, params);
  if (error) throw error;
  return data;
}

async function localSpots() {
  return localRequest("spots", "readonly", store => store.getAll());
}

function matchesView(spot, view) {
  return view === "feed" || (view === "mine" && spot.mine) || (view === "saved" && spot.saved);
}

export async function retrieve({ sort, view, offset }) {
  let spots;
  let more = false;
  if (shared) {
    const rows = await rpc("read_tape_carousel", { tape_view: view, tape_order: sort, tape_offset: offset });
    more = rows.length > pageSize;
    spots = rows.slice(0, pageSize).map(remoteSpot);
  } else {
    spots = (await localSpots()).reverse();
  }
  if (!offset) {
    const reactions = await localReactions();
    if (!shared) spots = spots.map(spot => decorate(spot, reactions)).filter(spot => matchesView(spot, view));
    if (view !== "mine") {
      spots.push(...(await archiveSpots(reactions)).filter(spot => matchesView(spot, view)));
    }
    if (sort === "liked") spots.sort((a, b) => b.likes - a.likes);
  }
  return { spots, more };
}

function remoteSpot({ image_paths, ...spot }) {
  return { ...spot, images: image_paths.map(path => new URL("/storage/v1/object/public/street-spots/" + path, supabaseUrl).href) };
}

async function localReactions() {
  const rows = await localRequest("reactions", "readonly", store => store.getAll());
  return new Map(rows.map(record => [record.id, record]));
}

function decorate(spot, reactions) {
  const liked = Boolean(reactions.get(spot.id)?.liked);
  return { ...spot, liked, saved: Boolean(reactions.get(spot.id)?.saved), likes: spot.likes + Number(liked) };
}

async function archiveSpots(reactions) {
  if (!shared) return demos.map(spot => decorate(spot, reactions));
  let totals;
  try {
    totals = await rpc("read_tape_demo_likes");
  } catch (error) {
    if (error.code !== "PGRST202") throw error;
    totals = [];
  }
  const byId = new Map(totals.map(row => [row.spot_ref, row]));
  return demos.map(spot => ({ ...spot, ...byId.get(spot.id), saved: Boolean(reactions.get(spot.id)?.saved) }));
}

const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export async function findSpot(id) {
  const demo = demos.find(spot => spot.id === id);
  if (demo) return (await archiveSpots(await localReactions())).find(spot => spot.id === id);
  if (!uuidPattern.test(id)) return;
  if (shared) {
    let row;
    try {
      [row] = await rpc("read_tape_spot", { spot_id: id });
    } catch (error) {
      if (error.code !== "PGRST202") throw error;
      const rows = await rpc("read_tape_carousel", { tape_view: "feed", tape_order: "latest", tape_offset: 0 });
      row = rows.find(spot => spot.id === id);
    }
    if (row) return remoteSpot(row);
  } else {
    const local = (await localSpots()).find(spot => spot.id === id);
    if (local) return decorate(local, await localReactions());
  }
}

export async function readComments(id, offset) {
  return shared ? rpc("read_tape_comments", { spot_key: id, comment_offset: offset }) : [];
}

export async function addComment(id, body) {
  return rpc("add_tape_comment", { spot_key: id, comment_body: body });
}

export async function spotUsed() {
  if (shared) return rpc("used_spot_today");
  return Boolean(await localRequest("spots", "readonly", store => store.get(dayKey())));
}

export async function recordSpot(details, photos, user) {
  if (!shared) {
    const spot = {
      ...details, id: crypto.randomUUID(), day: dayKey(), images: photos, mine: true,
      likes: 0, handle: "you", created_at: new Date().toISOString()
    };
    await localRequest("spots", "readwrite", store => store.add(spot));
    return;
  }
  if (await spotUsed()) throw Object.assign(new Error("Today's spot is already logged."), { code: "23505" });
  const client = await connect();
  const id = crypto.randomUUID();
  const bucket = client.storage.from("street-spots");
  const attempted = [];
  try {
    for (const [index, photo] of photos.entries()) {
      const suffix = index ? "-" + (index + 1) : "";
      const path = user.id + "/" + id + suffix + ".jpg";
      attempted.push(path);
      const { error } = await bucket.upload(path, photo, { contentType: "image/jpeg", cacheControl: "31536000" });
      if (error) throw error;
    }
    await rpc("record_spot_carousel", {
      spot_id: id, car_name: details.car, spot_location: details.location,
      spot_caption: "", photo_count: photos.length
    });
  } catch (error) {
    // The database policy protects an image when the post committed before a connection was lost.
    await bucket.remove(attempted).catch(() => {});
    throw error;
  }
}

export async function react(spot, kind) {
  const value = !spot[kind];
  if (shared && spot.sample && kind === "liked") {
    await rpc("set_tape_demo_like", { spot_key: spot.id, enabled: value });
  } else if (shared && !spot.sample) {
    await rpc("set_spot_reaction", { spot_id: spot.id, reaction: kind, enabled: value });
  } else {
    await localRequest("reactions", "readwrite", store => {
      const request = store.get(spot.id);
      request.onsuccess = () => store.put({ ...request.result, id: spot.id, [kind]: value });
      return request;
    });
  }
}
