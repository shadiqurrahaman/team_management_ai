/** Small text helpers shared by the source parsers. */

/** "Hôtel Rive Céleste" -> "hotel-rive-celeste". Safe for source keys and URLs. */
export function slugify(text: string): string {
  return (
    text
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "untitled"
  );
}

/** "Megan Hart <stay@hotel.example>" -> "Megan Hart" */
export function senderName(from: string): string {
  const name = from.replace(/<[^>]*>/, "").replace(/"/g, "").trim();
  return name || from.replace(/[<>]/g, "").trim();
}

/** Removes a file extension: "chat.txt" -> "chat". */
export function withoutExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "");
}
