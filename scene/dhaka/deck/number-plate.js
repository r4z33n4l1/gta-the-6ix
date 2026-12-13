// A locally drawn two-line plate. The serial is fictional.
export function drawNumberPlate(ctx, { serial = "১৩–৭৮০৬" } = {}) {
  ctx.fillStyle = "#132728";
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = "#f6f2df";
  ctx.fillRect(9, 9, 494, 238);
  ctx.fillStyle = "#132728";
  ctx.textAlign = "center";
  ctx.font = "bold 72px 'Dhaka Bangla', 'Noto Sans Bengali', sans-serif";
  ctx.fillText("ঢাকা মেট্রো–গ", 256, 102, 465);
  ctx.font = "bold 106px 'Dhaka Bangla', 'Noto Sans Bengali', sans-serif";
  ctx.fillText(serial, 256, 220, 460);
}
