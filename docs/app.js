import { connect, react, recordSpot, retrieve, shared, spotUsed } from "./data.js?v=carousel1";
import { attachCamera } from "./camera.js?v=carousel1";
import { allowEmailSignup, discordSignIn } from "./config.js?v=carousel1";

const $ = selector => document.querySelector(selector);
const modal = $("#modal");
const modalBody = $("#modal-body");
const grid = $("#spot-grid");
const filters = $("#filters");
let user;
let spots = [];
let sort = "latest";
let logView = "mine";
let renderedView;
let more = false;
let requestId = 0;
let toastTimer;
let disposeCamera;
let photoUrls = [];
const photosById = new Map();
const handlePattern = /^[a-z0-9_.]{3,24}$/;
const handleField = '<label>Handle<input name="handle" autocomplete="username" required minlength="3" maxlength="24" pattern="[a-z0-9_.]{3,24}" placeholder="e.g. flat6.frames"></label>';

function icon(name) {
  return '<svg aria-hidden="true"><use href="#' + name + '"/></svg>';
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

function button(text, className, action) {
  const node = element("button", className, text);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

const view = () => ({ "#log": logView, "#feed": "feed" })[location.hash] || "home";

function notify(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3800);
}

function imageUrl(spot, index) {
  const photo = (spot.images || [spot.image])[index];
  if (typeof photo === "string") return photo;
  const key = spot.id + "/" + index;
  if (photosById.has(key)) return photosById.get(key);
  const url = URL.createObjectURL(photo);
  photosById.set(key, url);
  photoUrls.push(url);
  return url;
}

function showModal(title, content) {
  disposeCamera?.();
  disposeCamera = undefined;
  $("#modal-title").textContent = title;
  modalBody.replaceChildren(content);
  if (!modal.open) modal.showModal();
  else modal.querySelector("#close-modal").focus();
}

function actionRow(spot, withByline = true) {
  const row = element("div", "card-actions");
  if (withByline) row.append(element("span", "byline", "@" + spot.handle));
  for (const [kind, symbol, label] of [["liked", "heart", "Like"], ["saved", "bookmark", "Save"]]) {
    const action = button("", "reaction", async () => {
      if (shared && !spot.sample && !user) {
        openAccount();
        return;
      }
      action.disabled = true;
      try {
        await react(spot, kind);
        spot[kind] = !spot[kind];
        if (kind === "liked") spot.likes += spot.liked ? 1 : -1;
        update();
        const cardAction = grid.querySelector('[data-spot="' + spot.id + '"] [data-reaction="' + kind + '"]');
        if (modal.open) {
          const behind = cardAction;
          if (behind) behind.dispatchEvent(new Event("street-tape-update"));
        } else if (cardAction !== action && cardAction) {
          cardAction.dispatchEvent(new Event("street-tape-update"));
        }
        if (view() === "saved" && !spot.saved && kind === "saved") {
          if (modal.open) modal.close();
          await loadFeed();
        } else if (sort === "liked" && view() === "feed") {
          await loadFeed();
          if (!modal.open) grid.querySelector('[data-spot="' + spot.id + '"] [data-reaction="' + kind + '"]')?.focus();
        }
      } catch {
        notify("Couldn’t update that spot. Try again.");
      } finally {
        action.disabled = false;
      }
    });
    action.dataset.reaction = kind;
    const update = () => {
      action.innerHTML = icon(symbol);
      if (kind === "liked") action.append(document.createTextNode(String(spot.likes)));
      action.setAttribute("aria-label", (spot[kind] ? (kind === "liked" ? "Unlike" : "Unsave") : label) + " " + spot.car);
      action.setAttribute("aria-pressed", String(Boolean(spot[kind])));
    };
    action.addEventListener("street-tape-update", update);
    update();
    row.append(action);
  }
  return row;
}

function locationLine(spot, className) {
  const where = element("p", className);
  where.innerHTML = icon("pin");
  where.append(document.createTextNode(spot.location));
  return where;
}

function gallery(spot, detail = false, initialIndex = 0) {
  const count = (spot.images || [spot.image]).length;
  const container = element("div", detail ? "gallery gallery-detail" : "gallery");
  const track = element("div", "gallery-track");
  container.append(track);
  for (let index = 0; index < count; index++) {
    const slide = detail ? element("div", "gallery-slide") :
      button("", "gallery-slide card-image", () => detailsDialog(spot, index));
    if (!detail) slide.setAttribute("aria-label", "View " + spot.car + (count > 1 ? ", photo " + (index + 1) : ""));
    const image = element("img");
    if (!detail && index > 0) image.loading = "lazy";
    image.src = imageUrl(spot, index);
    image.alt = spot.car + (count > 1 ? ", photo " + (index + 1) : "");
    slide.append(image);
    track.append(slide);
  }
  if (count === 1) return container;
  container.setAttribute("role", "group");
  container.setAttribute("aria-label", spot.car + " photo carousel");
  if (detail) track.tabIndex = 0;
  const position = element("span", "gallery-position");
  const index = () => Math.round(track.scrollLeft / track.clientWidth);
  const go = (target, behavior = "smooth") => track.scrollTo({ left: target * track.clientWidth, behavior });
  const previous = button("‹", "gallery-button gallery-previous", () => go(index() - 1));
  const next = button("›", "gallery-button gallery-next", () => go(index() + 1));
  previous.setAttribute("aria-label", "Previous photo");
  next.setAttribute("aria-label", "Next photo");
  previous.setAttribute("aria-controls", track.id = "gallery-" + (detail ? "detail-" : "") + spot.id);
  next.setAttribute("aria-controls", track.id);
  const update = () => {
    const current = index();
    position.textContent = (current + 1) + " / " + count;
    previous.setAttribute("aria-disabled", String(current === 0));
    next.setAttribute("aria-disabled", String(current === count - 1));
  };
  track.addEventListener("scroll", update, { passive: true });
  track.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    go(index() + (event.key === "ArrowLeft" ? -1 : 1));
  });
  container.append(previous, next, position);
  requestAnimationFrame(() => {
    if (!track.isConnected) return;
    if (initialIndex) go(initialIndex, "instant");
    update();
  });
  return container;
}

