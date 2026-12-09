/** Turn a vault path into an Obsidian wikilink target. */
export function noteWikilink(path: string): string {
  const target = path.replace(/\.md$/i, "").replace(/^\/+/, "");
  return `[[${target}]]`;
}
