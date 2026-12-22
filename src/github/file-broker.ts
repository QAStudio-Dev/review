import {
  MAX_FILE_BYTES,
  MAX_LIST_ENTRIES,
  MAX_READ_BYTES,
  MAX_SEARCH_FILES,
  MAX_SEARCH_HITS,
  MAX_SEARCH_SCAN,
  MAX_SEARCH_QUERY,
  MIN_SEARCH_QUERY,
  chargeToolBudget,
  clipUtf8,
  createToolBudget,
  reserveToolCall,
  decodeUtf8File,
  isFileToolName,
  isSensitivePath,
  normalizeRepoPath,
  parseRevision,
  resolveRepoLink,
  type FileRevision,
  type ToolBudget,
} from "../core/file-tools.js";
import type { GitHub } from "./client.js";

export interface FileToolBroker {
  beginBatch(deadline?: number): void;
  call(name: string, args: unknown): Promise<string>;
}

interface TreeEntry {
  path?: string;
  type?: string;
  mode?: string;
  sha?: string;
  size?: number;
}

const FILE_MODES = new Set(["100644", "100755"]);
const MAX_LINK_HOPS = 8;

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
  private trees = new Map<
    string,
    {
      root: string;
      paths: string[];
      entries: Map<string, TreeEntry>;
      truncated: boolean;
    }
  >();
  private levels = new Map<
    string,
    { entries: Map<string, TreeEntry>; truncated: boolean }
  >();

  constructor(
    private client: GitHub,
    private shas: { base: string; head: string },
  ) {}

  private deadline = 0;

  beginBatch(deadline = 0) {
    this.budget = createToolBudget();
    this.deadline = deadline;
  }

  async call(name: string, args: unknown): Promise<string> {
    if (!isFileToolName(name)) return "Unknown tool.";
    if (!reserveToolCall(this.budget))
      return "Tool call limit reached for this review batch.";
    try {
      this.requestSignal();
      const raw = await this.dispatch(name, asRecord(args));
      const charged = chargeToolBudget(this.budget, raw);
      return charged.ok ? charged.text : charged.error;
    } catch {
      return this.deadline && Date.now() >= this.deadline
        ? "File tool timed out."
        : "File tool failed.";
    }
  }

  private requestSignal() {
    if (!this.deadline) return undefined;
    const remaining = this.deadline - Date.now();
    if (remaining <= 0) throw Error("File tool timed out.");
    return AbortSignal.timeout(remaining);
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
    const resolved = await this.resolvePath(path, revision, 0);
    if (resolved == null) return "Invalid or denied path.";
    const listing = await this.client.listContents(
      resolved,
      this.sha(revision),
      this.requestSignal(),
    );
    if (!listing) {
      const miss = "Directory not found.";
      this.listings.set(key, miss);
      return miss;
    }
    const lines = listing
      .filter(
        (entry) => entry.name && !isSensitivePath(entry.path ?? entry.name),
      )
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
    let prefix =
      rawPrefix == null || rawPrefix === ""
        ? ""
        : normalizeRepoPath(rawPrefix, { allowEmpty: true });
    if (prefix == null) return "Invalid or denied path.";
    if (prefix) {
      const resolvedPrefix = await this.resolvePath(prefix, revision, 0);
      if (resolvedPrefix == null) return "Invalid or denied path.";
      prefix = resolvedPrefix;
    }
    const tree = await this.loadTree(revision);
    const needle = query.toLowerCase();
    const candidates = tree.paths.filter((path) => {
      if (isSensitivePath(path)) return false; // pragma: allowlist secret
      if (!prefix) return true;
      return path === prefix || path.startsWith(prefix + "/");
    });
    const hits: string[] = [];
    let scanned = 0;
    let read = 0;
    for (const path of candidates) {
      if (
        read >= MAX_SEARCH_FILES ||
        scanned >= MAX_SEARCH_SCAN ||
        hits.length >= MAX_SEARCH_HITS
      )
        break;
      scanned++;
      const entry = tree.entries.get(path);
      if (
        entry?.mode !== "120000" &&
        typeof entry?.size === "number" &&
        entry.size > MAX_FILE_BYTES
      )
        continue;
      const text = await this.loadFile(path, revision);
      if (text == null) continue;
      read++;
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i]!.toLowerCase().includes(needle)) continue;
        hits.push(`${path}:${i + 1}: ${lines[i]}`);
        if (hits.length >= MAX_SEARCH_HITS) break;
      }
    }
    const notes: string[] = [];
    if (tree.truncated) notes.push("repository tree listing was truncated");
    if (
      (read >= MAX_SEARCH_FILES || scanned >= MAX_SEARCH_SCAN) &&
      scanned < candidates.length
    )
      notes.push(`scanned first ${scanned} matching files`);
    if (hits.length >= MAX_SEARCH_HITS) notes.push("hit limit reached");
    const body = hits.join("\n") || "No matches.";
    return notes.length ? `${body}\n[${notes.join("; ")}]` : body;
  }

  private async loadFile(path: string, revision: FileRevision) {
    const key = `${revision}:${path}`;
    if (this.files.has(key)) return this.files.get(key) ?? null;
    const resolved = await this.resolvePath(path, revision, 0);
    const text = resolved
      ? await this.readResolvedFile(resolved, revision)
      : null;
    this.files.set(key, text);
    return text;
  }

  private async readResolvedFile(path: string, revision: FileRevision) {
    const entry = await this.entryAt(path, revision);
    if (
      !entry?.sha ||
      entry.type !== "blob" ||
      !FILE_MODES.has(entry.mode ?? "") ||
      (typeof entry.size === "number" && entry.size > MAX_FILE_BYTES)
    )
      return null;
    const file = await this.client.readBlob(entry.sha, this.requestSignal());
    if (!file || file.size > MAX_FILE_BYTES) return null;
    return decodeUtf8File(file.bytes);
  }

  /** Follow in-repo symlinks and re-check the target against the path policy. */
  private async resolvePath(
    path: string,
    revision: FileRevision,
    hops: number,
  ): Promise<string | null> {
    if (hops > MAX_LINK_HOPS) return null;
    if (!path) return "";
    const parts = path.split("/");
    for (let i = 0; i < parts.length; i++) {
      const current = parts.slice(0, i + 1).join("/");
      const entry = await this.entryAt(current, revision);
      if (!entry) continue;
      if (entry.mode !== "120000") continue;
      if (!entry.sha) return null;
      const blob = await this.client.readBlob(entry.sha, this.requestSignal());
      if (!blob || blob.size > 1024) return null;
      const raw = decodeUtf8File(blob.bytes);
      if (raw == null) return null;
      const target = raw.endsWith("\n") ? raw.slice(0, -1) : raw;
      const linked = resolveRepoLink(current, target);
      if (linked == null) return null;
      const rest = parts.slice(i + 1).join("/");
      const next = rest ? (linked ? `${linked}/${rest}` : rest) : linked;
      const normalized = next ? normalizeRepoPath(next) : "";
      if (next && normalized == null) return null;
      return this.resolvePath(normalized ?? "", revision, hops + 1);
    }
    return path;
  }

  private async loadTree(revision: FileRevision) {
    const cached = this.trees.get(revision);
    if (cached) return cached;
    const tree = await this.client.readTree(
      this.sha(revision),
      this.requestSignal(),
    );
    const entries = new Map<string, TreeEntry>();
    for (const entry of tree.entries as TreeEntry[]) {
      if (entry.path) entries.set(entry.path, entry);
    }
    const paths = [...entries.values()]
      .filter(
        (entry) =>
          entry.type === "blob" &&
          entry.path &&
          (FILE_MODES.has(entry.mode ?? "") || entry.mode === "120000"),
      )
      .map((entry) => entry.path!)
      .filter((path) => normalizeRepoPath(path));
    const value = {
      root: tree.root,
      paths,
      entries,
      truncated: tree.truncated,
    };
    this.trees.set(revision, value);
    return value;
  }

  /** Prefer the recursive listing, then walk one directory at a time if it was truncated. */
  private async entryAt(path: string, revision: FileRevision) {
    const tree = await this.loadTree(revision);
    const cached = tree.entries.get(path);
    if (cached || !tree.truncated) return cached;
    let treeSha = tree.root;
    const parts = path.split("/");
    let found: TreeEntry | undefined;
    for (let i = 0; i < parts.length; i++) {
      const level = await this.loadLevel(treeSha);
      found = level?.entries.get(parts[i]!);
      if (!found) return undefined;
      if (i < parts.length - 1) {
        if (found.mode === "120000" || found.type !== "tree" || !found.sha)
          return undefined;
        treeSha = found.sha;
      }
    }
    if (found?.path) tree.entries.set(path, { ...found, path });
    return found;
  }

  private async loadLevel(treeSha: string) {
    const cached = this.levels.get(treeSha);
    if (cached) return cached;
    const tree = await this.client.listTree(treeSha, this.requestSignal());
    if (!tree) return undefined;
    const entries = new Map<string, TreeEntry>();
    for (const entry of tree.entries as TreeEntry[]) {
      if (entry.path) entries.set(entry.path, entry);
    }
    const value = { entries, truncated: tree.truncated };
    this.levels.set(treeSha, value);
    return value;
  }
}