function detailsDialog(spot, index = 0) {
  const detail = document.createDocumentFragment();
  const date = spot.created_at ? " · " + new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium", timeZone: "America/Los_Angeles"
  }).format(new Date(spot.created_at)) : " · Example spot";
  detail.append(gallery(spot, true, index), locationLine(spot, "detail-location"), element("p", "detail-meta", "@" + spot.handle + date));
  if (spot.caption) detail.append(element("p", "detail-caption", spot.caption));
  detail.append(actionRow(spot, false));
  showModal(spot.car, detail);
}

function makeCard(spot) {
  const post = element("article", "card");
  post.dataset.spot = spot.id;
  const body = element("div", "card-body");
  body.append(element("h3", "", spot.car), locationLine(spot, "card-location"), actionRow(spot));
  post.append(gallery(spot), body);
  return post;
}

function renderFilters(current) {
  const options = current === "feed" ? [["latest", "Latest"], ["liked", "Top liked"]] :
    [["mine", "My spots"], ["saved", "Saved"]];
  filters.setAttribute("aria-label", current === "feed" ? "Sort spots" : "My tape sections");
  const controls = options.map(([key, name]) => {
    const action = button(name, "", () => {
      if (current === "feed") sort = key;
      else logView = key;
      loadFeed().then(() => filters.querySelector('[data-option="' + key + '"]')?.focus());
    });
    action.dataset.option = key;
    action.setAttribute("aria-pressed", String((current === "feed" ? sort : logView) === key));
    return action;
  });
  filters.replaceChildren(...controls);
}

