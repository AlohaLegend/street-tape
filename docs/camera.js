export const photoLimit = 4;

const portraitRatio = 4 / 5;

function portraitCrop(width, height, position = .5) {
  const cropWidth = Math.min(width, height * portraitRatio);
  const cropHeight = Math.min(height, width / portraitRatio);
  return {
    x: (width - cropWidth) * position,
    y: (height - cropHeight) * position,
    width: cropWidth,
    height: cropHeight
  };
}

function viewfinderCrop(video, guide) {
  const preview = video.getBoundingClientRect();
  const frame = guide.getBoundingClientRect();
  // The live video is centered and scaled to cover its element.
  const scale = Math.max(preview.width / video.videoWidth, preview.height / video.videoHeight);
  const width = Math.min(frame.width, frame.height * portraitRatio) / scale;
  const height = width / portraitRatio;
  return { x: (video.videoWidth - width) / 2, y: (video.videoHeight - height) / 2, width, height };
}

async function makeJpeg(source, crop) {
  const canvas = document.createElement("canvas");
  const units = Math.max(1, Math.floor(Math.min(crop.width / 4, crop.height / 5, 320)));
  canvas.width = units * 4;
  canvas.height = units * 5;
  canvas.getContext("2d", { alpha: false }).drawImage(
    source, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height
  );
  const photo = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .83));
  if (!photo) throw new Error("Couldn’t prepare that photo.");
  return photo;
}

async function readPhoto(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error("Choose a photo smaller than 25 MB.");
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error("Couldn’t open that photo. Try a JPEG, PNG or WebP.");
  }
}

function stopTracks(stream) {
  stream?.getTracks().forEach(track => track.stop());
}

