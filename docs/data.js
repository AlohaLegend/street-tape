import { browserTestMode, discordSignIn, supabaseUrl, supabaseKey } from "./config.js?v=carousel1";

const pageSize = 18;
const zone = "America/Los_Angeles";
const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit"
});
const samples = [
  { id: "sample-porsche", car: "1987 Porsche 911 Turbo", location: "Los Angeles, CA", handle: "flat6.frames", caption: "Caught the last bit of light outside a shop in East LA.", image: "./assets/porsche-portrait.webp", likes: 84 },
  { id: "sample-bmw", car: "1990 BMW 325i", location: "Chinatown, Los Angeles", handle: "curbside.35", caption: "An E30 tucked away under the lanterns.", image: "./assets/bmw-portrait.webp", likes: 67 },
  { id: "sample-skyline", car: "1993 Nissan Skyline GT-R", location: "Long Beach, CA", handle: "nightshift", caption: "A late-night gas stop after the rain.", image: "./assets/skyline-portrait.webp", likes: 102 }
].map(spot => ({ ...spot, sample: true }));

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
    spots = rows.slice(0, pageSize).map(({ image_paths, ...spot }) => ({
      ...spot,
      images: image_paths.map(path => new URL("/storage/v1/object/public/street-spots/" + path, supabaseUrl).href)
    }));
  } else {
    spots = (await localSpots()).reverse();
  }
  if (!offset) {
    const reactions = await localRequest("reactions", "readonly", store => store.getAll());
    const lookup = new Map(reactions.map(record => [record.id, record]));
    const decorate = spot => {
      const liked = Boolean(lookup.get(spot.id)?.liked);
      return { ...spot, liked, saved: Boolean(lookup.get(spot.id)?.saved), likes: spot.likes + Number(liked) };
    };
    if (!shared) spots = spots.map(decorate).filter(spot => matchesView(spot, view));
    // Shared feeds only show the samples as a first-run fallback.
    if (!shared || (view === "feed" && !spots.length) || view === "saved") {
      spots.push(...samples.map(decorate).filter(spot => matchesView(spot, view)));
    }
    if (sort === "liked") spots.sort((a, b) => b.likes - a.likes);
  }
  return { spots, more };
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
      spot_caption: details.caption, photo_count: photos.length
    });
  } catch (error) {
    // The database policy protects an image when the post committed before a connection was lost.
    await bucket.remove(attempted).catch(() => {});
    throw error;
  }
}

export async function react(spot, kind) {
  const value = !spot[kind];
  if (shared && !spot.sample) {
    await rpc("set_spot_reaction", { spot_id: spot.id, reaction: kind, enabled: value });
  } else {
    await localRequest("reactions", "readwrite", store => {
      const request = store.get(spot.id);
      request.onsuccess = () => store.put({ ...request.result, id: spot.id, [kind]: value });
      return request;
    });
  }
}
