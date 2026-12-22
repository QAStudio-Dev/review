import {
  MAX_FILE_BYTES,
  MAX_LIST_ENTRIES,
  MAX_READ_BYTES,
  MAX_SEARCH_FILES,
  MAX_SEARCH_HITS,
  MAX_SEARCH_QUERY,
  MIN_SEARCH_QUERY,
  chargeToolBudget,
  clipUtf8,
  createToolBudget,
  decodeUtf8File,
  isFileToolName,
  isSensitivePath,
  normalizeRepoPath,
  parseRevision,
  type FileRevision,
  type ToolBudget,
} from "../core/file-tools.js";
import type { GitHub } from "./client.js";

export interface FileToolBroker {
  beginBatch(): void;
  call(name: string, args: unknown): Promise<string>;
}

interface TreeEntry {
  path?: string;
  type?: string;
  size?: number;
}

function asRecord(args: unknown): Record<string, unknown> {
  return args && typeof args === "object" && !Array.isArray(args)
    ? (args as Record<string, unknown>)
    : {};
}

/** Parent-side reader pinned to the reviewed base and head SHAs. */
export class GitHubFileBroker implements FileToolBroker {
  private budget: ToolBudget = createToolBudget();
  private files = new Map<string, string | null>();
  private listings = new Map<string, string>();
  private trees = new Map<string, { paths: string[]; truncated: boolean }>();

  constructor(
    private client: GitHub,
    private shas: { base: string; head: string },
  ) {}

  beginBatch() {
    this.budget = createToolBudget();
  }

  async call(name: string, args: unknown): Promise<string> {
    if (!isFileToolName(name)) return "Unknown tool.";
    try {
      const raw = await this.dispatch(name, asRecord(args));
      const charged = chargeToolBudget(this.budget, raw);
      return charged.ok ? charged.text : charged.error;
    } catch {
      return "File tool failed.";
    }
  }

  private sha(revision: FileRevision) {
    return revision === "base" ? this.shas.base : this.shas.head;
  }

  private async dispatch(
    name: "read_file" | "list_dir" | "search",
    args: Record<string, unknown>,
  ) {
    const revision = parseRevision(args.revision);
    if (!revision) return "revision must be base or head.";
    if (name === "read_file") return this.readFile(args.path, revision);
    if (name === "list_dir") return this.listDir(args.path, revision);
    return this.search(args.query, revision, args.pathPrefix);
  }

  private async readFile(rawPath: unknown, revision: FileRevision) {
    const path = normalizeRepoPath(rawPath);
    if (!path) return "Invalid or denied path.";
    const text = await this.loadFile(path, revision);
    if (text == null) return "File not found, binary, or unreadable.";
    const clipped = clipUtf8(text, MAX_READ_BYTES);
    return clipped.truncated
      ? `${clipped.text}\n[truncated at ${MAX_READ_BYTES} bytes]`
      : clipped.text;
  }

  private async listDir(rawPath: unknown, revision: FileRevision) {
    const path = normalizeRepoPath(rawPath ?? "", { allowEmpty: true });
    if (path == null) return "Invalid or denied path.";
    const key = `${revision}:${path}`;
    const cached = this.listings.get(key);
    if (cached) return cached;
    const listing = await this.client.listContents(path, this.sha(revision));
    if (!listing) {
      const miss = "Directory not found.";
      this.listings.set(key, miss);
      return miss;
    }
    const lines = listing
      .filter((entry) => entry.name && !isSensitivePath(entry.path ?? entry.name))
      .slice(0, MAX_LIST_ENTRIES)
      .map((entry) => `${entry.type ?? "file"}\t${entry.path ?? entry.name}`);
    const extra =
      listing.length > MAX_LIST_ENTRIES
        ? `\n[${listing.length - MAX_LIST_ENTRIES} more entries omitted]`
        : "";
    const text = (lines.join("\n") || "(empty)") + extra;
    this.listings.set(key, text);
    return text;
  }

  private async search(
    rawQuery: unknown,
    revision: FileRevision,
    rawPrefix: unknown,
  ) {
    if (typeof rawQuery !== "string") return "Invalid search query.";
    const query = rawQuery.trim();
    if (query.length < MIN_SEARCH_QUERY || query.length > MAX_SEARCH_QUERY)
      return "Search query must be 2–200 characters.";
    const prefix =
      rawPrefix == null || rawPrefix === ""
        ? ""
        : normalizeRepoPath(rawPrefix, { allowEmpty: true });
    if (prefix == null) return "Invalid or denied path.";
    const tree = await this.loadTree(revision);
    const needle = query.toLowerCase();
    const candidates = tree.paths.filter((path) => {
      if (isSensitivePath(path)) return false; // pragma: allowlist secret
      if (!prefix) return true;
      return path === prefix || path.startsWith(prefix + "/");
    });
    const hits: string[] = [];
    let fetched = 0;
    for (const path of candidates) {
      if (fetched >= MAX_SEARCH_FILES || hits.length >= MAX_SEARCH_HITS) break;
      fetched++;
      const text = await this.loadFile(path, revision);
      if (text == null) continue;
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i]!.toLowerCase().includes(needle)) continue;
        hits.push(`${path}:${i + 1}: ${lines[i]}`);
        if (hits.length >= MAX_SEARCH_HITS) break;
      }
    }
    const notes: string[] = [];
    if (tree.truncated) notes.push("repository tree listing was truncated");
    if (fetched >= MAX_SEARCH_FILES && candidates.length > fetched)
      notes.push(`scanned first ${MAX_SEARCH_FILES} matching files`);
    if (hits.length >= MAX_SEARCH_HITS) notes.push("hit limit reached");
    const body = hits.join("\n") || "No matches.";
    return notes.length ? `${body}\n[${notes.join("; ")}]` : body;
  }

  private async loadFile(path: string, revision: FileRevision) {
    const key = `${revision}:${path}`;
    if (this.files.has(key)) return this.files.get(key) ?? null;
    const file = await this.client.readFile(path, this.sha(revision));
    if (!file || file.size > MAX_FILE_BYTES) {
      this.files.set(key, null);
      return null;
    }
    const text = decodeUtf8File(file.bytes);
    this.files.set(key, text);
    return text;
  }

  private async loadTree(revision: FileRevision) {
    const cached = this.trees.get(revision);
    if (cached) return cached;
    const tree = await this.client.readTree(this.sha(revision));
    const paths = (tree.entries as TreeEntry[])
      .filter((entry) => entry.type === "blob" && entry.path)
      .map((entry) => entry.path!)
      .filter((path) => normalizeRepoPath(path));
    const value = { paths, truncated: tree.truncated };
    this.trees.set(revision, value);
    return value;
  }
}