export function attachCamera(form) {
  const query = selector => form.querySelector(selector);
  const frame = query(".camera-frame");
  const video = query("video");
  const preview = query("#preview");
  const start = query("#take-photo");
  const stop = query("#stop-camera");
  const shutter = query("#shutter");
  const choose = query("#choose-photo");
  const picker = query("#photo-file");
  const addCamera = query("#add-camera");
  const remove = query("#remove-photo");
  const reel = query(".photo-reel");
  const photoCount = query(".photo-count");
  const cropControl = query(".crop-control");
  const cropLabel = cropControl.querySelector("span");
  const cropPosition = cropControl.querySelector("input");
  const status = query(".form-status");
  const details = query(".photo-details");
  const photos = [];
  let activeIndex = 0;
  const activePhoto = () => photos[activeIndex];
  let stream;
  let request = 0;
  let locked = false;

  function setMode(mode) {
    frame.dataset.mode = mode;
    video.hidden = mode !== "live";
    preview.hidden = mode !== "review";
    shutter.hidden = mode !== "live";
    shutter.disabled = locked || mode !== "live" || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA;
    start.hidden = mode === "starting" || mode === "live";
    start.disabled = locked || mode === "processing";
    start.lastChild.textContent = photos.length ? " Retake" : " Start camera";
    stop.hidden = mode !== "live" && mode !== "starting";
    choose.hidden = photos.length >= photoLimit;
    choose.disabled = locked || mode === "processing";
    const review = mode === "review";
    addCamera.hidden = !review || photos.length >= photoLimit;
    addCamera.disabled = locked;
    remove.hidden = !review;
    remove.disabled = locked;
    reel.hidden = !review;
    photoCount.hidden = !review;
    reel.querySelectorAll("button").forEach(control => { control.disabled = locked; });
    cropControl.hidden = !review || !activePhoto()?.cropAxis;
    cropPosition.disabled = locked;
    details.hidden = mode !== "review";
    details.disabled = details.hidden;
  }

  function stopCamera() {
    request++;
    stopTracks(stream);
    stream = undefined;
    video.srcObject = null;
  }

  function restore(message = "") {
    status.textContent = message;
    setMode(photos.length ? "review" : "ready");
  }

  function positionPreview() {
    const photo = activePhoto();
    const position = photo.position + "%";
    preview.style.objectPosition = photo.cropAxis === "y" ? "50% " + position : position + " 50%";
  }

  function renderReel() {
    photoCount.textContent = photos.length + " / " + photoLimit + " photos · Same car";
    const thumbnails = photos.map(({ url }, index) => {
      const thumbnail = document.createElement("button");
      thumbnail.type = "button";
      thumbnail.setAttribute("aria-label", "Review photo " + (index + 1));
      thumbnail.setAttribute("aria-pressed", String(index === activeIndex));
      const image = document.createElement("img");
      image.src = url;
      image.alt = "";
      thumbnail.append(image);
      thumbnail.addEventListener("click", () => {
        selectPhoto(index);
        reel.children[index].focus();
      });
      return thumbnail;
    });
    reel.replaceChildren(...thumbnails);
  }

  function selectPhoto(index, message = "") {
    activeIndex = index;
    const photo = activePhoto();
    if (photo) {
      preview.src = photo.url;
      cropPosition.value = photo.position;
      cropLabel.textContent = photo.cropAxis === "y" ? "Move crop up or down" : "Move crop left or right";
      positionPreview();
    } else {
      preview.removeAttribute("src");
    }
    renderReel();
    restore(message);
  }

  function addPhoto(file, width, height, replaceIndex, original = false) {
    const photo = {
      file, url: URL.createObjectURL(file), position: 50, original,
      cropAxis: width * 5 === height * 4 ? "" : (width / height < portraitRatio ? "y" : "x")
    };
    if (replaceIndex !== undefined) {
      URL.revokeObjectURL(photos[replaceIndex].url);
      photos[replaceIndex] = photo;
      return replaceIndex;
    }
    photos.push(photo);
    return photos.length - 1;
  }

  function focusPreview() {
    (cropControl.hidden ? preview : cropPosition).focus({ preventScroll: true });
  }

  cropPosition.addEventListener("input", () => {
    activePhoto().position = cropPosition.valueAsNumber;
    positionPreview();
  });

  remove.addEventListener("click", () => {
    const [removed] = photos.splice(activeIndex, 1);
    URL.revokeObjectURL(removed.url);
    selectPhoto(Math.max(0, Math.min(activeIndex, photos.length - 1)));
    if (photos.length) reel.children[activeIndex].focus();
    else start.focus();
  });

  let replaceIndex;
  async function startCamera(replace) {
    replaceIndex = replace ? activeIndex : undefined;
    if (!navigator.mediaDevices?.getUserMedia) {
      restore("Live camera unavailable. Choose a photo instead.");
      return;
    }
    const id = ++request;
    setMode("starting");
    status.textContent = "Starting camera…";
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1600 }, height: { ideal: 1200 } }
      });
      if (id !== request) {
        stopTracks(next);
        return;
      }
      stream = next;
      stream.getVideoTracks()[0].addEventListener("ended", () => {
        if (id === request) {
          stopCamera();
          restore("Camera disconnected. Choose a photo or try again.");
        }
      }, { once: true });
      video.srcObject = stream;
      setMode("live");
      await video.play();
      if (id === request) {
        shutter.disabled = false;
        status.textContent = "";
        shutter.focus();
      }
    } catch (error) {
      if (id !== request) return;
      stopCamera();
      restore(error.name === "NotAllowedError"
        ? "Camera permission is off. Allow access or choose a photo."
        : "Couldn’t start the camera. Choose a photo or try again.");
      start.focus();
    }
  }

  start.addEventListener("click", () => startCamera(photos.length > 0));
  addCamera.addEventListener("click", () => startCamera(false));

  stop.addEventListener("click", () => {
    stopCamera();
    restore();
    start.focus();
  });

  shutter.addEventListener("click", async () => {
    if (!stream || shutter.disabled || !video.videoWidth) return;
    shutter.disabled = true;
    const id = request;
    try {
      const photo = await makeJpeg(video, viewfinderCrop(video, query(".camera-hud")));
      if (id !== request) return;
      stopCamera();
      const index = addPhoto(photo, 4, 5, replaceIndex);
      selectPhoto(index);
      focusPreview();
    } catch {
      if (id === request) {
        status.textContent = "Couldn’t take that photo. Try again.";
        shutter.disabled = false;
      }
    }
  });

  choose.addEventListener("click", () => picker.click());
  picker.addEventListener("change", async () => {
    const files = Array.from(picker.files);
    picker.value = "";
    if (!files.length) return;
    stopCamera();
    const id = request;
    const remaining = photoLimit - photos.length;
    setMode("processing");
    status.textContent = "Preparing photos…";
    let index = activeIndex;
    let message = files.length > remaining ? "Each spot can have up to four photos." : "";
    let added = 0;
    for (const file of files.slice(0, remaining)) {
      try {
        const bitmap = await readPhoto(file);
        const { width, height } = bitmap;
        bitmap.close();
        if (id !== request) return;
        index = addPhoto(file, width, height, undefined, true);
        added++;
      } catch (error) {
        if (id !== request) return;
        message = error.message;
      }
    }
    selectPhoto(index, message);
    if (added) focusPreview();
    else choose.focus();
  });

  return {
    async photos() {
      const encoded = [];
      for (const photo of photos) {
        if (!photo.original) {
          encoded.push(photo.file);
          continue;
        }
        const bitmap = await readPhoto(photo.file);
        try {
          encoded.push(await makeJpeg(bitmap, portraitCrop(bitmap.width, bitmap.height, photo.position / 100)));
        } finally {
          bitmap.close();
        }
      }
      return encoded;
    },
    setLocked(value) {
      locked = value;
      setMode(frame.dataset.mode);
    },
    dispose() {
      stopCamera();
      for (const { url } of photos) URL.revokeObjectURL(url);
    }
  };
}
