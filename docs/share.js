export function spotLink(id) {
  const link = new URL(".", location.href);
  link.hash = "spot/" + id;
  return link.href;
}

export function tapeStamp(spot) {
  if (spot.tapeTime) return spot.tapeTime;
  const date = new Date(spot.created_at);
  if (!spot.created_at || Number.isNaN(date.getTime())) return "";
  const options = { timeZone: "America/Los_Angeles" };
  const day = date.toLocaleDateString("en-US", { ...options, month: "short", day: "2-digit", year: "numeric" });
  const time = date.toLocaleTimeString("en-GB", { ...options, hour: "2-digit", minute: "2-digit" });
  return day.replace(",", "").toUpperCase() + " · " + time + " PT";
}

export async function saveShareCard(spot, source, index) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = source;
  await image.decode();

  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const context = canvas.getContext("2d");
  const scale = (spot.letterbox ? Math.min : Math.max)(1080 / image.width, 1350 / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  context.fillStyle = "#090c0a";
  context.fillRect(0, 0, 1080, 1350);
  context.drawImage(image, (1080 - width) / 2, (1350 - height) / 2, width, height);
  const shade = context.createLinearGradient(0, 0, 0, 1350);
  shade.addColorStop(0, "#000b");
  shade.addColorStop(.2, "#0000");
  shade.addColorStop(.59, "#0000");
  shade.addColorStop(1, "#000e");
  context.fillStyle = shade;
  context.fillRect(0, 0, 1080, 1350);
  context.fillStyle = "#0002";
  for (let y = 0; y < 1350; y += 5) context.fillRect(0, y, 1080, 1);

  context.strokeStyle = "#edf1df";
  context.lineWidth = 4;
  for (const [x, y, dx, dy] of [[34, 34, 1, 1], [1046, 34, -1, 1], [34, 1316, 1, -1], [1046, 1316, -1, -1]]) {
    context.beginPath();
    context.moveTo(x + 44 * dx, y);
    context.lineTo(x, y);
    context.lineTo(x, y + 44 * dy);
    context.stroke();
  }
  context.font = "600 28px monospace";
  context.fillStyle = "#d0e697";
  context.fillText("▶ PLAY", 58, 95);
  context.textAlign = "right";
  context.fillText(tapeStamp(spot), 1022, 95, 740);
  if (spot.images?.length > 1) context.fillText((index + 1) + " / " + spot.images.length, 1022, 138);
  context.textAlign = "left";
  context.fillStyle = "#f0f1e8";
  context.font = "bold 54px monospace";
  context.fillText(spot.car.toUpperCase(), 58, 1110, 964);
  context.font = "26px monospace";
  context.fillText(spot.location.toUpperCase() + " · @" + spot.handle, 58, 1162, 964);
  context.font = "19px monospace";
  if (spot.author) {
    const credit = "Photo: " + spot.author + " · " + spot.license + " · framed and overlaid";
    context.fillText(credit, 58, 1208, 964);
    if (spot.licenseUrl) context.fillText(spot.licenseUrl, 58, 1237, 964);
  }
  context.fillStyle = "#d0e697";
  context.fillText("STREET TAPE  " + spotLink(spot.id).replace(/^https:\/\//, ""), 58, 1285, 964);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .9));
  if (!blob) throw new Error("Card unavailable");
  const url = URL.createObjectURL(blob);
  const save = document.createElement("a");
  save.href = url;
  save.download = "street-tape-" + spot.car.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "") + ".jpg";
  save.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
