/** Shrinks an uploaded or pasted image, so it travels quickly to everyone in the room. */
export async function smallImage(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  for (const [side, quality] of [[640, 0.82], [460, 0.7], [320, 0.6]]) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d')!;
    // Browsers without WebP make a JPEG, which has no transparency.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let src = canvas.toDataURL('image/webp', quality);
    if (!src.startsWith('data:image/webp')) src = canvas.toDataURL('image/jpeg', quality);
    if (src.length < 190_000) return src;
  }
  throw new Error('The image is too large');
}