function renderFeed(current) {
  const note = $("#feed-note");
  note.hidden = shared || current !== "feed";
  note.textContent = "Test mode · Your spots are stored in this browser.";
  if (!spots.length) {
    const empty = element("div", "empty");
    if (current === "mine") {
      empty.append(element("p", "", "Your tape is empty. Add a car you’ve spotted to start it."),
        button("Log a spot", "button primary", openPost));
    } else if (current === "saved") {
      empty.append(element("p", "", "Save a spot from the feed to watch it again here."),
        button("Browse the feed", "button secondary", () => { location.hash = "feed"; }));
    }
    grid.replaceChildren(empty);
    return;
  }
  grid.replaceChildren(...spots.map(makeCard));
  if (more) grid.append(button("Load more spots", "button secondary more", () => loadFeed(true)));
}

async function loadFeed(append = false) {
  const current = view();
  const id = ++requestId;
  const offset = append ? spots.length : 0;
  const isFeed = current === "feed";
  $("#home-screen").hidden = current !== "home";
  $("#collection").hidden = current === "home";
  $("#feed-title").textContent = isFeed ? "Recent spots" : "My tape";
  for (const link of document.querySelectorAll(".main-nav a")) {
    if (link.dataset.view === (isFeed ? "feed" : current === "home" ? "home" : "log")) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (current === "home") return;
  if (!append) renderFilters(current);
  if (renderedView !== current) {
    renderedView = current;
    grid.replaceChildren(element("p", "empty", "Loading spots…"));
  }
  try {
    const results = await retrieve({ sort: isFeed ? sort : "latest", view: current, offset });
    if (id !== requestId) return;
    if (append) {
      const existing = new Set(spots.map(spot => spot.id));
      spots.push(...results.spots.filter(spot => !existing.has(spot.id)));
    } else {
      spots = results.spots;
    }
    more = results.more;
    renderFeed(current);
  } catch {
    if (id !== requestId) return;
    const error = element("div", "empty");
    error.append(element("p", "", "The tape couldn’t load."), button("Retry", "button secondary", () => loadFeed()));
    grid.replaceChildren(error);
  }
}

async function openPost() {
  if (shared && !user) {
    openAccount();
    return;
  }
  let used;
  try {
    used = await spotUsed();
  } catch {
    notify("Couldn’t check your daily spot. Try again.");
    return;
  }
  if (modal.open) return;
  if (used) {
    const content = document.createDocumentFragment();
    content.append(element("p", "modal-help", "Your next spot opens at midnight Pacific time."),
      button("Open my tape", "button secondary", () => {
        modal.close();
        logView = "mine";
        if (location.hash === "#log") loadFeed();
        else location.hash = "log";
      }));
    showModal("Today’s spot is logged", content);
    return;
  }
  const form = element("form", "modal-form");
  const needsHandle = shared && !handlePattern.test(user?.user_metadata?.handle ?? "");
  form.innerHTML = `
    <div class="camera" aria-label="Photo viewfinder">
      <div class="camera-frame" data-mode="ready">
        <video id="live-camera" autoplay muted playsinline aria-label="Live camera preview" hidden></video>
        <img id="preview" alt="Selected car photo" tabindex="-1" hidden>
        <div class="camera-hud" aria-hidden="true">
          <span class="camera-label"><i></i><span>CAM</span></span>
          <span class="camera-cross">+</span>
        </div>
        <button class="button primary camera-start" id="take-photo" type="button">${icon("camera")} Start camera</button>
      </div>
      <div class="camera-controls">
        <button class="camera-shutter" id="shutter" aria-label="Take photo" type="button" hidden disabled></button>
        <button class="button secondary" id="stop-camera" type="button" aria-label="Stop camera" hidden>Stop</button>
        <button class="button secondary" id="choose-photo" type="button">Choose photos</button>
        <button class="button secondary" id="add-camera" type="button" hidden>Add with camera</button>
        <button class="button secondary" id="remove-photo" type="button" hidden>Remove</button>
      </div>
      <label class="crop-control" hidden>
        <span>Move crop</span>
        <input type="range" min="0" max="100" value="50">
      </label>
      <p class="photo-count" hidden></p>
      <div class="photo-reel" role="group" aria-label="Photos in this spot" hidden></div>
      <input id="photo-file" type="file" accept="image/*" multiple hidden>
    </div>
    <p class="form-status" role="status"></p>
    <fieldset class="photo-details" hidden disabled>
      ${needsHandle ? handleField : ""}
      <div class="form-columns">
        <label>Car<input name="car" placeholder="e.g. 1990 BMW 325i" maxlength="80" required></label>
        <label>City or area<input name="location" placeholder="e.g. Los Angeles, CA" maxlength="80" required></label>
      </div>
      <label><span>Caption <span class="field-optional">(optional)</span></span><textarea name="caption" maxlength="280"></textarea></label>
      <button class="button primary" type="submit">${shared ? "Post spot" : "Log spot"}</button>
    </fieldset>
  `;
  const status = form.querySelector(".form-status");
  const submit = form.querySelector('[type="submit"]');
  showModal("Log a spot", form);
  const camera = attachCamera(form);
  disposeCamera = camera.dispose;

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled || form.querySelector(".photo-details").hidden) return;
    const data = new FormData(form);
    const details = Object.fromEntries(["car", "location", "caption"].map(key => [key, data.get(key).trim()]));
    if (!details.car || !details.location) {
      status.textContent = "Enter the car and its location.";
      return;
    }
    submit.disabled = true;
    camera.setLocked(true);
    modal.dataset.saving = "true";
    status.textContent = "Saving your spot…";
    try {
      const photos = await camera.photos();
      if (needsHandle) {
        const { auth } = await connect();
        const { data: updated, error } = await auth.updateUser({ data: { handle: data.get("handle") } });
        if (error) throw error;
        user = updated.user;
      }
      await recordSpot(details, photos, user);
      modal.close();
      notify(shared ? "Your spot is on the community roll." : "Your spot is on this browser’s tape.");
      sort = "latest";
      logView = "mine";
      if (view() === "home") location.hash = "feed";
      else await loadFeed();
    } catch (error) {
      const duplicate = error.name === "ConstraintError" || error.code === "23505";
      status.textContent = duplicate ? "Today’s spot is already logged. Your next slot opens at midnight Pacific." :
        "The spot couldn’t be saved. Try again.";
      if (duplicate) await loadFeed();
    } finally {
      delete modal.dataset.saving;
      submit.disabled = false;
      camera.setLocked(false);
    }
  });
}

function openAccount(mode = "signin") {
  const content = document.createDocumentFragment();
  if (!shared) {
    content.append(element("p", "modal-help", "You’re on the demo tape. Your spots, likes and saves stay in this browser."),
      button("Open my tape", "button secondary", () => { modal.close(); location.hash = "log"; }));
    showModal("Your tape", content);
    return;
  }
  if (user) {
    const signOut = button("Sign out", "button secondary", async () => {
      signOut.disabled = true;
      try {
        const { error } = await (await connect()).auth.signOut();
        if (error) throw error;
        modal.close();
      } catch {
        notify("Couldn’t sign out. Try again.");
        signOut.disabled = false;
      }
    });
    const handle = user.user_metadata?.handle;
    content.append(element("p", "modal-help", handle ? "@" + handle : (user.email || "Signed in")), signOut);
    showModal("Your account", content);
    return;
  }
  if (discordSignIn) {
    const status = element("p", "form-status");
    status.setAttribute("role", "status");
    const signIn = button("Continue with Discord", "button primary", async () => {
      signIn.disabled = true;
      status.textContent = "";
      try {
        const { auth } = await connect();
        const { error } = await auth.signInWithOAuth({
          provider: "discord",
          options: { redirectTo: new URL(".", location.href).href }
        });
        if (error) throw error;
      } catch {
        status.textContent = "Discord sign-in is temporarily unavailable. Try again.";
        signIn.disabled = false;
      }
    });
    content.append(element("p", "modal-help", "Sign in to post your daily spot and keep your tape on every device."), signIn, status);
    showModal("Get on tape", content);
    return;
  }
  const signup = allowEmailSignup && mode === "signup";
  const form = element("form", "modal-form");
  form.innerHTML = `
    <p class="modal-help">${allowEmailSignup ? "Join the community roll and log one car per day." : "Sign in with your test account to post to the shared roll."}</p>
    ${signup ? handleField : ""}
    <label>Email<input type="email" name="email" autocomplete="email" required></label>
    <label>Password<input type="password" name="password" autocomplete="${signup ? "new-password" : "current-password"}" required ${signup ? 'minlength="8"' : ""}></label>
    <p class="form-status" role="status"></p>
    <button class="button primary" type="submit">${signup ? "Create account" : "Sign in"}</button>
  `;
  if (allowEmailSignup) {
    form.append(button(signup ? "Already have an account? Sign in" : "New here? Create an account",
      "button secondary", () => openAccount(signup ? "signin" : "signup")));
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const status = form.querySelector(".form-status");
    const { email, password, handle } = Object.fromEntries(new FormData(form));
    submit.disabled = true;
    try {
      const { auth } = await connect();
      const result = signup
        ? await auth.signUp({ email, password, options: {
          data: { handle }, emailRedirectTo: new URL(".", location.href).href
        } })
        : await auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      if (result.data.session) {
        modal.close();
        notify("You’re signed in.");
      } else {
        status.textContent = "Check your email for a confirmation link.";
      }
    } catch (error) {
      status.textContent = error.message || "Account access is unavailable. Try again.";
    } finally {
      submit.disabled = false;
    }
  });
  showModal(signup ? "Get on tape" : "Sign in", form);
}

document.querySelectorAll("[data-post]").forEach(control => control.addEventListener("click", openPost));
$(".skip").addEventListener("click", event => {
  event.preventDefault();
  $("#main").focus();
});
modal.addEventListener("close", () => {
  if (!modal.open) {
    disposeCamera?.();
    disposeCamera = undefined;
  }
});
const account = $("[data-account]");
account.hidden = !shared;
account.addEventListener("click", () => openAccount());
$("#close-modal").addEventListener("click", () => { if (!modal.dataset.saving) modal.close(); });
modal.addEventListener("cancel", event => { if (modal.dataset.saving) event.preventDefault(); });
modal.addEventListener("click", event => {
  if (event.target === modal && !modal.dataset.saving) modal.close();
});
window.addEventListener("hashchange", () => {
  window.scrollTo(0, 0);
  loadFeed();
});
window.addEventListener("pagehide", event => {
  if (disposeCamera) modal.close();
  disposeCamera?.();
  disposeCamera = undefined;
  if (event.persisted) return;
  for (const url of photoUrls) URL.revokeObjectURL(url);
  photoUrls = [];
});
function onReturn() {
  if (!modal.open) loadFeed();
}
window.addEventListener("pageshow", event => { if (event.persisted) onReturn(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) onReturn(); });

if (shared) {
  const callback = new URL(location.href);
  const authError = callback.searchParams.get("error") || new URLSearchParams(callback.hash.slice(1)).get("error");
  if (authError) {
    for (const key of ["error", "error_code", "error_description"]) callback.searchParams.delete(key);
    if (callback.hash.startsWith("#error")) callback.hash = "";
    history.replaceState(history.state, "", callback.href);
    notify("Sign-in didn’t finish. Try again from your account.");
  }
  connect().then(({ auth }) => {
    auth.onAuthStateChange((event, session) => {
      const next = session?.user;
      const previousId = user?.id;
      user = next;
      if (event !== "INITIAL_SESSION" && previousId === next?.id) return;
      setTimeout(onReturn, 0);
    });
  }).catch(() => loadFeed());
} else {
  onReturn();
}
